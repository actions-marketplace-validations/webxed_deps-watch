#!/usr/bin/env node
/**
 * Builds the catalog of "clean" repositories: projects scanned at HEAD where
 * no package with a known advisory was found (vulnerable == 0).
 *
 *   node scripts/build-clean.mjs
 *
 * Input:  portfolio/projects.json, portfolio/summaries.json, portfolio/repo-meta.json
 * Output: portfolio/CLEAN.md, portfolio/clean.json
 *
 * "Clean" is a snapshot statement, not a safety verdict: see the wording at the
 * top of CLEAN.md. Outdated packages are reported next to each entry so the
 * catalog does not hide them.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORTFOLIO = join(ROOT, 'portfolio');
const read = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));

const projects = read('portfolio/projects.json').projects;
const { summaries, updatedAt, appVersion } = read('portfolio/summaries.json');
const metaPath = join(PORTFOLIO, 'repo-meta.json');
const repoMeta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, 'utf8')).repos ?? {} : {};

// Whitelist rule: a repository enters the catalog only when the scan completed
// without errors (no scan failure, errors == 0, dependencies > 0) and found no
// package with a known advisory.
const isClean = (s) =>
  Boolean(s) && !s.scanError && (s.errors ?? 0) === 0 && s.deps > 0 &&
  (s.vulnerable ?? 0) === 0 && (s.critical ?? 0) === 0 && (s.high ?? 0) === 0;

const entries = projects
  .map((p) => {
    const s = summaries[p.slug];
    if (!isClean(s)) return null;
    const m = repoMeta[p.slug] ?? {};
    return {
      slug: p.slug,
      url: `https://github.com/${p.slug}`,
      eco: s.eco ?? p.eco ?? '?',
      deps: s.deps,
      outdated: s.outdated ?? 0,
      stars: m.stars ?? null,
      archived: m.archived ?? false,
      scannedAt: s.scannedAt ?? '',
      upToDate: (s.outdated ?? 0) === 0,
    };
  })
  .filter(Boolean)
  .sort((a, b) => (b.stars ?? -1) - (a.stars ?? -1) || a.slug.localeCompare(b.slug));

const byEco = {};
for (const e of entries) byEco[e.eco] = (byEco[e.eco] ?? 0) + 1;

const totalScanned = projects.filter((p) => {
  const s = summaries[p.slug];
  return s && !s.scanError && s.deps > 0;
}).length;

const generated = new Date().toISOString().slice(0, 16) + 'Z';
const criteria =
  'the scan completed without errors (no scan failure, errors == 0), dependencies > 0, and zero ' +
  'packages with known advisories (OSV/GHSA/RustSec) in the scanned tree, transitive and dev ' +
  'dependencies included, at the scan date';

const payload = {
  generatedAt: generated,
  snapshot: updatedAt ?? null,
  appVersion: appVersion ?? null,
  criteria,
  totalScanned,
  totalClean: entries.length,
  byEco,
  entries,
};
writeFileSync(join(PORTFOLIO, 'clean.json'), JSON.stringify(payload, null, 1) + '\n', 'utf8');

const esc = (s) => String(s).replace(/[|]/g, '\\|');
const stars = (n) => (n === null || n === undefined ? '—' : n.toLocaleString('en-US'));
const upToDate = entries.filter((e) => e.upToDate);
const ecoLine = Object.entries(byEco)
  .sort((a, b) => b[1] - a[1])
  .map(([e, n]) => `${e} ${n}`)
  .join(' · ');

const md = `# Clean repositories (whitelist)

Projects from the [deps-watch portfolio](README.md) where the scan found **no package with a known
advisory** at HEAD.

**Whitelist rule:** a repository is added to the whitelist (this catalog) when its scan is error-free:
${criteria}. "Clean" is a snapshot statement, not a safety verdict —
it says the scan completed without errors and no *known* advisory matched the scanned tree on the scan date. Outdated packages are shown
next to each entry and are not counted as problems; dev and transitive dependencies are included.
A project can turn up here one day and leave the catalog the next.

- Snapshot: ${updatedAt ?? '?'} · deps-watch ${appVersion ?? '?'} · catalog generated ${generated}
- **${entries.length}** of ${totalScanned} scanned repositories have no known advisories
- ${upToDate.length} of them are also fully up to date (no outdated dependencies)
- By ecosystem: ${ecoLine || '(none)'}

Filter, sort and inspect: [the board · clean page](https://webxed.github.io/deps-watch/clean.html).
The machine-readable form is [clean.json](clean.json). Corrections:
[open a data-correction issue](https://github.com/webxed/deps-watch/issues/new?template=data-correction.yml&labels=data-correction).

## No advisories at scan time

| Repository | Eco | Deps | Outdated | Stars | Scanned |
|---|---|---:|---:|---:|---|
${entries
  .map(
    (e) =>
      `| [${esc(e.slug)}](${e.url}) | ${e.eco} | ${e.deps} | ${e.outdated}${e.upToDate ? ' ✓' : ''} | ${stars(e.stars)} | ${e.scannedAt ? e.scannedAt.slice(0, 10) : '—'} |`,
  )
  .join('\n')}

## Also fully up to date

${upToDate.length ? upToDate.map((e) => `- [${esc(e.slug)}](${e.url}) — ${e.eco}, ${e.deps} deps`).join('\n') : '(none yet)'}
`;

writeFileSync(join(PORTFOLIO, 'CLEAN.md'), md, 'utf8');
console.log(`clean catalog: ${entries.length} of ${totalScanned} scanned repositories (${upToDate.length} fully up to date) → portfolio/CLEAN.md, portfolio/clean.json`);
