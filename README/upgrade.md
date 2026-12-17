# Upgrade knowledge packages

Part of the [deps-watch README](../README.md).

## Upgrade knowledge

`deps-watch upgrade <spec.json>` turns release notes into an offline package an
agent can follow while moving one version range at a time. The spec is
ecosystem-neutral: an adapter fills it for Rust, Python, Node, Go, the JDK, .NET,
PHP, Ruby or an internal platform, and the same renderer emits:

| Path | Content |
|---|---|
| `SKILL.md` | entry point: release summary, upgrade actions, checklist |
| `references/versions/<version>.md` | full notes for one release |
| `references/availability.md` | since which version each item exists |
| `references/compatibility.md` | changes that can break an existing build |
| `manifest.json` | provenance, source URLs, SHA-256 of every file |

`--out DIR` defaults to `./upgrade-skill`; `--json` prints the manifest instead
of a one-line summary. A re-run prunes per-version files that are no longer in
range.

The neutral spec is plain JSON; `kind` is `language`, `runtime`, `toolchain` or
`library`, and `channel` is `stable` (default), `beta` or `nightly`. Unknown
keys are rejected, so a typo in an adapter fails loudly. A runnable example is
`tests/fixtures/upgrade-spec.json`.

```json
{
  "schema": 1,
  "ecosystem": "rust",
  "name": "rust",
  "kind": "language",
  "from": "1.99.0",
  "to": "1.100.0",
  "sources": [{ "label": "releases.rs", "url": "https://releases.rs/" }],
  "releases": [
    {
      "version": "1.100.0",
      "date": "2026-11-12",
      "channel": "stable",
      "notes": "## Language\n\n- ...\n",
      "highlights": ["Raise the toolchain pin"]
    }
  ],
  "availability": [{ "item": "std::example", "since": "1.100.0" }],
  "compatibility": [{ "version": "1.100.0", "note": "..." }]
}
```

### Rust adapter

```bash
# build the package for the toolchain the project currently pins
deps-watch upgrade rust --cargo-toml Cargo.toml --out ./upgrade-skill

# or let --project read any pin the project carries (rust-toolchain*,
# rust-version) and stop at the current stable
deps-watch upgrade rust --project . --out ./upgrade-skill

# or name the range explicitly; --to defaults to the current stable
deps-watch upgrade rust --from 1.99 --to 1.100.0 --out ./upgrade-skill

# air-gapped: reuse pages captured earlier
deps-watch upgrade rust --from 1.99 --offline --out ./upgrade-skill
```

| Flag | Meaning |
|---|---|
| `--from V` | first version **not** included (the current pin) |
| `--to V\|latest` | last included version; `latest` (default) is the stable release |
| `--cargo-toml FILE` | read `rust-version` when `--from` is absent |
| `--project DIR` | resolve `--from` from the project's own pin (`rust-toolchain*`, `rust-version`) |
| `--cache-dir DIR` | where pages are cached (default: OS cache dir + `upgrade-notes`) |
| `--offline` | render from the cache only; a miss is an error naming the URL |
| `--refresh` | ignore the 30-day cache and refetch |
| `--spec-out FILE` | also write the intermediate neutral spec |

The adapter reads `releases.rs` and keeps the release date, per-section notes,
up to four highlights, every newly stable API item (as the availability index)
and every compatibility note. Stabilized APIs, Compiler and Platform Support
sections stay out of the prose: stable items are already searchable in the
availability index.

Every adapter accepts `--project DIR` as well: `--from` is then taken from the
pin the project itself carries — `rust-toolchain*`/`rust-version` for Rust,
`.python-version` for Python, `.nvmrc` for Node.js, the `go` directive in
`go.mod` for Go and `pom.xml` for the JDK — so the package covers
*current pin → latest* without naming versions by hand. `--to` still defaults
to the current stable.

### Python adapter

```bash
# CPython minors: 3.12 is the pin the project leaves
deps-watch upgrade python --from 3.12 --to 3.13 --out ./py-upgrade

# or track the current stable minor
deps-watch upgrade python --from 3.12 --to latest --out ./py-upgrade
```

Versions are minors (`3.13`), which is the granularity Python documents. The
release list and dates come from the python.org release API; notes come from
`docs.python.org/3/whatsnew/<minor>.html`:

| Section | Becomes |
|---|---|
| Summary – Release Highlights | per-release highlights |
| New Modules | the availability index |
| Porting to Python 3.X | the compatibility list |
| everything else | the notes |

The same `--offline`, `--refresh`, `--cache-dir` and `--spec-out` flags apply.

### Node.js adapter

```bash
# Node.js majors: 20 is the line the project leaves
deps-watch upgrade node --from 20 --to 22 --out ./node-upgrade

# or track the current stable major
deps-watch upgrade node --from 20 --to latest --out ./node-upgrade
```

Versions are majors (`22`). The version list, dates and LTS names come from
`nodejs.org/dist/index.json`; notes come from the Markdown changelog
`CHANGELOG_V<major>.md`:

| Part of the changelog | Becomes |
|---|---|
| releases with "Notable Changes" | the notes |
| `x.0.0` notable changes | per-release highlights |
| `x.0.0` "Semver-Major Commits" | the compatibility list |

Commit links and `(SEMVER-MAJOR)` markers are stripped, Markdown escapes are
undone, and pre-release lines are never offered. Node's changelog has no
per-item "since" index, so the availability file stays empty rather than
inventing one.

### Go adapter

```bash
# Go minors: 1.22 is the release the project builds with
deps-watch upgrade go --from 1.22 --to 1.23 --out ./go-upgrade

# or track the current stable minor
deps-watch upgrade go --from 1.22 --to latest --out ./go-upgrade
```

Versions are minors (`1.23`). Versions and dates come from
`go.dev/doc/devel/release`; notes come from `go.dev/doc/go1.NN`:

| Part of the notes | Becomes |
|---|---|
| "Changes to the language" paragraphs | per-release highlights |
| "New … package" sections | the availability index |
| every other section | the notes (introduction and ports dropped) |

The compatibility list stays empty: Go keeps a compatibility promise and its
release notes do not mark breaking changes, so a generated list would be
invented. Code blocks never leak into highlights.

### OpenJDK adapter

```bash
# JDK feature releases: 21 is the JDK the project builds with
deps-watch upgrade jdk --from 21 --to 25 --out ./jdk-upgrade

# or track the current released JDK
deps-watch upgrade jdk --from 21 --to latest --out ./jdk-upgrade
```

Versions are JDK feature releases (`25`). The released majors come from the
reference-implementation links on `jdk.java.net/archive/`; each major's page at
`openjdk.org/projects/jdk/<major>/` carries the JEP table and the GA date.

| Part of the page | Becomes |
|---|---|
| the JEP list | the notes |
| the first JEPs | per-release highlights |
| JEPs that remove or deprecate | the compatibility list |

Availability stays empty: a JEP is not an "API since version" record. JDK 8–10
are rejected — their project pages predate this layout.

### .NET adapter

```bash
# .NET channels: move from 8.0 to 10.0
deps-watch upgrade dotnet --from 8.0 --to 10.0 --out ./dotnet-upgrade

# or start from the channel the project already pins
# (global.json sdk.version or a .csproj TargetFramework)
deps-watch upgrade dotnet --project . --to latest --out ./dotnet-upgrade
```

.NET is upgraded by *channel* (`8.0` → `10.0`), so each channel in the range
becomes one release. Everything comes from the structured
`releases-index.json` — no HTML is scraped:

| Part of the index | Becomes |
|---|---|
| `channel-version`, `latest-release-date` | the release version and date |
| `release-type`, `support-phase`, `eol-date` | the notes (LTS/STS, support window) |
| `latest-sdk`, `latest-runtime` | notes and checklist items |
| `security`, `support-phase: eol` | checklist warnings |

The release metadata carries no changelog text, so the notes are synthesized
from these fields and `--to` defaults to the highest channel still in active
support. `--from` may come from `global.json` or a `.csproj` `TargetFramework`
with `--project`. The page is cached; `--offline` rebuilds from the cache.

### PHP adapter

```bash
# PHP minors: move from 8.2 to 8.4
deps-watch upgrade php --from 8.2 --to 8.4 --out ./php-upgrade

# or start from the minor the project pins
# (.php-version or composer.json require.php)
deps-watch upgrade php --project . --to latest --out ./php-upgrade
```

PHP is upgraded by *minor* (`8.2` → `8.4`), so each minor in the range becomes
one release carrying that minor's latest patch. Two structured JSON documents
drive it — nothing is scraped:

| Part of the JSON | Becomes |
|---|---|
| `index.php?json` (per-major latest, `supported_versions`) | the stable minor and support status |
| `index.php?json&version=8&max=1000` (every 8.x release) | the version, date and `security` tag |
| the latest patch of each minor | notes and checklist items |

The release JSON carries no changelog text, so the notes are synthesized from the
patch (version, date, security tag, support status) and link the per-release
page. `--from` may come from `.php-version` or `composer.json`
(`config.platform.php`, then `require.php`) with `--project`. The pages are
cached; `--offline` rebuilds from the cache.

### Ruby adapter

```bash
# Ruby minors: move from 3.3 to 4.0
deps-watch upgrade ruby --from 3.3 --to 4.0 --out ./ruby-upgrade

# or start from the minor the project pins
# (.ruby-version, Gemfile ruby line or .tool-versions)
deps-watch upgrade ruby --project . --to latest --out ./ruby-upgrade
```

Ruby is upgraded by *minor* (`3.3` → `4.0`), so each minor in the range becomes
one release carrying that minor's latest patch date. Two sources drive it:

| Source | Becomes |
|---|---|
| `ruby-lang.org/en/downloads/releases/` table | each minor's latest patch and date, and the stable minor |
| `ruby/ruby` `ruby_<major>_<minor>` branch `NEWS.md` — "Language changes" | per-release highlights |
| the same `NEWS.md` — "Compatibility issues" | the compatibility list |
| the whole `NEWS.md` | the notes |

Preview releases (`4.1.0-preview1`) are skipped. `--from` may come from
`.ruby-version`, a `Gemfile` `ruby` line or `.tool-versions` with `--project`;
`--to` defaults to the current stable minor. The pages are cached; `--offline`
rebuilds from the cache.

### Checking a package

```bash
# integrity only: re-hash every document against manifest.json
deps-watch upgrade check --dir ./upgrade-skill --local

# also look for drift against the current stable release
deps-watch upgrade check --dir ./upgrade-skill
```

`check` re-hashes `SKILL.md`, every `references/...` file and reports files that
are missing or no longer match the manifest. Unless `--local` is given, it also
asks the package's own registry (releases.rs for Rust, python.org for Python)
for the current stable release and compares it with `range.to` — the newest
release the notes actually cover — so a package built for an older target is
reported as stale. Exit code 4 marks both drift and tampering, which makes it a
one-line CI gate; `--json` prints a machine-readable report with `known`,
`current`, `drift` and per-document results.
