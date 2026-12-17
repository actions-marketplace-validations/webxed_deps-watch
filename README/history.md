# History, demo and the advisories snapshot

Part of the [deps-watch README](../README.md).

## New since 0.x

> **🆕 v1.x line** — everything below is new compared to the last `0.x` release
> (`v0.31.0`). `0.x` already shipped: the CLI + MCP `scan_dependencies`, the
> nine-ecosystem manifest/registry scan, `--security` / `--transitive`,
> `--changelogs`, egress proxies, Nexus mirrors, the on-disk cache, the usage
> map, portfolio mode, impact analysis and incremental runs.

- 🆕 **Finding identity & CI gates** — every security finding carries a stable,
  version-independent `fingerprint`; `--baseline` diffs the current report into
  `new` / `fixed` / `still_open`; `--fail-on-new`, `--fail-on-severity` and
  `--fail-on-audit` gate CI (exit `4`) and honor `--waivers`.
- 🆕 **Advisory context** — with `--security --usage`, every *direct* vulnerable
  dependency is annotated with how many source files reference it (an `unused`
  advisory is safe to remove); transitive advisories stay marked `(transitive)`
  and show the Cargo dependency chain that reaches them (`via reqwest → h2`).
- 🆕 **Explainable risk score** — each security finding carries a 0–100 `risk`
  (`score`, `level`, `factors`) summed from severity, direct/transitive
  exposure, production vs test usage, fix availability and advisory age; every
  point is named, so a high score is never a black box.
- 🆕 **Package provenance** — Cargo findings carry `provenance` (source and
  lockfile checksum), and `--baseline` flags a source change for the same
  version (`(source changed)`), catching a moved mirror or git source.
- 🆕 **Consolidated audit** — `--audit` folds OSV advisories, unmaintained /
  yanked / deprecated packages and license checks into one pass (implies
  `--security`; `--transitive` extends it to the lockfile graph), and its
  findings also land in the SARIF / HTML / JUnit exports.
- 🆕 **More report formats** — `--format` gained `html` (inline SVG charts),
  `markdown` (PR comments), `github` (Actions annotations), `junit` (CI
  dashboards) and `cyclonedx` (SBOM), plus version-aware SBOM diffing.
- 🆕 **Metrics & aging** — a Prometheus exposition via `--metrics-file`, a push to
  a Pushgateway / VictoriaMetrics via `--metrics-push`; per-severity adaptive
  aging (`--adaptive-aging`) with a learned time-to-fix cadence and
  per-ecosystem major-update budgets.
- 🆕 **Upgrade-knowledge packages** — `deps-watch upgrade` renders a neutral,
  agent-readable package from a spec (per-release steps, breaking changes,
  links), with adapters for Rust, Python, Node, Go, OpenJDK, .NET, PHP and Ruby;
  it auto-pins to the project's own manifest, checks package integrity/drift and
  is served to agents as MCP resources.
- 🆕 **Network model** — local resources (Nexus, a Go proxy, Pushgateway,
  loopback / private / `.local`-style hosts) stay **off** the egress proxy via
  zero-config detection (`--proxy-all` forces everything through); the direct
  path adds `--resolve` host overrides, a custom `--dns-server` resolver, a
  `--hosts-file`, DNS-over-TLS and per-server transport; `deps-watch mcp` now
  honors all of it (`HTTPS_PROXY` / `NO_PROXY` / `DEPS_WATCH_*` / the nearest
  `.deps-watch.toml`). A Docker Compose stand in [`demo/stand/`](../demo/stand/)
  exercises the whole model.
- 🆕 **Option dependency hints** — flags that only work with another flag now
  say so before the scan (`--changelogs` needs JSON, `--transitive`/`--baseline`/
  `--waivers`/`--fail-on-*` need `--security` or `--audit`, aging needs `--state`,
  and more); a missing command argument prints focused usage.
- 🆕 **Self-update check** — `deps-watch --update` asks crates.io and GitHub for
  the latest release and prints the Cargo and Git update steps (`--json` for
  scripting, `--offline` to skip the network).
- 🆕 **MCP breadth** — seven tools (`scan_dependencies`, `portfolio_scan`,
  `dependency_impact`, `compare_baseline`, `explain_finding`, `upgrade_package`,
  `upgrade_plan`) plus package/spec/scan resources and the `deps_digest` prompt,
  with policy, export and aging parity with the CLI.

## Demo

[`demo/`](../demo/) runs the tool against twelve popular open-source projects
spanning all nine ecosystems, shallow-cloned (`--depth 1`, no history) — most
from the
[Top-100 by stars](https://github.com/EvanLi/Github-Ranking/blob/master/Top100/Top-100-stars.md)
list — and stores the output of every mode in [`demo/reports/`](../demo/reports/):
openai/codex (Rust), yt-dlp/yt-dlp (Python), react/react and
cheaper-inference/OmniRoute (JavaScript), excalidraw/excalidraw (TypeScript),
ollama/ollama (Go), flutter/flutter (Dart), microsoft/PowerToys (C#),
krahets/hello-algo (Java), signalapp/Signal-Android (Kotlin), composer/composer
(PHP) and sinatra/sinatra (Ruby).

```bash
./demo/demo.sh              # Linux / macOS
./demo/demo.sh --no-clone   # reuse the clones
pwsh -File demo\demo.ps1       # Windows
pwsh -File demo\demo.ps1 -NoClone
pwsh -File demo\demo.ps1 -Only rust-codex   # one project
```

Per project it runs `--json` + `--security`, the same report as text, a separate
`--usage` run, `--transitive` where a lockfile exists, and a cold/warm pair for
`--state`. OmniRoute adds the `full` profile: `--audit` with `--metrics-file`,
the `openvex`, `cyclonedx`, `junit`, `markdown` and `github` exports, and
`--changelogs`. The extras also run a portfolio pass over all clones, `schema`,
`--help`, `--version`, `mcp-config` samples and `--update --json`. Reports are
sanitized: each one names the project as `owner/repo@<commit>` instead of a
local path, and `timings.txt` next to it gives per-step seconds. `summary.txt`
collects one row per project (commit, deps, outdated, vulnerabilities, unused,
errors, truncated, total seconds). See [`demo/README.md`](../demo/README.md) for
what each mode costs and why the runs are split.

For a reproducible, SHA-pinned regression corpus covering all nine ecosystems
(including offline parsing checks), see [`testbed/`](../testbed/).

## Security snapshot of the demo portfolio (2026-12-11)

One run over seven of the demo projects, each shallow-cloned at its then-current
commit and scanned with `--security --transitive` (the whole lockfile graph, not
just direct dependencies). Same binary (`1.99.0`), same OSV.dev data, same day:

| Project | deps | outdated | packages with advisories | critical | high | moderate | low | direct crit/high |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| react/react | 364 | 279 | 73 | 16 | 79 | 60 | 30 | 23 |
| ollama/ollama | 138 | 84 | 38 | 11 | 69 | 55 | 15 | 6 |
| excalidraw/excalidraw | 116 | 91 | 6 | 5 | 17 | 25 | 5 | 4 |
| openai/codex | 270 | 194 | 33 | 0 | 8 | 13 | 0 | 2 |
| sinatra/sinatra | 11 | 11 | 1 | 4 | 23 | 14 | 12 | 1 |
| yt-dlp/yt-dlp | 5 | 4 | 2 | 0 | 7 | 5 | 0 | 1 |
| composer/composer | 36 | 13 | 1 | 0 | 1 | 0 | 0 | 1 |
| *cheaper-inference/OmniRoute* | 176 | 109 | **1** | 0 | 0 | 1 | 0 | 0 |

A handful of the findings that leave the dependency list and reach shipped code:

- `excalidraw/excalidraw` — `next@14.1`, **critical**:
  [GHSA-2464-fhr4-w9xw](https://github.com/advisories/GHSA-2464-fhr4-w9xw),
  unauthenticated RCE in the Image Optimization API.
- `yt-dlp/yt-dlp` — `urllib3@2.0.2`, **high**:
  [GHSA-2xpw-w6gg-jr37](https://github.com/advisories/GHSA-2xpw-w6gg-jr37),
  decompression-bomb safeguards bypassed on redirects (five more advisories on
  the same version, including a `.netrc` leak through `requests`).
- `sinatra/sinatra` — `nokogiri@1.5.0`, **critical**: vendored `libxml2` with a
  batch of CVEs, plus XXE and a use-after-free; 53 advisories across 11
  dependencies.
- `openai/codex` — `@modelcontextprotocol/sdk@1.24.0`, **high**: cross-client
  data leak via a shared transport, among other MCP advisories.

`cheaper-inference/OmniRoute` is the control: 176 direct dependencies, no
critical or high advisory, and the single moderate finding
(`glob@7.2.3`, `GHSA-c6wh-w8c3-cv3g`) sits in `electron/package-lock.json`, i.e.
in the desktop build toolchain rather than the router runtime.

**Read the counts with care.** The report distinguishes direct from transitive
dependencies (`indirect`) but not production from development ones, so a large
share of the react and ollama numbers comes from fixtures, Babel tooling and
test runners (Storybook, Vitest browser, Playwright). The three examples above
are runtime dependencies, which is why they are called out separately.

### Scans that produced a pull request

A scan is only worth something if the finding is checkable. Every project we
opened a pull request for is listed in [`portfolio/README.md`](../portfolio/README.md)
with the numbers from its scan and a link to the PR, so the claim can be
verified end to end — the report, the advisory, the fix:

| Project | Finding | Pull request |
|---|---|---|
| [colbymchenry/codegraph](https://github.com/colbymchenry/codegraph) | no dependency automation while 39 of 53 direct dependencies were behind (one critical: `astro@6.3.7`) | [#3759](https://github.com/colbymchenry/codegraph/pull/3759) |

`portfolio/README.md` is generated from the scan reports, not written by hand:
projects with a PR link and without one are in the same table, so the list
cannot quietly grow claims that no PR backs.
