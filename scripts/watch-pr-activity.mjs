#!/usr/bin/env node
/**
 * Snapshot the detailed GitHub activity (reviews, issue comments, inline review
 * comments) for every PR in submissions.json, and report what changed since the
 * previous snapshot.
 *
 *   GITHUB_TOKEN=... node scripts/watch-pr-activity.mjs
 *   GITHUB_TOKEN=... node scripts/watch-pr-activity.mjs --out docs/pr-activity.json
 *
 * State/checks/comments for the public status page come from
 * watch-submissions.mjs; this helper is for the extra detail that page omits.
 * The output lives under ignored docs/ by default.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const OUT = outIndex >= 0 && args[outIndex + 1] ? resolve(process.cwd(), args[outIndex + 1]) : join(ROOT, 'docs', 'pr-activity.json');
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: GITHUB_TOKEN=... node scripts/watch-pr-activity.mjs [--out FILE]');
  process.exit(0);
}
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
if (!token) { console.error('GITHUB_TOKEN is required'); process.exit(1); }

async function api(path) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'deps-watch-pr-activity' },
  });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

const item = (x) => ({ id: x.id, author: x.user?.login ?? null, authorAssociation: x.author_association ?? null, body: x.body ?? '', createdAt: x.created_at ?? x.submitted_at ?? null, url: x.html_url ?? null, state: x.state ?? null });

async function snapshot(entry) {
  const { repo, number } = entry;
  const base = `/repos/${repo}/pulls/${number}`;
  const [pr, reviews, comments, inline] = await Promise.all([
    api(base), api(`${base}/reviews?per_page=100`), api(`/repos/${repo}/issues/${number}/comments?per_page=100`), api(`${base}/comments?per_page=100`),
  ]);
  return {
    repo, number, url: pr.html_url, title: pr.title, state: pr.merged ? 'merged' : pr.state, mergedAt: pr.merged_at ?? null,
    createdAt: pr.created_at, updatedAt: pr.updated_at, mergeable: pr.mergeable ?? null, mergeableState: pr.mergeable_state ?? null,
    head: pr.head?.sha ?? null, reviews: reviews.map(item), comments: comments.map(item), inline: inline.map(item),
  };
}

const db = JSON.parse(readFileSync(join(ROOT, 'submissions.json'), 'utf8'));
const entries = db.prs ?? [];
const previous = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
const current = [];
for (let i = 0; i < entries.length; i += 6) {
  current.push(...await Promise.all(entries.slice(i, i + 6).map(snapshot)));
}
const old = new Map((previous?.prs ?? []).map((p) => [`${p.repo}#${p.number}`, p]));
const changes = [];
for (const p of current) {
  const q = old.get(`${p.repo}#${p.number}`);
  if (!q) { changes.push(`NEW ${p.repo}#${p.number} ${p.state}`); continue; }
  if (q.state !== p.state) changes.push(`STATE ${p.repo}#${p.number}: ${q.state} → ${p.state}`);
  for (const [kind, key] of [['review', 'reviews'], ['comment', 'comments'], ['inline', 'inline']]) {
    const seen = new Set((q[key] ?? []).map((x) => x.id));
    for (const x of p[key] ?? []) if (!seen.has(x.id)) changes.push(`${kind.toUpperCase()} ${p.repo}#${p.number} by ${x.author ?? '?'} at ${x.createdAt ?? '?'}: ${(x.body || '').split('\n').find(Boolean)?.slice(0, 180) ?? '(empty)'}`);
  }
}
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), prs: current }, null, 1) + '\n');
const counts = current.reduce((a, p) => { a[p.state] = (a[p.state] ?? 0) + 1; return a; }, {});
console.log(`PR activity snapshot: ${current.length} PRs · ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
if (previous) { console.log(`${changes.length} change(s) since ${previous.generatedAt}`); for (const line of changes) console.log('  ' + line); }
console.log(`Wrote ${OUT}`);
