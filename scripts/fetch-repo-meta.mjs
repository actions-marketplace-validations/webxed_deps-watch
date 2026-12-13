#!/usr/bin/env node
/**
 * Fetches repository metadata for the portfolio: stars and release-asset downloads.
 *
 *   GITHUB_TOKEN=... node scripts/fetch-repo-meta.mjs
 *
 * Writes portfolio/repo-meta.json: { slug: { stars, downloads, archived, pushedAt, fetchedAt } }
 * Only release assets are counted as "downloads" — it is what GitHub exposes publicly.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECTS = join(ROOT, 'portfolio', 'projects.json');
const OUT = join(ROOT, 'portfolio', 'repo-meta.json');
const TOKEN = process.env.GITHUB_TOKEN ?? '';
if (!TOKEN) {
  console.error('GITHUB_TOKEN is required');
  process.exit(1);
}

const projects = JSON.parse(readFileSync(PROJECTS, 'utf8')).projects;
const previous = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')).repos ?? {}) : {};
const STARS_ONLY = process.argv.includes('--stars-only');
const fetchedAt = new Date().toISOString().slice(0, 16) + 'Z';

const api = async (path) => {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    let res;
    try {
      res = await fetch(`https://api.github.com${path}`, {
        headers: { authorization: `Bearer ${TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'deps-watch-meta' },
      });
    } catch (error) {
      // a flaky socket must not fail the whole board build: back off and keep going
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      continue;
    }
    if (res.ok) return res.json();
    if (res.status === 404) return null;
    const wait = Number(res.headers.get('retry-after') ?? 5) * 1000;
    await new Promise((r) => setTimeout(r, wait));
  }
  return null;
};

const results = {};
let done = 0;
const queue = [...projects];

const worker = async () => {
  while (queue.length) {
    const p = queue.shift();
    const repo = await api(`/repos/${p.slug}`);
    if (!repo) {
      if (previous[p.slug]) results[p.slug] = previous[p.slug];
      done += 1;
      continue;
    }
    let downloads = previous[p.slug]?.downloads ?? 0;
    if (!STARS_ONLY) {
      const releases = (await api(`/repos/${p.slug}/releases?per_page=100`)) ?? [];
      downloads = 0;
      for (const rel of releases) {
        for (const asset of rel.assets ?? []) downloads += asset.download_count ?? 0;
      }
    }
    results[p.slug] = {
      stars: repo.stargazers_count ?? 0,
      downloads,
      archived: Boolean(repo.archived),
      pushedAt: repo.pushed_at ?? null,
      fetchedAt,
    };
    done += 1;
    if (done % 50 === 0) console.log(`  ${done}/${projects.length}`);
  }
};

try {
  await Promise.all(Array.from({ length: 8 }, worker));
} catch (error) {
  // a flaky socket must not fail the whole board build
  console.warn(`metadata fetch stopped early: ${String(error.message).slice(0, 120)}`);
}
for (const p of projects) if (!results[p.slug] && previous[p.slug]) results[p.slug] = previous[p.slug];

writeFileSync(OUT, JSON.stringify({ fetchedAt, repos: results }, null, 2) + '\n');
const withStars = Object.values(results).filter((r) => r.stars > 0).length;
console.log(`repo-meta: ${Object.keys(results).length} repositories, ${withStars} with stars → ${OUT}`);
