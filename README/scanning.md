# Scanning: ecosystems, security, usage map, portfolio

Part of the [deps-watch README](../README.md).

## Ecosystems

| Ecosystem | Manifest | Registry |
|---|---|---|
| Rust | `Cargo.toml` (+ `Cargo.lock`) | crates.io |
| Python | `requirements*.txt`, `pyproject.toml` (+ `uv.lock`) | PyPI |
| Dart | `pubspec.yaml` | pub.dev |
| Node | `package.json` (+ `package-lock.json`) | npm |
| Go | `go.mod` | proxy.golang.org |
| PHP | `composer.json` (+ `composer.lock`) | Packagist |
| C# / .NET | `*.csproj` (+ `Directory.Packages.props`, `packages.lock.json`) | NuGet |
| Ruby | `Gemfile` (+ `Gemfile.lock`) | RubyGems |
| Java / Kotlin | `pom.xml`, `build.gradle` / `build.gradle.kts`, `gradle/*.versions.toml` (names from `settings.gradle(.kts)`) | Maven Central, Google Maven, Gradle Plugin Portal |

## Security

`--security` queries the [OSV.dev](https://osv.dev) API for each dependency's
current version. OSV aggregates RustSec (`RUSTSEC-*`), GitHub advisories
(`GHSA-*`), CVEs and the native feeds of the other ecosystems, so one endpoint
covers all nine registries. Findings appear under `security` in the JSON
(`id`, `summary`, `aliases`, `severity`, `severity_normalized`, `cvss`),
deduplicated across sources. Withdrawn advisories (OSV `withdrawn`) are dropped.
`severity_normalized` is the canonical bucket (`critical`/`high`/`moderate`/`low`/
`none`) taken from the advisory text when recognized and otherwise from the
CVSS v3.1 band. Each
advisory also carries `fingerprint`, the stable finding id
(`cargo:lodash:CVE-2020-8203`): ecosystem + package + canonical advisory (CVE
when the feed lists one), independent of the package version. `--baseline`,
waivers and SARIF `partialFingerprints` all use it, so a finding keeps its
identity across runs and upgrades. With
`--transitive` the whole lockfile graph is checked; such findings carry
`"indirect": true` and are marked `(transitive)` in the text report. Failed OSV
lookups are counted in `security_errors` — an OSV outage never looks like
"zero vulnerabilities". `security_summary` breaks targets down by role
(`production`, `development`, `role_unknown`) and carries
`advisories_per_100_runtime`: advisories on runtime targets (production +
unknown role) per 100 runtime security targets, `null` when the stage did not
run or no runtime target was checked.

## Usage map

`--usage` answers "will this upgrade touch my code at all?". Each dependency is
matched against the source tree (imports / `use` / `require` / quoted module
specifiers — a lexical scan, no parser, no regex crate):

```console
$ deps-watch . --usage
      usage: 6 referenced, 1 not referenced (0.01s)
  [cargo] rand: 0.9 -> 0.10.4 [major] (unused)
  [cargo] serde: 1 -> 1.0.229 [patch] (used in 1 file(s))
  NOT REFERENCED [cargo] rand 0.9
```

- JSON: each `outdated` entry gets `usage: {references, files, unused}`, plus a
  top-level `unused[]` list of deps with no references found. Both are
  `null`/empty without `--usage`.
- **`unused` is a hint, not a verdict.** Matching is lexical: an alias, a
  re-export, or a package whose import name differs from the package name will
  not be found. When the scan could not read the whole tree (file budget,
  unreadable or oversized file) the report says so — `usage_complete: false` in
  JSON and a `WARNING` line in the text — and `unused` must not be trusted.
- `impact: {files, modules, risk}` ranks the ripple of an upgrade: `risk` is
  `high` for a breaking bump touching 3+ files, `medium` for a breaking bump (or
  5+ files), `low` otherwise. Text report marks only `high` inline.
- Crate names are matched in both forms (`webpki-roots` → `webpki_roots`), and
  generated trees (`target/`, `node_modules/`, `vendor/`, …) are skipped, so
  build output never counts as usage.
- Java/Maven is **not** checked (no reliable import syntax match) and is
  reported as `null`, never as `unused`.
- Limits keep huge repos bounded: 20 000 files, 1 MiB per file, 64 MiB total.

## Portfolio

`--portfolio DIR` scans every project found under `DIR` (up to 5 levels deep, at
most 200 projects, build/VCS directories skipped) and aggregates the results —
the "who else is still on the old version?" question:

```console
$ deps-watch --portfolio ~/work
portfolio: 12 project(s) | deps 61 | outdated 54 | errors 1
  ~/work/api — deps 7 | outdated 2 | security 0 | errors 0
  ~/work/web — deps 31 | outdated 12 | security 1 | errors 0 | HAS-UNUSED

outdated across the portfolio:
  [cargo] toml: 3 project(s) behind, latest 1.2.3+spec-1.1.0
  [npm] lodash: 2 project(s) behind, latest 4.18.1

shared dependencies (same dep in 2+ projects):
  [cargo] serde: 1.0.229 ×2, 1.0.210 ×1
```

`--json` returns `{projects[], shared[], outdated[]}`: per-project counts,
dependency versions with the projects using them, and the outdated union with a
per-project breakdown. Exit codes match the single-project mode (`1` if any
project had errors, `3` on deadline, `2` when the root is not a readable
directory). A discovered project is a boundary — `manifest::scan` already
recurses into it, so its nested projects are never counted twice. A nested
directory holding its own `.git` is a boundary too even when its top level
has no manifest (solution wrappers, monorepo checkouts): without it one big
clone's nested manifests would consume the whole budget and its siblings
would never appear in the report. `shared` covers **all** direct
dependencies, up-to-date ones included.
