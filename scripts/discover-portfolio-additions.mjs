#!/usr/bin/env node
/**
 * Finds new projects for portfolio/projects.json: popular, alive repositories
 * that are not in the portfolio yet. Scanning is done by CI (portfolio.yml);
 * this script only discovers candidates and appends them to the list.
 *
 *   node discover-portfolio-additions.mjs --dry-run
 *   node discover-portfolio-additions.mjs --measure   # cohort size, no write
 *   node discover-portfolio-additions.mjs --limit 80 --apply
 *   node discover-portfolio-additions.mjs --cohort-cap 1000  # top-N by stars (default)
 *
 * `--measure` answers "how big is the cohort?" without scanning or writing:
 * it runs the whole query grid, records each query's `total_count`, and checks
 * the manifest ratio on a deterministic 40-repo sample (one contents call per
 * sampled repo) to extrapolate how many results are actually scannable. It
 * reads only the first 3 pages per query, so the printed "ceiling with full
 * pagination" is the upper bound the grid can reach after more pagination.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const PROJECTS = join(REPO, 'portfolio', 'projects.json');
const OUT = join(REPO, 'portfolio', 'discovery-candidates.json');

const args = process.argv.slice(2);
const arg = (name, fallback = null) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const dryRun = args.includes('--dry-run');
const measure = args.includes('--measure');
const apply = args.includes('--apply');
const limit = measure
  ? Number(arg('--limit', '1000000'))
  : Number(arg('--limit', '80'));
// `--measure` reads up to the full 1000-result window per query (100 per page,
// at most 10 pages) so the cohort size is not truncated by the page cap. Normal
// discovery keeps its lighter 25×3 window.
const perPage = Number(arg('--per-page', measure ? '100' : '25'));
const maxPages = Number(arg('--max-pages', measure ? '10' : '3'));
// The public cohort stays bounded: beyond ~1000 repositories the scan cost
// outweighs the value (see docs/COHORT.md). `--cohort-cap 0` disables the cap.
const cohortCap = Number(arg('--cohort-cap', '1000'));

const ECO = {
  TypeScript: 'npm', JavaScript: 'npm', Svelte: 'npm', Vue: 'npm',
  Python: 'pypi', Rust: 'cargo', Go: 'go', Java: 'maven', Kotlin: 'maven',
  'C#': 'nuget', PHP: 'composer', Ruby: 'rubygems', Dart: 'pub',
};
// collections, courses and Awesome lists do not belong in the portfolio
const SKIP_DESC = /awesome|books|roadmap|tutorial|primer|course|interview|resources|cheatsheet|curriculum|learning|guide|examples|collection|list of|definitive list|algorithms implemented|agent skills|share interesting|template for|boilerplate/i;

const known = new Set();
if (existsSync(PROJECTS)) {
  for (const p of JSON.parse(readFileSync(PROJECTS, 'utf8')).projects ?? []) known.add(p.slug.toLowerCase());
}

const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
const languages = Object.keys(ECO);
const queries = [];
for (const language of languages) {
  queries.push(`stars:8000..60000 archived:false fork:false language:"${language}" pushed:>${since}`);
  queries.push(`stars:2000..8000 archived:false fork:false language:"${language}" pushed:>${since}`);
}
// topic queries: what people are reading right now
for (const topic of ['mcp', 'ai-agents', 'llm', 'security', 'devops']) {
  queries.push(`topic:${topic} stars:1000..30000 archived:false fork:false pushed:>${since}`);
}

const gh = (url) => JSON.parse(execFileSync('gh', ['api', '-X', 'GET', url], { encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'ignore'] }));

// the portfolio only makes sense for projects with a dependency manifest
const MANIFESTS = new Set(['package.json', 'pyproject.toml', 'requirements.txt', 'setup.py', 'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'composer.json', 'Gemfile', 'pubspec.yaml', 'Pipfile']);
const manifestCache = new Map();
const hasManifest = (slug) => {
  if (manifestCache.has(slug)) return manifestCache.get(slug);
  let ok = false;
  try {
    const listing = gh(`https://api.github.com/repos/${slug}/contents/`);
    ok = Array.isArray(listing) && listing.some((e) => MANIFESTS.has(e.name) || /\.csproj$/.test(e.name));
  } catch {
    ok = false;
  }
  manifestCache.set(slug, ok);
  return ok;
};

const found = new Map();
let requests = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Measurement counters: what the query grid reaches before any scan happens.
const queryTotals = new Map();
let cheapMatches = 0;
let manifestChecks = 0;
let withManifest = 0;
// `--measure` mode: cheap matches only, no contents calls per candidate.
const measureCohort = new Map();
// Slices whose total_count still exceeds the 1000-result window after being
// split down to a single day.
const unsplittable = [];

const today = new Date().toISOString().slice(0, 10);
const nextDay = (date) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const midDay = (from, to) => {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return new Date(a + Math.floor((b - a) / 2)).toISOString().slice(0, 10);
};
const withRange = (query, from, to) => query.replace(/pushed:>\S+/, `pushed:${from}..${to}`);

// Work queue of (base query, pushed-date range). In `--measure` a slice with
// more than 1000 results is split by date instead of pretending the window is
// the whole cohort.
const queue = queries.map((query) => ({ query, from: since, to: today }));
while (queue.length > 0 && found.size < limit) {
  const work = queue.shift();
  const q = withRange(work.query, work.from, work.to);
  for (let page = 1; page <= maxPages; page += 1) {
    if (found.size >= limit) break;
    if (page > 1 && (page - 1) * perPage >= Math.min(queryTotals.get(q)?.total ?? 0, 1000)) {
      // All results this slice can ever return have been read already.
      break;
    }
    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&per_page=${perPage}&page=${page}&sort=updated`;
    let payload;
    try {
      payload = gh(url);
    } catch (error) {
      await sleep(15000);
      try {
        payload = gh(url);
      } catch {
        break;
      }
    }
    requests += 1;
    const total = payload.total_count ?? 0;
    if (page === 1) {
      if (measure && total > 1000) {
        if (work.from < work.to) {
          const mid = midDay(work.from, work.to);
          if (mid >= work.from && mid < work.to) {
            queue.push({ query: work.query, from: work.from, to: mid });
            queue.push({ query: work.query, from: nextDay(mid), to: work.to });
            await sleep(2200);
            break;
          }
        }
        unsplittable.push({ q, total });
      }
      queryTotals.set(q, {
        total,
        incomplete: payload.incomplete_results === true,
      });
    }
    for (const item of payload.items ?? []) {
      const slug = item.full_name;
      if (known.has(slug.toLowerCase()) || found.has(slug)) continue;
      if (SKIP_DESC.test(item.description ?? '')) continue;
      if (!item.language || !ECO[item.language]) continue;
      if ((item.size ?? 0) > 300000) continue;
      if (measure) {
        // Measure mode never calls the contents API per candidate: it is the
        // expensive part and the manifest ratio is sampled at the end.
        if (!measureCohort.has(slug)) {
          measureCohort.set(slug, {
            eco: ECO[item.language],
            stars: item.stargazers_count ?? 0,
          });
          cheapMatches += 1;
        }
        continue;
      }
      cheapMatches += 1;
      manifestChecks += 1;
      if (!hasManifest(slug)) continue;
      withManifest += 1;
      found.set(slug, {
        slug,
        eco: ECO[item.language],
        stars: item.stargazers_count,
        openIssues: item.open_issues_count,
        pushedAt: item.pushed_at,
        language: item.language,
        topics: item.topics ?? [],
        description: (item.description ?? '').slice(0, 140),
        query: q,
      });
    }
    await sleep(2200);
  }
}

let candidates = [...found.values()].sort((a, b) => b.stars - a.stars);
if (cohortCap > 0 && candidates.length > cohortCap) {
  console.log(`cohort cap: keeping top ${cohortCap} of ${candidates.length} by stars`);
  candidates = candidates.slice(0, cohortCap);
}

if (measure) {
  const capped = unsplittable;
  const cohort = [...measureCohort.entries()]
    .map(([slug, meta]) => ({ slug, ...meta }))
    .sort((a, b) => b.stars - a.stars);
  // Manifest presence on a deterministic sample: the ratio is what turns
  // "popular Rust/JS repositories" into "repositories we can actually scan".
  const SAMPLE = Math.min(40, cohort.length);
  let sampleHits = 0;
  for (const item of cohort.slice(0, SAMPLE)) {
    if (hasManifest(item.slug)) sampleHits += 1;
  }
  const ratio = SAMPLE === 0 ? 0 : sampleHits / SAMPLE;
  const estimated = Math.round(cohort.length * ratio);
  // One query can return at most 1000 results; the ceiling is what the grid
  // could reach with full pagination, before deduplication across queries.
  const ceiling = [...queryTotals.values()].reduce((sum, s) => sum + Math.min(s.total, 1000), 0);
  const slices = queryTotals.size;
  const SAMPLE_PAGES = perPage * maxPages; // window read per query in this run
  const byEco = new Map();
  let band2k = 0;
  let band8k = 0;
  for (const c of cohort) {
    byEco.set(c.eco, (byEco.get(c.eco) ?? 0) + 1);
    if (c.stars >= 8000) band8k += 1;
    else band2k += 1;
  }
  const ecoLine = [...byEco.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([eco, n]) => `${eco} ${n}`)
    .join(' · ');
  const AVG_DEPS = 135; // measured across the current portfolio (19 763 / 146)
  const SCAN_SECS = 20; // conservative per-repo estimate at 8 workers
  console.log('\nCohort measurement (no scan, no write)');
  console.log(`  queries: ${queries.length} · slices after date splitting: ${slices} · search API calls: ${requests}`);
  if (capped.length > 0) {
    console.log(
      `  still over the 1000-result cap on a single day: ${capped.length} slice(s)`
    );
    for (const s of capped.slice(0, 8)) {
      console.log(`    ${s.total}+ ${s.q}`);
    }
  }
  console.log(
    `  sampled cohort: ${cohort.length} cheap matches (window up to ${SAMPLE_PAGES} per query; a query with total_count > 1000 stops at 1000), manifest sample ${sampleHits}/${SAMPLE} (${Math.round(ratio * 100)}%) → ≈ ${estimated} scannable`
  );
  console.log(
    `  reachable by the grid (sum of min(total, 1000)): ≈ ${ceiling} results before dedup (${Math.round(ratio * 100)}% manifest → ≈ ${Math.round(ceiling * ratio)} scannable)`
  );
  console.log(`  by ecosystem: ${ecoLine || '(none)'}`);
  console.log(`  by stars: 2000-8000 ${band2k} · 8000+ ${band8k}`);
  console.log(
    `  rough scan cost: ≈ ${estimated * AVG_DEPS} deps, ≈ ${Math.round((estimated * SCAN_SECS) / 60)} min of CI at ${SCAN_SECS}s/repo`
  );
  console.log('  (nothing written)');
}

if (!dryRun && !measure) {
  writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), requests, candidates }, null, 1) + '\n', 'utf8');
}

if (!measure) {
  console.log(
    `queries: ${queries.length}, API calls: ${requests}, new candidates: ${candidates.length}`
  );
  for (const c of candidates.slice(0, 25)) {
    console.log(
      `  ${String(c.stars).padStart(6)}★ ${c.eco.padEnd(9)} ${c.slug.padEnd(45)} ${c.description.slice(0, 60)}`
    );
  }
  if (!dryRun) console.log(`\nfile: ${OUT}`);
  else console.log('\n(dry run: file not written)');
}

if (apply && !measure) {
  const db = JSON.parse(readFileSync(PROJECTS, 'utf8'));
  const have = new Set((db.projects ?? []).map((p) => p.slug.toLowerCase()));
  let fresh = candidates.filter((c) => !have.has(c.slug.toLowerCase()));
  // The cohort cap bounds the whole portfolio, not just one discovery run: the
  // candidates are already sorted by stars, so only the remaining slots are
  // filled.
  if (cohortCap > 0) {
    const room = Math.max(0, cohortCap - (db.projects ?? []).length);
    if (fresh.length > room) {
      console.log(`cohort cap: adding top ${room} of ${fresh.length} new candidates (portfolio ${(db.projects ?? []).length}/${cohortCap})`);
      fresh = fresh.slice(0, room);
    }
  }
  const added = fresh.map((c) => ({ slug: c.slug, eco: c.eco }));
  db.projects = [...(db.projects ?? []), ...added].sort((a, b) => a.slug.localeCompare(b.slug));
  db.updatedAt = new Date().toISOString().slice(0, 16) + 'Z';
  writeFileSync(PROJECTS, JSON.stringify(db, null, 1) + '\n', 'utf8');
  console.log(`added to ${PROJECTS}: ${added.length} (total ${db.projects.length})`);
}
