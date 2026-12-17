# Board methodology

Version: **1** (2026-12-13). Any change to a definition below bumps the version and is listed in
the changelog at the bottom. The board displays this version in the footer, so a quoted number can
always be traced to the rules that produced it.

## What is scanned

- The default branch of a public GitHub repository, at its **HEAD** on the scan date. Not a
  release, not a tag.
- Every manifest the scanner understands: `package.json`, `pyproject.toml`/`requirements*.txt`,
  `Cargo.toml`, `go.mod`, `pom.xml`/`build.gradle`, `Gemfile`, `*.csproj`, `composer.json`,
  `pubspec.yaml`.
- Lockfiles are used when present; otherwise the declared ranges are resolved against the registry.

## What is counted

- **deps**: direct declarations, dev and production together. This is what a team sees before it
  splits the graph.
- **vulnerable**: packages with at least one advisory from OSV (CVE/GHSA/RUSTSEC/PYSEC/…) for the
  resolved version.
- **critical / high**: advisory counts by OSV severity. Advisories with no severity are counted in
  `vulnerable` but not in either bucket.
- **outdated**: resolved version is behind the latest published version in the registry.

## risk/100

`(critical × 3 + high) ÷ max(deps, 30) × 100`

The denominator floor stops a six-dependency project with one high advisory from topping the table.
The metric compares projects of different size; it is **not** a probability of exploitation and not
a judgement of code quality. The board sorts by `critical + high` by default for that reason.

## What the board excludes from ranking

- Repositories with no supported manifest (documentation, awesome-lists).
- Projects whose scan failed — they stay in `portfolio/` as errors but are not ranked.

## Known distortions

- Monorepos and repositories with `examples/` inflate dependency counts; `next.js` is the canonical
  example.
- Dev-only findings (test runners, storybook, playwright) look like product risk unless the reader
  filters them out.
- Scan dates differ per row: the portfolio rotates the stalest projects, so a row can be hours or
  days old.
- OSV has no data for some private registries and for vendored trees.

## Corrections and right of reply

Any project owner can challenge a row through the
[data correction form](https://github.com/webxed/deps-watch/issues/new?template=data-correction.yml).
The process:

1. The issue is acknowledged within two working days.
2. If the row is wrong, the scanner or the aggregation is fixed and the project is re-scanned;
   the fixed row is published with the new scan date.
3. If the row is correct but the context is missing (monorepo, dev-only, examples), the board adds
   a context note to that project instead of deleting the number.
4. Every correction lands in the changelog below and is committed to the repository — the history
   is public, including our own mistakes.

We do not remove a project from the board because its numbers are unpleasant, and we do not accept
requests to rank projects by "quality" — the board ranks findings, not people.

## Clean repositories catalog

`portfolio/CLEAN.md` and `clean.html` on the board form the **whitelist** of clean repositories: a repository is added to it when its scan is **error-free** — no scan failure, `errors == 0`, dependencies > 0 — and the scan found **no package with a known advisory** at HEAD (`vulnerable == 0`, `critical == 0`, `high == 0`). Outdated dependencies are shown next to each entry and are not treated as problems. The catalog is built from the same `summaries.json` snapshot by `scripts/build-clean.mjs`; it is a snapshot statement, not a safety verdict, and entries can leave the whitelist on the next scan.

## Changelog

| Version | Date | Change |
|---|---|---|
| 1 | 2026-12-13 | First published methodology: HEAD snapshots, dev included, risk/100 with a floor of 30, corrections via the data-correction form |
| 1.1 | 2026-12-17 | Clean-repositories whitelist rule: error-free scan (`errors == 0`) and no known advisories; the clean page is sortable, newest scans first |
