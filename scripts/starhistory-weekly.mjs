#!/usr/bin/env node
/**
 * Fetch the current Star History weekly star-gain leaderboard.
 *
 *   node scripts/starhistory-weekly.mjs
 *   node scripts/starhistory-weekly.mjs --out docs/starhistory
 *
 * Source: https://www.star-history.com/ (the server-rendered Weekly tab).
 * Writes latest.json, latest.md and history.ndjson. Each item is annotated
 * with whether it is already in portfolio/projects.json. Re-running in the
 * same week is safe: changes are computed from the previous latest.json.
 */
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const DEFAULT_URL = 'https://www.star-history.com/';
const UA = 'deps-watch-starhistory-weekly/1.0 (+https://github.com/webxed/deps-watch)';
const HELP = `Usage: node scripts/starhistory-weekly.mjs [options]

  --out DIR       output directory (default: docs/starhistory)
  --url URL       Star History page (default: ${DEFAULT_URL})
  --no-portfolio  do not annotate items with portfolio membership
  --help          show this help

Outputs in DIR: latest.json, latest.md, history.ndjson.`;

function parseArgs(argv) {
  const options = { out: join(ROOT, 'docs', 'starhistory'), url: DEFAULT_URL, annotatePortfolio: true, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') options.help = true;
    else if (a === '--out') { if (!argv[i + 1]) throw new Error('--out needs a value'); options.out = resolve(process.cwd(), argv[++i]); }
    else if (a === '--url') { if (!argv[i + 1]) throw new Error('--url needs a value'); options.url = argv[++i]; }
    else if (a === '--no-portfolio') options.annotatePortfolio = false;
    else throw new Error(`unknown argument: ${a}`);
  }
  return options;
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

async function fetchPage(url) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const response = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' }, signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const html = await response.text();
      if (!html.includes('space-y-0.5')) throw new Error('unexpected response: weekly list not found');
      return html;
    } catch (error) {
      lastError = error;
      if (attempt < 4) await sleep(attempt * 1500);
    }
  }
  throw new Error(`fetching ${url} failed after 4 attempts: ${lastError?.message ?? lastError}`);
}

const decode = (text) => String(text ?? '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'");
const plainText = (html) => decode(html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());

function parseRankChange(title) {
  if (!title) return { rankChange: 0, newToTop20: false, change: 'same' };
  let m = /^Up (\d+)/i.exec(title);
  if (m) return { rankChange: Number(m[1]), newToTop20: false, change: title };
  m = /^Down (\d+)/i.exec(title);
  if (m) return { rankChange: -Number(m[1]), newToTop20: false, change: title };
  if (/^New\b/i.test(title)) return { rankChange: null, newToTop20: true, change: title };
  return { rankChange: 0, newToTop20: false, change: title };
}

export function parseLeaderboard(html) {
  const start = html.indexOf('<ol class="space-y-0.5">');
  const end = html.indexOf('</ol>', start);
  if (start < 0 || end < 0) throw new Error('weekly leaderboard list not found; Star History markup may have changed');
  const list = html.slice(start, end);
  const entries = [...list.matchAll(/<li class="relative group">([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  if (entries.length < 10) throw new Error(`weekly leaderboard parsed only ${entries.length} entries`);

  const items = entries.map((li) => {
    const rank = Number((/shrink-0 text-right">(\d+)<\/span>/.exec(li) ?? [])[1]);
    const tipRaw = (/class="pointer-events-none[^>]*>([\s\S]*?)<\/span>/.exec(li) ?? [])[1] ?? '';
    const tip = plainText(tipRaw);
    const m = /^(.*)\s+\+([\d,]+)$/.exec(tip);
    if (!Number.isFinite(rank) || !m) throw new Error(`could not parse weekly item: ${li.slice(0, 180)}`);
    const name = m[1].trim();
    const starsGained = Number(m[2].replace(/,/g, ''));
    const title = ((/title="([^"]+)"/.exec(li) ?? [])[1] ?? '');
    const displayName = plainText((/<span class="truncate[^"]*">([^<]*)<\/span>/.exec(li) ?? [])[1] ?? name.split('/').pop());
    const href = (/<a href="([^"]+)"/.exec(li) ?? [])[1] ?? null;
    return { rank, name, displayName, starsGained, href: href ? new URL(href, DEFAULT_URL).href : `https://www.star-history.com/${name.toLowerCase()}`, ...parseRankChange(title) };
  }).sort((a, b) => a.rank - b.rank);

  const text = plainText(html);
  const range = /Updated\s+([A-Z][a-z]{2} \d{1,2}, \d{4})\s*[–-]\s*([A-Z][a-z]{2} \d{1,2}, \d{4})/.exec(text);
  if (!range) throw new Error('weekly date range not found in Star History page');
  return { from: range[1], to: range[2], items };
}

function compare(previousItems, items) {
  if (!previousItems) return null;
  const old = new Map(previousItems.map((x) => [x.name, x]));
  const cur = new Map(items.map((x) => [x.name, x]));
  const added = items.filter((x) => !old.has(x.name));
  const dropped = previousItems.filter((x) => !cur.has(x.name));
  const moved = items.filter((x) => old.has(x.name) && old.get(x.name).rank !== x.rank).map((x) => ({
    name: x.name, rank: x.rank, previousRank: old.get(x.name).rank, delta: old.get(x.name).rank - x.rank,
    starsGained: x.starsGained, starsGainedChange: x.starsGained - old.get(x.name).starsGained,
  })).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.rank - b.rank);
  return { added, dropped, moved };
}

const esc = (value) => String(value ?? '').replace(/\|/g, '\\|').replace(/\n+/g, ' ');

function renderMarkdown(snapshot) {
  const out = ['# Star History weekly top', '', `Week: **${snapshot.week.from} – ${snapshot.week.to}** · fetched ${snapshot.fetchedAt}`, '', `Source: [${snapshot.source}](${snapshot.source})`, ''];
  if (snapshot.changes) {
    out.push(`Since the previous snapshot: **${snapshot.changes.added.length} added**, **${snapshot.changes.dropped.length} dropped**, ${snapshot.changes.moved.length} rank changes.`, '');
    for (const x of snapshot.changes.added.slice(0, 10)) out.push(`- **NEW #${x.rank}** ${esc(x.name)} — +${x.starsGained} stars`);
    for (const x of snapshot.changes.moved.filter((x) => x.delta > 0).slice(0, 8)) out.push(`- ↑ #${x.previousRank} → #${x.rank} ${esc(x.name)} (+${x.delta})`);
    out.push('');
  }
  out.push('| Rank | Repository | Stars gained | Change | In portfolio |', '|---:|---|---:|---|---|');
  for (const x of snapshot.items) out.push(`| ${x.rank} | [${esc(x.name)}](${x.href}) | +${x.starsGained} | ${esc(x.change)} | ${x.inPortfolio ? 'yes' : '**no**'} |`);
  out.push('', `Not in our portfolio yet: ${snapshot.missingFromPortfolio.length ? snapshot.missingFromPortfolio.join(', ') : 'none'}`, '');
  return out.join('\n');
}

function printSummary(snapshot) {
  console.log(`Star History weekly ${snapshot.week.from} – ${snapshot.week.to} (${snapshot.items.length} items)`);
  for (const x of snapshot.items) console.log(`  #${String(x.rank).padStart(2)} ${x.name.padEnd(42)} +${String(x.starsGained).padStart(6)} ${x.inPortfolio ? '' : ' NOT IN PORTFOLIO'}${x.rankChange ? ` [${x.change}]` : ''}`);
  if (snapshot.changes) console.log(`  changes vs previous snapshot: +${snapshot.changes.added.length} / -${snapshot.changes.dropped.length} / moved ${snapshot.changes.moved.length}`);
  console.log(`  not in portfolio: ${snapshot.missingFromPortfolio.length ? snapshot.missingFromPortfolio.join(', ') : 'none'}`);
}

let options;
try { options = parseArgs(process.argv.slice(2)); } catch (error) { console.error(`starhistory-weekly: ${error.message}`); process.exit(2); }
if (options.help) { console.log(HELP); process.exit(0); }

try {
  const html = await fetchPage(options.url);
  const parsed = parseLeaderboard(html);
  const previous = existsSync(join(options.out, 'latest.json')) ? JSON.parse(await readFile(join(options.out, 'latest.json'), 'utf8')) : null;

  let known = null;
  if (options.annotatePortfolio) {
    const projects = JSON.parse(await readFile(join(ROOT, 'portfolio', 'projects.json'), 'utf8'));
    known = new Set((projects.projects ?? []).map((p) => p.slug.toLowerCase()));
  }
  const items = parsed.items.map((x) => ({ ...x, ...(known ? { inPortfolio: known.has(x.name.toLowerCase()) } : {}) }));
  const snapshot = {
    schema: 1,
    source: options.url,
    fetchedAt: new Date().toISOString(),
    week: { from: parsed.from, to: parsed.to },
    items,
    missingFromPortfolio: known ? items.filter((x) => !x.inPortfolio).map((x) => x.name) : [],
    changes: compare(previous?.items, items),
  };

  await mkdir(options.out, { recursive: true });
  await writeFile(join(options.out, 'latest.json'), JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  await writeFile(join(options.out, 'latest.md'), renderMarkdown(snapshot), 'utf8');
  await appendFile(join(options.out, 'history.ndjson'), JSON.stringify(snapshot) + '\n', 'utf8');
  printSummary(snapshot);
  console.log(`\nWrote ${join(options.out, 'latest.json')}\n      ${join(options.out, 'latest.md')}\n      ${join(options.out, 'history.ndjson')}`);
} catch (error) {
  console.error(`starhistory-weekly: ${error.message}`);
  process.exitCode = 1;
}
