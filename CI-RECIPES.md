# CI recipes for deps-watch

Copy-paste starting points for common CI systems and the pre-commit hook. Every recipe installs
the same single binary and runs the same flags; only the glue around it differs.

- Gates, exit codes and report formats: [README · Exit codes](README/options.md#exit-codes) and
  [README · CI and pull requests](README/ci.md)
- Binary install options: [README · Install](README/install.md) — `cargo install deps-watch --locked`
  is used below; the prebuilt release archive works too.

## Which gate to start with

| Situation | Flags |
|---|---|
| No advisories allowed | `--security --transitive --fail-on-severity low` |
| Block high and critical | `--security --transitive --fail-on-severity high` |
| Legacy repo, gradual adoption | take `--baseline base.json` from the default branch and gate with `--fail-on-new` (optionally plus `--fail-on-severity critical`) |
| Advisories + yanked/deprecated + license policy | `--audit --transitive --fail-on-audit` |
| Only production dependencies | add `--scope runtime` (alias `--production-only`) |
| Waive known items with an expiry | add `--waivers .deps-watch-waivers.toml` |

Exit codes: `0` success · `1` some lookups failed (registry or OSV — the result is not trustworthy)
· `2` bad usage · `3` `--max-time` truncated the scan · `4` a policy gate failed.

Because a failing gate exits `4`, publish reports with an always/`|| true` step so the artifact is
uploaded even when the job fails.

## GitHub Actions

### Minimal gate

```yaml
# .github/workflows/deps-watch.yml
name: deps-watch
on: [pull_request, push]
permissions:
  contents: read
jobs:
  deps-watch:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: cargo install deps-watch --locked
      - run: deps-watch . --security --transitive --fail-on-severity high --quiet
```

### Inline annotations

`--format github` emits one workflow command per finding (`::error` for critical/high advisories
and denied licenses, `::warning` for the rest, `::notice` for updates), so findings show up on the
changed lines of the PR:

```yaml
      - name: Scan with annotations
        run: deps-watch . --security --audit --format github --fail-on-severity high
```

### SARIF upload (code scanning)

```yaml
permissions:
  contents: read
  security-events: write
steps:
  - uses: actions/checkout@v7
  - run: cargo install deps-watch --locked
  - name: Scan (SARIF)
    run: deps-watch . --security --transitive --format sarif --fail-on-severity high > deps-watch.sarif
  - name: Upload SARIF
    if: always()
    uses: github/codeql-action/upload-sarif@v4
    with:
      sarif_file: deps-watch.sarif
```

### Baseline: fail only on new findings

Scan the base commit into a baseline report, then scan the PR against it with `--fail-on-new`.
Fingerprints are version-independent, so the delta is stable across rebases.

```yaml
      - uses: actions/checkout@v7
      - uses: actions/checkout@v7
        with:
          ref: ${{ github.event.pull_request.base.sha }}
          path: base
      - run: cargo install deps-watch --locked
      - name: Baseline (base branch)
        run: deps-watch base --security --transitive --json --quiet > baseline.json
      - name: Gate (new findings only)
        run: deps-watch . --security --transitive --baseline baseline.json --fail-on-new --format github
```

### PR comment + step summary

```yaml
permissions:
  contents: read
  pull-requests: write
steps:
  - uses: actions/checkout@v7
  - run: cargo install deps-watch --locked
  - name: Scan (markdown)
    run: |
      deps-watch . --security --format markdown --fail-on-severity high > deps-watch.md || exit_code=$?
      echo "exit_code=${exit_code:-0}" >> "$GITHUB_OUTPUT"
    id: scan
  - name: Step summary
    if: always()
    run: cat deps-watch.md >> "$GITHUB_STEP_SUMMARY"
  - name: PR comment
    if: always() && github.event_name == 'pull_request'
    run: gh pr comment "$PR" --body-file deps-watch.md
    env:
      PR: ${{ github.event.pull_request.number }}
      GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
  - name: Fail on gate
    if: steps.scan.outputs.exit_code != '0'
    run: exit 1
```

### Changed manifests only

`--changed-files FILE` names the manifests a PR touched (newline- or NUL-separated, as from
`git diff --name-only`); deps-watch never runs git itself:

```yaml
      - name: Changed manifests
        run: git diff --name-only "${{ github.event.pull_request.base.sha }}" > changed.txt
      - run: deps-watch . --security --format markdown --changed-files changed.txt
```

### Caching the registry/OSV cache

The on-disk cache is on by default; persist it between runs to cut network time:

```yaml
      - uses: actions/cache@v6
        with:
          path: .dw-cache
          key: deps-watch-${{ runner.os }}-${{ hashFiles('**/Cargo.lock', '**/package-lock.json', '**/pnpm-lock.yaml', '**/uv.lock', '**/go.sum') }}
          restore-keys: deps-watch-${{ runner.os }}-
      - run: deps-watch . --security --cache-dir .dw-cache --fail-on-severity high
```

## The composite Action

`webxed/deps-watch` is also a composite GitHub Action: `uses: webxed/deps-watch@main` installs
deps-watch and runs it against the checkout.

```yaml
      - uses: actions/checkout@v7
      - name: deps-watch
        uses: webxed/deps-watch@main
        with:
          args: "--security --transitive --fail-on-severity high --quiet"
```

| Input | Default | Meaning |
|---|---|---|
| `path` | `.` | project directory to scan |
| `args` | `--security --transitive --fail-on-severity high --quiet` | deps-watch arguments |
| `format` | (text) | `text`, `json`, `sarif`, `github`, `markdown`, `junit`, `html`, `cyclonedx`, `openvex` |
| `output` | stdout | write the report to this file |
| `version` | `latest` | exact deps-watch version to install from crates.io |
| `install-rust` | `true` | install the Rust toolchain first |

The action exposes `exit-code` (`0` ok, `1` lookup error, `2` usage, `3` truncated, `4` policy gate).

```yaml
      - name: Scan (SARIF)
        id: dw
        uses: webxed/deps-watch@main
        with:
          format: sarif
          output: deps-watch.sarif
          args: "--security --transitive --fail-on-severity high --quiet"
      - uses: github/codeql-action/upload-sarif@v4
        if: always()
        with:
          sarif_file: deps-watch.sarif
```

## Add the bot to your repository

Two copy-paste files live in [`templates/`](templates/):

- **[`templates/deps-watch-bot.yml`](templates/deps-watch-bot.yml)** — copy to
  `.github/workflows/deps-watch-bot.yml`. A `/scan` comment from a repository owner, member, or
  collaborator on any issue or pull request of your repository summons a scan:

  | Comment | What it scans |
  |---|---|
  | `/scan` | the repository where the workflow runs |
  | `/scan owner/repo` or `/scan https://github.com/owner/repo` | any public GitHub repository |
  | `@deps-watch /scan owner/repo` | the mention form |

  The bot reacts with 👀, downloads HEAD as a tarball (no code is executed), runs
  `deps-watch --security --audit --transitive --scope all --format markdown` and replies with the
  report in the same thread. It needs `issues: write` and `pull-requests: write`.
- **[`templates/deps-watch-ci.yml`](templates/deps-watch-ci.yml)** — copy to
  `.github/workflows/deps-watch.yml` for automatic scans on push, pull request and a weekly
  schedule through the composite action.

Workflow files only take effect from the default branch: a contributor with write access adds
them in a PR (or commits directly); a workflow proposed from a fork starts running once the PR is
merged. The bot workflow is a thin caller — the logic lives in this repository's reusable
`scan-bot.yml`, so bug fixes land there without touching your copy (pin the ref to a tag or commit
in both templates if you prefer a fixed version).

## pre-commit

The repository ships [`.pre-commit-hooks.yaml`](.pre-commit-hooks.yaml) with two hooks:

| Hook id | What it runs |
|---|---|
| `deps-watch` | `deps-watch . --security --transitive --fail-on-severity high --quiet` |
| `deps-watch-audit` | `deps-watch . --audit --transitive --fail-on-audit --quiet` |

```yaml
# .pre-commit-config.yaml
repos:
  - repo: https://github.com/webxed/deps-watch
    rev: v1.125.0        # pin a tag or commit
    hooks:
      - id: deps-watch
      # - id: deps-watch-audit
```

Notes:

- `language: rust` builds the binary from the checkout with cargo, so a Rust toolchain is needed;
  the build is cached per `rev`.
- `pass_filenames: false` — deps-watch scans the whole project root, not a list of files. The
  hook's `files` regex makes it run only when a manifest or lockfile changes.
- Override the defaults per hook when needed:

```yaml
      - id: deps-watch
        args: [".", "--security", "--fail-on-severity", "critical", "--quiet"]
```

- Run manually: `pre-commit run deps-watch --all-files`.

## GitLab CI

```yaml
# .gitlab-ci.yml
deps-watch:
  image: rust:latest
  script:
    - cargo install deps-watch --locked
    - deps-watch . --security --audit --transitive --format junit --fail-on-severity high > deps-watch.xml
  artifacts:
    when: always
    paths:
      - deps-watch.xml
    reports:
      junit: deps-watch.xml
```

A JUnit `<failure>` is an advisory or audit finding, `<skipped>` is a waived advisory, `<error>` is
a failed lookup — GitLab shows them in the pipeline test tab. For the security dashboard switch the
report to SARIF:

```yaml
  script:
    - deps-watch . --security --format sarif --fail-on-severity high > deps-watch.sarif
  artifacts:
    when: always
    reports:
      sarif: deps-watch.sarif
```

## Jenkins

```groovy
pipeline {
  agent any
  stages {
    stage('deps-watch') {
      steps {
        sh 'command -v deps-watch >/dev/null || cargo install deps-watch --locked'
        // exit 4 fails the stage; the JUnit file is written before that
        sh 'deps-watch . --security --transitive --format junit --fail-on-severity high > deps-watch.xml'
      }
      post {
        always { junit 'deps-watch.xml' }
      }
    }
  }
}
```

## Bitbucket Pipelines

```yaml
# bitbucket-pipelines.yml
image: rust:latest
pipelines:
  default:
    - step:
        name: deps-watch
        script:
          - cargo install deps-watch --locked
          - deps-watch . --security --transitive --format sarif --fail-on-severity high > deps-watch.sarif
        artifacts:
          - deps-watch.sarif
```

## CircleCI

```yaml
# .circleci/config.yml
version: 2.1
jobs:
  deps-watch:
    docker:
      - image: rust:latest
    steps:
      - checkout
      - run: cargo install deps-watch --locked
      - run: deps-watch . --security --transitive --format junit --fail-on-severity high > deps-watch.xml || cp deps-watch.xml /tmp/deps-watch.xml
      - store_artifacts:
          path: /tmp/deps-watch.xml
workflows:
  main:
    jobs: [deps-watch]
```

## Azure Pipelines

```yaml
# azure-pipelines.yml
pool:
  vmImage: ubuntu-latest
steps:
  - script: |
      command -v cargo >/dev/null || (curl -sSf https://sh.rustup.rs | sh -s -- -y && . "$HOME/.cargo/env")
      cargo install deps-watch --locked
      deps-watch . --security --transitive --format junit --fail-on-severity high > deps-watch.xml
    displayName: deps-watch
  - task: PublishTestResults@2
    condition: always()
    inputs:
      testResultsFormat: JUnit
      testResultsFiles: deps-watch.xml
```

## Waivers in CI

Keep waivers in the repository and pass them to the gate; waived findings are excluded from the
delta, the annotations and every `--fail-on-*` gate, and SARIF output marks them as suppressed:

```toml
# .deps-watch-waivers.toml
[[waiver]]
fingerprint = "cargo:lodash:GHSA-xxxx-yyyy-zzzz"
reason = "not reachable in our build"
owner = "platform"
expires = "2027-01-31"
```

```bash
deps-watch . --security --transitive --waivers .deps-watch-waivers.toml --fail-on-severity high
```

## Notes

- `deps-watch` is network-bound (registries + OSV.dev) and has a one-hour cache by default;
  `--cache-dir DIR` moves it, `--offline` makes a cache miss a lookup error instead of a silent
  pass.
- `--format` accepts `text` (default), `json`, `sarif`, `github`, `markdown`/`md`, `junit`, `html`,
  `cyclonedx`, `openvex`.
- Templates for a policy file (`.deps-watch.policy.toml`) and project defaults
  (`.deps-watch.toml`) are in [README · Options](README/options.md) and
  [README · Policy matrix](README/options.md#policy-matrix).
