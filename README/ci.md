# CI and pull requests

Part of the [deps-watch README](../README.md).

## CI and pull requests

Full copy-paste recipes for GitHub Actions, GitLab CI, Jenkins, Bitbucket Pipelines, CircleCI,
Azure Pipelines and the pre-commit hook live in [CI-RECIPES.md](../CI-RECIPES.md); this section
covers the report formats and flags those recipes use.

`--format markdown` prints a compact report meant for a PR comment or a CI step
summary: a metrics table plus collapsible sections for outdated dependencies,
security advisories, audit findings, the baseline delta and aging. `--format md`
is the same.

```yaml
# .github/workflows/deps-watch.yml
name: deps-watch
on:
  pull_request:
  schedule: [{ cron: "0 6 * * 1" }]
permissions:
  contents: read
  pull-requests: write
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: cargo install deps-watch --locked
      - name: Scan
        run: |
          deps-watch . --security --format markdown \
            --fail-on-severity high | tee deps-watch.md
      - name: Step summary
        if: always()
        run: cat deps-watch.md >> "$GITHUB_STEP_SUMMARY"
      - name: PR comment
        if: always() && github.event_name == 'pull_request'
        run: gh pr comment "$PR" --body-file deps-watch.md
        env:
          PR: ${{ github.event.pull_request.number }}
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

```yaml
# .gitlab-ci.yml
deps-watch:
  image: rust:latest
  script:
    - cargo install deps-watch --locked
    - deps-watch . --security --format markdown > deps-watch.md
  artifacts:
    when: always
    paths: [deps-watch.md]
```

`--changed-files FILE` feeds in the manifests a pull request touched. The list
is what CI already has (`git diff --name-only > changed.txt`); deps-watch matches
it against the manifests it parsed, so it never runs git itself. `--format
markdown` gains a "Changed manifests" section, `--format github` emits one
`notice` per manifest, and `--json` adds a `changed_manifests` array. Relative
paths are resolved from the project root.

`--format github` prints GitHub Actions workflow commands instead of a document,
so the runner shows each finding as an inline annotation: critical/high
advisories and license denials are errors, other advisories and audit findings
warn, and available updates are notices. Failed lookups are errors too. Waived
advisories are skipped, so a waiver silences its annotation as well as the
report.

```yaml
      - name: Scan
        run: deps-watch . --security --audit --format github
```

`--format junit` writes a JUnit XML report for CI dashboards: an advisory or
an audit finding is a `<failure>`, a waived advisory is `<skipped>`, a failed
lookup is an `<error>`, and an available update is a passing test case whose
`<system-out>` records the bump. Publish it with your CI's test-results step.

`--format sarif` marks each waived advisory with a `suppressions` entry
(`kind: external`, `status: accepted`, justification from the waiver reason), so
code scanning shows it as suppressed rather than as a new alert. The text
summary still reports `waivers: active, suppressed, expired`.

```yaml
      - name: JUnit report
        if: always()
        run: deps-watch . --security --audit --format junit > deps-watch.xml
```

The scan exits 4 when a policy gate fails, so the job fails while the report is
still produced — publish it with `if: always()`. `upgrade check --format
markdown` produces the same kind of block for upgrade packages.

Delivery itself stays outside the binary: deps-watch never runs git and never
reads tokens. Posting the comment (`gh pr comment`, the GitLab API) is a thin
wrapper around the report, and its token comes from the CI secret store.
