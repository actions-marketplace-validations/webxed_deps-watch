# Incremental runs, proxies and mirrors, schema and cache

Part of the [deps-watch README](../README.md).

## Incremental runs

`--state FILE` remembers the last report per project together with a
fingerprint of the inputs the scanner actually read and the scan options.
Unchanged projects reuse the stored report, so a repeat run over a large
portfolio is nearly instant:

```console
$ deps-watch --portfolio ~/work --state ~/.cache/deps-watch/state.json
$ deps-watch --portfolio ~/work --state ~/.cache/deps-watch/state.json
incremental: 12 reused, 0 scanned
```

- Cold run took 2.83 s, the warm one 0.01 s on the same project.
- The fingerprint covers every manifest, lockfile and props file
  (`Directory.Packages.props`, `requirements*.txt`, …) anywhere in the tree, and
  every source file — all hashed by content, so an edit anywhere invalidates the
  entry. `--security`/`--transitive`/`--usage`/`--changelogs` are part of the key
  too, so toggling a flag never reuses a report that lacks those sections.
- **Staleness is bounded.** Registry "latest" versions and OSV advisories move on
  their own, so an entry expires after `--state-ttl` seconds (default 1 hour).
  `--state-ttl 0` disables reuse entirely.
- **Only clean reports are stored.** A report with registry errors, OSV errors or
  a truncated (`timed_out`) scan is never cached: one flaky moment must not
  become a permanent answer.
- `--no-cache` bypasses the state as well as the registry and changelog caches
  (a hint says so):
  "ask the network" and "reuse a stored answer" are contradictory.
- A missing or corrupt state file is ignored (a full scan just runs); the file
  is replaced atomically, and failed saves are reported instead of being silently
  discarded.
- `--incremental` is the same thing with the state in the default cache dir.

## Proxies and registry mirrors

- `--proxy URL` routes all HTTPS requests through a SOCKS5 / SOCKS4a / HTTP /
  HTTPS (CONNECT) egress proxy; credentials go in the URL
  (`socks5://user:pass@host:1080`). When `--proxy` is absent, `HTTPS_PROXY`,
  `ALL_PROXY` and `HTTP_PROXY` are used.
- Local resources stay **off** the proxy. Zero-config detection keeps
  single-label hosts (`nexus`, `goproxy`), `.local`/`.internal`/`.intranet`/
  `.lan`/`.corp`/`.home` names, and loopback/private/link-local addresses on the
  direct path. The `--cargo-registry` base, every mirror adopted from `--nexus`,
  and the `--metrics-push` sink are registered automatically.
- `--no-proxy LIST` adds explicit bypass rules (`nexus.corp`, `10.0.0.0/8`,
  `.local`, `*.example.com`, `registry.local:8443`, or `*` for everything).
  `NO_PROXY`/`no_proxy` are used when `--no-proxy` is absent, then the `no_proxy`
  key from `.deps-watch.toml`; the CLI list wins over both.
- `--proxy-all` proxies every host, disabling the automatic LAN detection;
  explicit `--no-proxy` rules still apply.
- `--resolve HOST:PORT:IP` maps a name to a fixed address for the direct path
  (like `curl --resolve`), e.g. `--resolve nexus.corp:443:10.0.0.5`; repeatable.
  An IP-literal target ignores it. The override also applies when the proxy
  endpoint itself is named. IPv6 literals may be bracketed (`[fd00::1]:443:…`).
- `--dns-server IP[:PORT]` (repeatable or comma separated, IPv6 in brackets,
  default port 53) sends lookups for **direct** targets to a custom resolver;
  `--dns-search DOMAIN` appends suffixes to short names (`goproxy` →
  `goproxy.corp.local`, then the bare name). `DEPS_WATCH_DNS` and
  `DEPS_WATCH_DNS_SEARCH` fill the same slots when the flags are absent, then
  `dns_servers`/`dns_search` from `.deps-watch.toml`; the CLI wins.
  - The custom resolver applies only to the direct path. A proxied target is
    resolved by the proxy (SOCKS5 domain / CONNECT), and the proxy endpoint
    itself always uses the system resolver, so a broken DNS server can never
    cut off egress.
  - `NXDOMAIN` is terminal — there is no fallback to the system resolver. If no
    configured server answers at all (transport failure/timeout), the system
    resolver is used as a last resort.
  - The resolver speaks plain DNS over UDP (two attempts per server, then the
    next one), retries over TCP when the response is truncated, follows CNAMEs
    and caches answers by TTL.
- The direct path consults the OS `hosts` file **between** `--resolve` and the
  custom resolver: IP literal → `--resolve` → hosts → custom DNS → system. So a
  local name in `hosts` (Nexus, goproxy, Pushgateway) keeps working even when a
  custom DNS server is configured. `--hosts-file PATH`, `DEPS_WATCH_HOSTS` or
  `hosts_file` in `.deps-watch.toml` point it elsewhere; the CLI wins.
- `--dns-tls` (or a `tls://` server prefix, e.g. `tls://1.1.1.1:853`) speaks
  DNS-over-TLS on port 853. Servers are validated by IP, so the certificate
  must carry an IP SAN (public resolvers do); `DEPS_WATCH_DNS_TLS=1` or
  `dns_tls = true` enable it for CI and config. DNS-over-HTTPS is intentionally
  not implemented — it needs binary HTTP responses, which the hand-rolled
  client does not carry.
- Each server keeps its own transport, so a plain and a TLS server can be
  mixed: `--dns-server 10.0.0.53,tls://1.1.1.1`. `--no-dns-tls` forces
  plain DNS even when `dns_tls = true` is set; `DEPS_WATCH_DNS_TLS`
  accepts `1/true/yes/on` and `0/false/no/off`, and the CLI wins over
  both.
- `--cargo-registry URL` queries a cargo **sparse registry** (e.g. a Sonatype
  Nexus Cargo proxy, `sparse+https://…/repository/cargo-proxy/`) instead of the
  crates.io API.
- `--nexus URL` reads the Nexus repositories API
  (`GET /service/rest/v1/repositories`) and adopts proxy repositories as
  per-format mirrors (npm, PyPI, NuGet, RubyGems, Cargo, Go); PyPI uses the
  simple index, Cargo the sparse index, the rest their native API paths.
- A mirror is switched off for 5 minutes only on a *transport* failure
  (connect/DNS/TLS/read/write). An HTTP answer — 404 for a package it does not
  host, 401, 503 — means the mirror is alive, so it stays in use.

## JSON schema and cache

- `deps-watch schema` prints the JSON Schema for the `--json` report (also
  embedded at `src/report.schema.json`).
- Registry responses are cached on disk (default: `LOCALAPPDATA` on Windows,
  `XDG_CACHE_HOME`/`~/.cache` elsewhere, overridable with `--cache-dir DIR`) with
  a 1-hour TTL (`--cache-ttl SECS`); `--no-cache` disables it. Cache hits show
  `[cached]` in the progress. The same directory and TTL hold the changelog cache
  (`changelog-cache.json`).

What is cached and what is not:

| Data | Cached | Freshness |
|---|---|---|
| Project manifests and lockfiles | no | re-read from disk on **every** run |
| Registry "latest version" responses | yes — key `eco:source:name`, TTL 1 h by default | can lag up to the TTL; use `--no-cache` / `--cache-ttl 0` for absolute freshness |
| OSV advisories (`--security`) | no | always live |
| Changelogs (`--changelogs`) | yes — `changelog-cache.json`, same TTL; misses are cached too | reused for up to the TTL; a repository is probed at most once per window |
| The report itself | no | rebuilt every run |

Local files are never cached, so editing a dependency in the project is picked up
immediately even with a warm cache — the cache only affects the freshness of the
`latest` side of the comparison. The cache key includes the data source
(`public` / `mirror:<url>` / `cargo-registry:<url>`), so switching registries
never serves stale versions.
