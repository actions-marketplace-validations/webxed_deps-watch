# Usage and pull-request readiness

Part of the [deps-watch README](../README.md).

## Usage

```bash
# human summary
deps-watch /path/to/project

# machine-readable JSON
deps-watch /path/to/project --json

# + changelogs for outdated deps (JSON output only)
deps-watch /path/to/project --json --changelogs

# + security advisories (OSV.dev / RustSec)
deps-watch /path/to/project --security

# + security for the whole lockfile graph (transitive deps too)
deps-watch /path/to/project --security --transitive

# consolidated audit: advisories, yanked/deprecated, licenses (implies --security)
# metadata checks are network-bound: one lookup per dependency (--transitive is heavier)
deps-watch /path/to/project --audit
deps-watch /path/to/project --audit --transitive
deps-watch /path/to/project --audit --deny-license GPL-3.0,AGPL-3.0 --fail-on-audit

# egress proxy (SOCKS5/SOCKS4a/HTTP/HTTPS) — or set HTTPS_PROXY / ALL_PROXY
deps-watch /path/to/project --proxy socks5://user:pass@host:1080

# corporate CA for TLS (e.g. a Nexus mirror behind an internal CA)
deps-watch /path/to/project --ca-cert /etc/ssl/corp-ca.pem

# cargo sparse mirror (e.g. a Nexus Cargo proxy)
deps-watch /path/to/project --cargo-registry https://nexus.example.com/repository/cargo-proxy/

# discover per-format mirrors from a Nexus instance
deps-watch /path/to/project --nexus https://nexus.example.com

# cache control (on by default, 1h TTL)
deps-watch /path/to/project --cache-ttl 600 --cache-dir /tmp/dw
deps-watch /path/to/project --no-cache

# waivers with expiry (excluded from the delta and fail gates)
deps-watch /path/to/project --security --baseline last.json --waivers waivers.toml

# confirm expected advisories are closed (exit 0/1/2)
deps-watch verify . --against prev.json --expect-closed GHSA-xxxx

# exports: SARIF for code scanning, CycloneDX SBOM, static HTML
deps-watch /path/to/project --format sarif > deps-watch.sarif
deps-watch /path/to/project --format cyclonedx > sbom.json
deps-watch /path/to/project --format html > report.html
# the HTML report embeds inline SVG charts (bump, severity, audit, licenses)

# audit findings also land in the SARIF/HTML exports
deps-watch /path/to/project --audit --format sarif > audit.sarif

# metrics: Prometheus exposition file, or push to a Pushgateway / VictoriaMetrics
deps-watch /path/to/project --metrics-file /var/lib/node_exporter/deps.prom
deps-watch /path/to/project --metrics-push http://pushgateway:9091/metrics/job/deps-watch

# aging: needs --state; lists findings open longer than 30 days
deps-watch /path/to/project --security --state state.json --max-age-days 30

# polite networking and mirror control
deps-watch /path/to/project --host-gap-ms 50 --no-discover-mirrors

# print the report JSON Schema
deps-watch schema

# render an upgrade-knowledge package from a neutral JSON spec
deps-watch upgrade upgrade-spec.json --out ./upgrade-skill

# full help / version
deps-watch --help
deps-watch --version

# check for a newer release and print update steps
deps-watch --update

# MCP server over stdio (tool: scan_dependencies)
deps-watch mcp

# print a ready-to-paste MCP client config (absolute binary path)
deps-watch mcp-config                 # Zed (context_servers)
deps-watch mcp-config --target claude # Claude-style clients (mcpServers)
```

`deps-watch verify [<project>] --against prev.json --expect-closed ID...` confirms
that expected advisories are closed: it scans with security enabled, loads the
previous `--json` report, and exits `0` when every expected ID (matched by id or
alias) was in the baseline and is gone now, `1` when one is still open, missing
from the baseline or the scan is incomplete, and `2` on bad usage or a report
error. `--current FILE` verifies an existing report (or `-` for stdin), and
`--json` prints the verdict.

### Command and option dependencies

Commands nest, and some options only take effect together with another option or
a report format. When such an option is used alone, `deps-watch` prints a hint
instead of ignoring it; a missing required argument prints the relevant usage.
The same list is in `deps-watch --help` under `OPTION DEPENDENCIES`.

```text
deps-watch
├── [scan] <project>
│   ├── --json ───────────────── required for --changelogs
│   ├── --security ─────────────┬─ --transitive
│   │                           ├─ --baseline, --waivers
│   │                           └─ --fail-on-severity, --fail-on-unknown
│   ├── --audit (implies --security)
│   │   ├────────────────────── ─ --transitive
│   │   ├────────────────────── ─ --deny-license, --fail-on-audit
│   │   └────────────────────── ─ --baseline, --waivers
│   ├── --state / --incremental ── --max-age-days, --adaptive-aging
│   ├── --baseline ────────────── --fail-on-new
│   ├── --metrics-file / --metrics-push ── --metrics-label, --metrics-format
│   ├── --record ───────────────── --metadata-only
│   └── --format json|markdown|github ── --changed-files
├── mcp
├── mcp-config [--target T]
├── schema
├── skill
├── cache
│   ├── export [--cache-dir DIR] [--out FILE]
│   └── import FILE [--cache-dir DIR]
├── config
│   └── explain [--config FILE] [--project DIR] [--json]
├── plan REPORT.json [--json]
├── verify [<project>] --against FILE --expect-closed ID… [--current FILE]
├── watch <project> [--interval S] [--once] [--max-runs N] …
├── upgrade
│   ├── <spec.json> [--out DIR] [--json]
│   ├── rust|python|node|go|jdk|dotnet|php|ruby …
│   └── check [--dir DIR] [--local] [--offline] [--json]
├── pr-check <path|owner/repo> [--json] [--offline]
└── --update [--json]
```

| Option | Requires | Why |
|---|---|---|
| `--changelogs` | `--json` (or `--format json`) | Changelog text is a JSON report field |
| `--transitive` | `--security` or `--audit` | It extends the advisory graph walk |
| `--baseline`, `--waivers` | `--security` or `--audit` | They filter security findings |
| `--fail-on-severity`, `--fail-on-unknown`, `--min-cvss`, `--min-epss`, `--policy` | `--security` or `--audit` | They gate security findings |
| `--fail-on-new` | `--baseline` | It gates new findings in the delta |
| `--max-age-days`, `--adaptive-aging`, `--trend` | `--state` or `--incremental` | Aging and trends need stored finding history |
| `--sla`, `--fail-on-sla` | `--state` (and `--security`/`--audit`) | Deadlines are measured from `first_seen` |
| `--deny-license`, `--allow-license`, `--fail-on-audit` | `--audit` | License findings come from the audit |
| `--changed-files` | `--json`, `--format markdown` or `--format github` | Other formats do not show it |
| `--metrics-label`, `--metrics-format` | `--metrics-file` or `--metrics-push` | They configure a metrics sink |
| `--metadata-only` | `--record` | It changes what the recording stores |

## Pull-request readiness

A scan says what to change; `pr-check` says whether the project wants that change
at all. It is read-only: no writes, no registry requests.

```bash
deps-watch pr-check /path/to/project
deps-watch pr-check open-webui/open-webui --json
deps-watch pr-check hardhat --offline --json
```

It reads `.github/PULL_REQUEST_TEMPLATE*`, `CONTRIBUTING*` (including
`docs/contributing*`), `CODE_OF_CONDUCT*`, `CLA*`, `.github/APPROVED_CONTRIBUTORS`
and workflow files, then answers with one of three verdicts:

| Verdict | Meaning |
|---|---|
| `open` | No gate found; PR template requirements are listed |
| `gated` | Invitation, approved-contributors allowlist, CLA, a pinned base branch or a linked issue is required |
| `unknown` | The files do not say — never a guess |

```text
$ deps-watch pr-check open-webui/open-webui
gated: the policy adds requirements before a pull request is accepted
  - .github/pull_request_template.md: the project accepts invited contributions only
  - .github/pull_request_template.md: a CLA (Contributor License Agreement) is required
  - .github/pull_request_template.md: pull requests must target `dev`
  - .github/pull_request_template.md: a pull request must link an issue or discussion
requirements:
  - CLA text in the pull request description
  - base branch dev
  - link to an issue or discussion
verdict: do not open a pull request without meeting the requirements
```

`--json` emits `target`, `source`, `verdict`, `reasons[]`, `requirements[]` and
`files[]`; `deps-watch pr-check --schema` prints the schema. For `owner/repo`
the public GitHub API is used; `--offline` skips it and reports `unknown`.

A path that exists is always read locally, even when it is spelled like
`owner/repo`. A present `CLA*` file counts as a gate on its own, and for
`owner/repo` the root and `docs/` templates are read as well as `.github/`.
