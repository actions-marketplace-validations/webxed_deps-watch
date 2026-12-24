#!/usr/bin/env node
/**
 * Watch the Trendshift repository leaderboards through a local proxy.
 *
 *   node scripts/trendshift-watch.mjs
 *   node scripts/trendshift-watch.mjs --periods daily,weekly --out docs/trendshift
 *   node scripts/trendshift-watch.mjs --watch 30
 *   node scripts/trendshift-watch.mjs --proxy http://127.0.0.1:25345
 *
 * Defaults: fetch daily, weekly, monthly and yearly; try the HTTP proxy on
 * 127.0.0.1:25345 and the SOCKS5 proxy on 127.0.0.1:25344; write snapshots,
 * a Markdown report and an append-only history under docs/trendshift/.
 *
 * Network: curl is used because Node's fetch does not honour proxy environment
 * variables. HTTPS_PROXY / HTTP_PROXY / ALL_PROXY are used when set; --direct
 * skips proxies. A failed period is reported and does not discard the others.
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const ORIGIN = 'https://trendshift.io';
const PERIOD_URLS = { daily: '/', weekly: '/weekly', monthly: '/monthly', yearly: '/yearly' };
const PERIODS = Object.keys(PERIOD_URLS);
const USER_AGENT = 'deps-watch-trendshift-watch/1.0 (+https://github.com/webxed/deps-watch)';
const execFileP = promisify(execFile);

const HELP = `Usage: node scripts/trendshift-watch.mjs [options]

  --periods daily,weekly,monthly,yearly  periods to fetch (default: all)
  --out DIR                             output directory (default: docs/trendshift)
  --watch MINUTES                       poll repeatedly; 30 if the number is omitted
  --proxy URL                           proxy URL; repeat or comma-separate
  --http-proxy HOST:PORT                HTTP proxy (default 127.0.0.1:25345)
  --socks5 HOST:PORT                    SOCKS5 proxy (default 127.0.0.1:25344)
  --direct                              do not use a proxy
  --limit N                             rows per period in the Markdown report
  --help                                show this help

Outputs in DIR: latest.json (machine-readable), latest.md (report), history.ndjson.`;

function normalizeProxy(raw, socks = false) {
  let value = String(raw).trim();
  if (!value) throw new Error('empty proxy');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = (socks ? 'socks5h://' : 'http://') + value;
  if (socks && /^socks5:\/\//i.test(value)) value = value.replace(/^socks5:/i, 'socks5h:');
  let u;
  try { u = new URL(value); } catch { throw new Error(`invalid proxy URL: ${raw}`); }
  if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(u.protocol)) throw new Error(`unsupported proxy protocol: ${raw}`);
  if (!u.port || Number(u.port) > 65535) throw new Error(`invalid proxy port in: ${raw}`);
  return u.href.replace(/\/$/, '');
}

function defaultProxies() {
  const out = [];
  const add = (x) => { if (x && !out.includes(x)) out.push(x); };
  add(process.env.TRENDSHIFT_HTTP_PROXY || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.https_proxy || process.env.http_proxy);
  add(process.env.TRENDSHIFT_SOCKS_PROXY || process.env.ALL_PROXY || process.env.all_proxy);
  add('http://127.0.0.1:25345');
  add('socks5h://127.0.0.1:25344');
  return out.map((x) => { try { return normalizeProxy(x); } catch { return null; } }).filter(Boolean);
}

function parseArgs(argv) {
  const options = { periods: [...PERIODS], out: join(ROOT, 'docs', 'trendshift'), watchMinutes: 0, limit: 25, proxies: [], direct: false, help: false };
  const valueAfter = (i, name) => {
    if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(`${name} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') options.help = true;
    else if (a === '--periods') {
      const val = valueAfter(i++, a);
      options.periods = val.split(',').map((x) => x.trim().toLowerCase().replace(/^\/+|\/+$/g, '')).map((x) => x === '' ? 'daily' : x);
      for (const p of options.periods) if (!PERIODS.includes(p)) throw new Error(`unknown period: ${p}`);
      options.periods = [...new Set(options.periods)];
    } else if (a === '--out') options.out = resolve(process.cwd(), valueAfter(i++, a));
    else if (a === '--limit') {
      options.limit = Number(valueAfter(i++, a));
      if (!Number.isInteger(options.limit) || options.limit < 1) throw new Error('--limit must be a positive integer');
    } else if (a === '--watch') {
      let n = 30;
      if (argv[i + 1] && /^\d+$/.test(argv[i + 1])) n = Number(argv[++i]);
      if (n < 1) throw new Error('--watch minutes must be at least 1');
      options.watchMinutes = n;
    } else if (a === '--proxy') {
      for (const p of valueAfter(i++, a).split(',')) options.proxies.push(normalizeProxy(p));
    } else if (a === '--http-proxy') options.proxies.push(normalizeProxy(valueAfter(i++, a)));
    else if (a === '--socks5') options.proxies.push(normalizeProxy(valueAfter(i++, a), true));
    else if (a === '--direct') options.direct = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  if (options.direct) options.proxies = [null];
  else if (options.proxies.length === 0) options.proxies = defaultProxies();
  return options;
}

function curlArgs(url, proxy) {
  const args = ['-fsSL', '--compressed', '--connect-timeout', '10', '--max-time', '45', '--retry', '2', '--retry-delay', '1', '--retry-all-errors', '-A', USER_AGENT];
  if (proxy) args.push('-x', proxy);
  args.push(url);
  return args;
}

async function fetchHtml(url, proxy) {
  try {
    const { stdout } = await execFileP('curl', curlArgs(url, proxy), { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 75000, windowsHide: true });
    if (!stdout || !stdout.includes('<html')) throw new Error('response was not an HTML page');
    return stdout;
  } catch (error) {
    const detail = String(error.stderr || error.message || error).trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 300);
    throw new Error(`${proxy || 'direct'}: ${detail}`);
  }
}

async function fetchWithProxies(url, proxies) {
  const errors = [];
  for (const proxy of proxies) {
    try { return { html: await fetchHtml(url, proxy), proxy: proxy || 'direct' }; }
    catch (error) { errors.push(error.message); }
  }
  throw new Error(errors.join(' | '));
}

/** Decode the Next.js RSC stream: every self.__next_f.push([1, "..."]) string is one chunk. */
function nextFlightText(html) {
  let text = '';
  let pos = 0;
  const marker = 'self.__next_f.push(';
  while ((pos = html.indexOf(marker, pos)) >= 0) {
    const start = html.indexOf('(', pos) + 1;
    const end = html.indexOf(')</script>', start);
    if (end < 0) break;
    try {
      const arg = JSON.parse(html.slice(start, end).trim());
      if (Array.isArray(arg) && arg[0] === 1 && typeof arg[1] === 'string') text += arg[1];
    } catch { /* not a JSON RSC chunk */ }
    pos = end + 1;
  }
  return text;
}

/** JSON.parse a bracketed expression at `start`, respecting strings and escapes. */
function readJsonArray(text, start) {
  if (text[start] !== '[') throw new Error('expected a JSON array');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) return JSON.parse(text.slice(start, i + 1));
  }
  throw new Error('unterminated JSON array');
}

function extractInitialData(html) {
  const flight = nextFlightText(html);
  if (!flight) throw new Error('Next.js flight data not found');
  let pos = 0;
  while ((pos = flight.indexOf('"initialData":', pos)) >= 0) {
    const start = flight.indexOf('[', pos + '"initialData":'.length);
    if (start < 0) break;
    try {
      const value = readJsonArray(flight, start);
      if (Array.isArray(value) && value.some((x) => x && typeof x.full_name === 'string')) return value;
    } catch { /* try the next occurrence */ }
    pos = start + 1;
  }
  throw new Error('Trendshift initialData list not found; the page layout may have changed');
}

function listNameFromJsonLd(html) {
  for (const match of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const value = JSON.parse(match[1]);
      if (Array.isArray(value.itemListElement) && value.name) return value.name;
    } catch { /* ignore malformed JSON-LD */ }
  }
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return title ? title[1].replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim() : null;
}

function normalizeItem(item) {
  const description = item.repository_description == null ? null : String(item.repository_description).replace(/\s+/g, ' ').trim();
  return {
    rank: Number(item.rank),
    name: String(item.full_name),
    repositoryId: item.repository_id ?? null,
    repositoryUrl: `https://github.com/${item.full_name}`,
    trendshiftUrl: item.repository_id ? `${ORIGIN}/repositories/${item.repository_id}` : null,
    description: description || null,
    language: item.repository_language || item.language || null,
    stars: Number(item.repository_stars ?? 0),
    forks: Number(item.repository_forks ?? 0),
    starsGained: Number(item.repository_stars_gained ?? 0),
    forksGained: Number(item.repository_forks_gained ?? 0),
    score: item.score == null ? null : Number(item.score),
    createdAt: item.repository_created_at || null,
    tags: Array.isArray(item.tags) ? item.tags.map((t) => t.display_name || t.name || t.slug).filter(Boolean) : [],
    mentions: Array.isArray(item.social_mention_platforms) ? item.social_mention_platforms.map(String) : [],
    likes: Number(item.like_count ?? 0),
    bookmarks: Number(item.bookmark_count ?? 0),
    date: item.date || null
  };
}

async function fetchPeriod(period, proxies) {
  const pageUrl = ORIGIN + PERIOD_URLS[period];
  const { html, proxy } = await fetchWithProxies(pageUrl, proxies);
  const items = extractInitialData(html).map(normalizeItem).filter((x) => x.name).sort((a, b) => a.rank - b.rank);
  if (!items.length) throw new Error('Trendshift returned an empty leaderboard');
  return { pageUrl, listName: listNameFromJsonLd(html), proxy, items };
}

function compare(previousItems, currentItems) {
  if (!previousItems) return null;
  const old = new Map(previousItems.map((x) => [x.name, x]));
  const cur = new Map(currentItems.map((x) => [x.name, x]));
  const added = currentItems.filter((x) => !old.has(x.name));
  const dropped = previousItems.filter((x) => !cur.has(x.name));
  const moved = currentItems.filter((x) => old.has(x.name) && old.get(x.name).rank !== x.rank).map((x) => ({
    name: x.name, rank: x.rank, previousRank: old.get(x.name).rank, delta: old.get(x.name).rank - x.rank, starsGained: x.starsGained
  }));
  const risers = moved.filter((x) => x.delta > 0).sort((a, b) => b.delta - a.delta || a.rank - b.rank);
  const fallers = moved.filter((x) => x.delta < 0).sort((a, b) => a.delta - b.delta || a.rank - b.rank);
  return { new: added, dropped, risers, fallers };
}

const md = (value) => String(value ?? '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\n+/g, ' ');
const short = (value, max = 160) => { const s = String(value ?? '').replace(/\s+/g, ' ').trim(); return s.length > max ? s.slice(0, max - 1) + '…' : s; };

function renderMarkdown(snapshot, options) {
  const out = ['# Trendshift watch', '', `Fetched: ${snapshot.fetchedAt}`, '', `Source: [trendshift.io](${ORIGIN}/)`, ''];
  if (snapshot.errors?.length) {
    out.push('## Scan errors', '');
    for (const e of snapshot.errors) out.push(`- **${e.period}**: ${short(e.error, 240)}`);
    out.push('');
  }
  for (const period of PERIODS) {
    const entry = snapshot.periods[period];
    if (!entry) continue;
    out.push(`## ${period[0].toUpperCase() + period.slice(1)} — ${md(entry.listName || '')}`, '');
    out.push(`Observed ${entry.fetchedAt} via ${entry.proxy === 'direct' ? 'direct' : entry.proxy}. [Leaderboard](${entry.pageUrl})`, '');
    if (entry.changes) {
      const c = entry.changes;
      out.push(`Since the previous snapshot: **${c.new.length} new**, **${c.dropped.length} dropped**, **${c.risers.length} rising** (only where rank changed).`, '');
      for (const x of c.new.slice(0, 10)) out.push(`- **NEW #${x.rank}** [${md(x.name)}](${x.repositoryUrl}) — +${x.starsGained} stars in period; ${x.language || 'unknown language'}${x.description ? ' — ' + short(md(x.description)) : ''}`);
      for (const x of c.risers.slice(0, 10)) out.push(`- **UP ${x.previousRank} → ${x.rank}** [${md(x.name)}](https://github.com/${x.name}) — +${x.delta} places`);
      for (const x of c.dropped.slice(0, 10)) out.push(`- **DROPPED** ${md(x.name)} (was #${x.rank})`);
      out.push('');
    } else out.push('First snapshot for this period.', '');
    out.push('| Rank | Repository | Stars gained | Total stars | Language | Tags | Score |', '|---:|---|---:|---:|---|---|---:|');
    for (const x of entry.items.slice(0, options.limit)) out.push(`| ${x.rank} | [${md(x.name)}](${x.repositoryUrl}) | +${x.starsGained} | ${x.stars} | ${md(x.language || '—')} | ${md(x.tags.join(', ') || '—')} | ${x.score ?? '—'} |`);
    out.push('');
  }
  return out.join('\n') + '\n';
}

function renderConsole(snapshot, options) {
  const lines = [`Trendshift ${snapshot.fetchedAt}`];
  for (const period of PERIODS) {
    const entry = snapshot.periods[period];
    if (!entry) continue;
    lines.push('', `${period.toUpperCase()} — ${entry.listName || ''} (${entry.items.length} items; via ${entry.proxy})`);
    if (!entry.changes) {
      lines.push('  first snapshot: ' + entry.items.slice(0, Math.min(5, options.limit)).map((x) => `#${x.rank} ${x.name} (+${x.starsGained}★)`).join('; '));
      continue;
    }
    const c = entry.changes;
    lines.push(`  new ${c.new.length} · dropped ${c.dropped.length} · risers ${c.risers.length} · fallers ${c.fallers.length}`);
    for (const x of c.new.slice(0, options.limit)) lines.push(`  NEW #${x.rank} ${x.name} (+${x.starsGained}★${x.language ? ', ' + x.language : ''})`);
    for (const x of c.risers.slice(0, Math.min(5, options.limit))) lines.push(`  UP #${x.previousRank} → #${x.rank} ${x.name} (+${x.delta})`);
    for (const x of c.fallers.slice(0, Math.min(5, options.limit))) lines.push(`  DOWN #${x.previousRank} → #${x.rank} ${x.name} (${x.delta})`);
    for (const x of c.dropped.slice(0, Math.min(5, options.limit))) lines.push(`  DROPPED ${x.name} (was #${x.rank})`);
  }
  if (snapshot.errors?.length) for (const e of snapshot.errors) lines.push('', `WARN ${e.period}: ${short(e.error, 240)}`);
  return lines.join('\n');
}

async function pollOnce(options) {
  await mkdir(options.out, { recursive: true });
  const latestPath = join(options.out, 'latest.json');
  const historyPath = join(options.out, 'history.ndjson');
  const reportPath = join(options.out, 'latest.md');
  let previous = null;
  if (existsSync(latestPath)) {
    try { previous = JSON.parse(await readFile(latestPath, 'utf8')); }
    catch (error) { console.error(`Ignoring unreadable previous snapshot ${latestPath}: ${error.message}`); }
  }
  const snapshot = { schema: 1, source: ORIGIN, fetchedAt: new Date().toISOString(), periods: { ...(previous?.periods || {}) }, errors: [] };
  let fetched = 0;
  for (const period of options.periods) {
    try {
      const data = await fetchPeriod(period, options.proxies);
      const entry = { ...data, fetchedAt: new Date().toISOString() };
      entry.changes = compare(previous?.periods?.[period]?.items, data.items);
      snapshot.periods[period] = entry;
      fetched++;
    } catch (error) {
      snapshot.errors.push({ period, error: String(error.message || error) });
    }
  }
  if (fetched === 0) throw new Error(`No period fetched. ${snapshot.errors.map((x) => `${x.period}: ${x.error}`).join(' | ')}`);
  await writeFile(latestPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  await appendFile(historyPath, JSON.stringify(snapshot) + '\n', 'utf8');
  await writeFile(reportPath, renderMarkdown(snapshot, options), 'utf8');
  console.log(renderConsole(snapshot, options));
  console.log(`\nWrote ${latestPath}\n      ${reportPath}\n      ${historyPath}`);
  return snapshot;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) { console.log(HELP); return; }
  if (options.watchMinutes > 0) {
    for (;;) {
      try {
        const snapshot = await pollOnce(options);
        if (snapshot.errors.length) process.exitCode = 1;
      } catch (error) { console.error(`poll failed: ${error.message}`); process.exitCode = 1; }
      await new Promise((resolveSleep) => setTimeout(resolveSleep, options.watchMinutes * 60_000));
    }
  }
  const snapshot = await pollOnce(options);
  if (snapshot.errors.length) process.exitCode = 1;
}

main().catch((error) => { console.error(`trendshift-watch: ${error.message}`); process.exitCode = 1; });
