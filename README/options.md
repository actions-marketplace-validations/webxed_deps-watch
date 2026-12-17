# Options, policy matrix and exit codes

Part of the [deps-watch README](../README.md).

## Options

`--waivers` reads:

```toml
[[waiver]]
fingerprint = "cargo:lodash:GHSA-xxxx"
reason = "not reachable in our build"
owner = "platform"
expires = "2026-12-31"  # ISO date, UTC; omit for no expiry
```

A waiver can target a named policy rule instead of one fingerprint:
`rule = "no-gpl"` (the rule carries `id = "no-gpl"` in `--policy`). Set either
`fingerprint` or `rule`, not both; a rule target needs `--policy`.

`.deps-watch.toml` (in the project root or the working directory, or
`--config FILE`) supplies defaults; CLI flags always win:

```toml
waivers = "security-waivers.toml"
format = "sarif"
max_age_days = 30
adaptive_aging = false
max_major = 10
deny_license = "GPL-3.0, AGPL-3.0"
host_gap_ms = 50
no_discover_mirrors = true
no_proxy = "nexus.corp,10.0.0.0/8,.local"
resolve = ["nexus.corp:443:10.0.0.5"]
dns_servers = ["10.0.0.53", "[fd00::53]:5353"]
dns_search = ["corp.local"]

[ecosystem_max_major]
cargo = 2
npm = 5
```

| Option | Description |
|---|---|
| `<project>` | Project root to scan (required) |
| `--json` | Machine-readable report on stdout; progress stays on stderr |
| `--changelogs` | Fetch changelogs for outdated dependencies (JSON output only) |
| `--security` | Check OSV.dev advisories for the current versions |
| `--audit` | Consolidated audit: advisories, unmaintained/yanked/deprecated deps, licenses grouped by expression (`licenses_by_id` / a `LICENSES` section; implies `--security`; add `--transitive` for the lockfile graph) |
| `--deny-license LIST` | With `--audit`: flag licenses matching the comma-separated SPDX ids (a license on any `OR` branch is denied) |
| `--allow-license LIST` | With `--audit`: flag licenses *not* matching the list (SPDX ids or groups `permissive`, `weak-copyleft`, `copyleft`). SPDX expressions are evaluated (`AND` requires every operand, `OR` one branch), and an unknown or unpublished license is flagged when an allow-list is set |
| `--fail-on-audit` | Exit 4 when `--audit` reports any finding |
| `--metrics-file FILE` | Write a Prometheus text exposition file (node_exporter textfile collector) |
| `--metrics-push URL` | POST the exposition to a Pushgateway / VictoriaMetrics URL |
| `--metrics-label NAME` | Value of the `project` metric label (default: project basename) |
| `--baseline FILE` | Diff findings against a previous `--json` report |
| `--write-baseline FILE` | Write the current report as a `--json` baseline for a later `--baseline FILE` run |
| `--waivers FILE` | Suppress waived fingerprints or named policy rules from the delta and `--fail-on-*` gates; reports expired entries |
| `--format FMT` | `text` (default), `json`, `sarif`, `cyclonedx`, `html`, `markdown`, `github`, `junit`, `openvex` |
| `--badge FILE` | Write a self-contained shields-style SVG summarising the scan (advisory count, audit findings, colour by worst severity; grey when the scan was partial) |
| `--badge-json FILE` | Write the shields.io endpoint JSON (`schemaVersion`, `label`, `message`, `color`) for the same summary |
| `--max-age-days N` | Report findings open longer than N days (needs `--state`) |
| `--trend` | Report open-finding trends from the `--state` history: open count, older than 30/90 days, median open age, resolved count and median time to fix (needs `--state` and `--security`/`--audit`); emitted as `trend{}` |
| `--sla SPEC` | Per-severity SLA in days, e.g. `critical=7,high=30,moderate=90,low=180` (needs `--state`); reported as `sla{}` |
| `--sbom-diff FILE` | Compare current deps with a previous CycloneDX document |
| `--sbom FILE` | Read dependencies from a CycloneDX or SPDX 2.x JSON SBOM: every component/package with a supported `purl` is scanned as a dependency (SPDX falls back to `versionInfo` when the purl carries no version), so a project with no manifests can still be checked |
| `--changed-files FILE` | Manifests changed in this PR (newline- or NUL-separated, as from `git diff --name-only`); named in `markdown`, `github` and `json`. `-` reads stdin |
| `--fail-on-new` | Exit 4 when `--baseline` reports new findings |
| `--fail-on-severity L` | Exit 4 when a finding is at/above `low`/`moderate`/`high`/`critical` |
| `--fail-on-unknown` | Exit 4 when `--security` leaves any check unknown or skipped (outage, timeout, truncated) |
| `--fail-on-sla` | Exit 4 when a finding is past its severity SLA (needs `--sla`) |
| `--min-cvss N` | Exit 4 when a finding's CVSS v3.1 base score is `>= N` (0–10; needs `--security`/`--audit`) |
| `--epss` | Attach FIRST.org EPSS estimates to advisories: `security[].vulns[].epss` with the 30-day exploitation probability and its percentile; needs `--security`/`--audit` |
| `--min-epss N` | Exit 4 when a finding's EPSS probability is `>= N` (0–1; implies `--epss`) |
| `--policy FILE` | Policy matrix: INFO/WARN/FAIL rules over severity, CVSS and package/advisory globs, optional named rule `id`s, ANY/ALL aggregation and a per-state exit code (needs `--security`/`--audit`; see [Policy matrix](#policy-matrix)) |
| `--max-major N` | Exit 4 when more than N major updates are pending (per-ecosystem via `[ecosystem_max_major]`) |
| `--config FILE` | Read defaults from `.deps-watch.toml` |
| `--host-gap-ms N` | Minimum gap between requests to one host (default 20; 0 disables) |
| `--no-discover-mirrors` | Ignore `.cargo/config.toml` registry redirects |
| `--transitive` | Check the whole lockfile graph (requires `--security` or `--audit`; slower) |
| `--scope SCOPE` | Dependency role to report: `runtime` (default; keeps production and unknown-role packages, drops confirmed `dev: true`), `dev` (only development-only packages) or `all` (every declaration) |
| `--production-only` | Alias for `--scope runtime` (alias `--exclude-dev`) |
| `--respect-gitignore` | Skip manifests ignored by the project's root `.gitignore` (simple subset: names, anchored paths, `dir/`, `*`/`?` globs); default is off so historical scans do not change |
| `--exclude PATTERN` | Skip manifests matching PATTERN, gitignore-style (repeatable or comma-separated), independent of `--respect-gitignore`; use it to leave out vendored clones and fixtures |
| `--usage` | Map where each dependency is imported/used; zero-reference deps are flagged `unused` |
| `--portfolio DIR` | Scan every project under DIR and aggregate (shared deps, outdated union) |
| `--state FILE` | Incremental mode: skip projects whose inputs are unchanged (bounded by `--state-ttl`) |
| `--incremental` | Same, with the state file in the default cache directory |
| `--state-ttl SECS` | Reuse window for stored reports (default 3600; `0` = never reuse) |
| `--timeout SECS` | Per-request timeout, connect+read+write (default 20) |
| `--max-time SECS` | Soft overall deadline, checked between work items; remaining work is truncated (exit 3) |
| `--proxy URL` | Egress proxy: `socks5://`, `socks4a://`, `http://`, `https://`; credentials inline |
| `--no-proxy LIST` | Hosts/CIDRs reached directly, bypassing the proxy (`nexus.corp,10.0.0.0/8,.local`) |
| `--proxy-all` | Proxy every host; disable the automatic LAN detection |
| `--resolve HOST:PORT:IP` | Static IP for a direct connect (like `curl --resolve`); repeatable |
| `--dns-server IP[:PORT]` | Custom DNS for direct connects; repeatable or comma separated; a `tls://` prefix selects DoT per server (IPv6 in brackets, default port 53) |
| `--dns-search DOMAIN` | Search suffix appended to short names on the direct path; comma separated |
| `--dns-tls` | Resolve over DNS-over-TLS on port 853; a server may also be written `tls://1.1.1.1` |
| `--no-dns-tls` | Force plain DNS even when `dns_tls = true` is set in the config |
| `--hosts-file PATH` | Hosts file consulted on the direct path (default: the OS hosts file) |
| `--ca-cert PEM` | Extra CA bundle for TLS (corporate CA) |
| `--cargo-registry URL` | Cargo sparse registry (e.g. a Nexus Cargo proxy) |
| `--nexus URL` | Discover mirrors from a Sonatype Nexus instance |
| `--no-cache` | Disable the on-disk registry and changelog caches |
| `--cache-ttl SECS` | Cache TTL in seconds, 0 disables (default 3600) |
| `--cache-dir DIR` | Cache directory (default: OS cache dir) |
| `--quiet`, `-q` | Suppress progress output |
| `--help`, `-h` | Show the full help |
| `--version`, `-V` | Show the version |
| `--update [--json]` | Check crates.io and GitHub for a newer release and print the Cargo/Git update steps; `--offline` skips the network |

A bare `deps-watch` prints the help. An unknown option prints a hint and exits 2;
a missing option value prints a hint and keeps the default, so the rest of the
command still runs.

### Policy matrix

`--policy FILE` replaces the one-level severity gate with a small rules file.
Each rule maps a condition to a **state** (`info`, `warn` or `fail`), and the
state carries an exit code (`fail` = 4 by default, `info`/`warn` = 0):

```toml
# deps-watch.policy.toml
mode = "any"            # any (worst matching state) or all (rules that match every finding)

[exit]
info = 0
warn = 0
fail = 4

[[rule]]
state = "fail"
severity = "critical"   # severity is a floor: matches critical and above

[[rule]]
state = "fail"
cvss = 9.0              # CVSS v3.1 base score floor

[[rule]]
id = "no-gpl"
state = "warn"
package = "openssl*"    # case-insensitive glob on the package name

[[rule]]
state = "info"
severity = "moderate"
```

Within a rule every condition must hold (`severity`/`cvss` are floors,
`ecosystem`/`package`/`advisory` are case-insensitive globs with `*` and `?`).
A rule may carry a unique `id`; waivers can target it (`rule = "no-gpl"`) and
the `policy:` summary lists the matched rule ids. `mode = "any"` reports the
worst state among any matching finding; `all` reports the worst state among
rules that match *every* finding. Waived findings are excluded, exactly like the
other gates. A bad file or rule is a usage error (exit 2).

## Exit codes

| Code | Meaning |
|---|---|
| 0 | success |
| 1 | some lookups failed (registry or OSV) |
| 2 | invalid usage / bad arguments |
| 3 | `--max-time` deadline truncated the scan |
| 4 | policy violation (`--fail-on-new` / `--fail-on-severity` / `--fail-on-audit` / `--max-major` / `--min-cvss`), or `upgrade check` found drift/tampering. `--policy` uses its own `[exit]` map (`fail` = 4 by default) |
