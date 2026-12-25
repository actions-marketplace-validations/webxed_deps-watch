#!/usr/bin/env node
/**
 * Builds the public dashboard (static HTML) from the portfolio data.
 *
 *   node scripts/build-dashboard.mjs
 *
 * Input:  portfolio/projects.json, portfolio/summaries.json, portfolio-links.json
 * Output: dashboard/site/index.html, dashboard/site/data.json
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dashboard', 'site');

// Lightweight header invitation on the board and clean pages: a real TETRIS
// gameplay clip is an animated WebP (42 KB) loaded as an image only — no game
// JS is shipped to these pages and the animation cannot block first paint.
const TETRIS_INVITE = `
  <a class="tetris-invite" href="world.html?play=tetris">
    <span class="ti-copy">
      <span class="ti-kicker">DEPS-WATCH ARCADE</span>
      <strong class="ti-title">WANNA PLAY TETRIS?</strong>
      <span class="ti-sub">Real autoplay preview · blue = fresh, red = stale · progress saves in your browser.</span>
    </span>
    <span class="ti-shot" aria-hidden="true"><img src="header-tetris.webp" width="84" height="168" loading="lazy" decoding="async" fetchpriority="low" alt=""></span>
    <span class="ti-go">PLAY →</span>
  </a>`;
const INVITE_CSS = `
  .tetris-invite { display:flex; align-items:center; gap:18px; margin-top:16px; padding:12px 18px 12px 20px; border:1px solid #3a2b21; border-radius:12px; background:linear-gradient(100deg,#141b24 0%,#1d1720 100%); color:var(--fg); text-decoration:none; }
  .tetris-invite:hover, .tetris-invite:focus-visible { border-color:var(--accent); box-shadow:0 0 0 1px rgba(255,138,76,.25), 0 0 28px rgba(255,138,76,.12); outline:none; }
  .ti-copy { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:3px; }
  .ti-kicker { font:600 11px ui-monospace,SFMono-Regular,Menlo,monospace; letter-spacing:.15em; color:var(--gold); }
  .ti-title { font-size:23px; line-height:1.15; font-weight:800; letter-spacing:.01em; color:#fff0cf; }
  .ti-sub { font-size:13px; color:var(--dim); }
  .ti-shot { flex:0 0 auto; display:block; width:84px; height:168px; border:1px solid var(--line); border-radius:5px; overflow:hidden; background:#040a14; box-shadow:0 0 20px rgba(88,166,255,.14); }
  .ti-shot img { display:block; width:100%; height:100%; }
  .ti-go { flex:0 0 auto; align-self:center; white-space:nowrap; background:var(--accent); color:#171007; border:1px solid #ffae73; border-radius:7px; padding:9px 14px; font-size:12px; font-weight:800; letter-spacing:.07em; }
  .tetris-invite:hover .ti-go { background:#ffb07a; }
  @media (max-width:700px) {
    .tetris-invite { flex-wrap:wrap; gap:10px 14px; padding:12px 14px; }
    .ti-copy { flex:1 1 220px; }
    .ti-shot { width:64px; height:128px; order:2; }
    .ti-go { order:3; padding:8px 12px; }
    .ti-title { font-size:20px; }
  }`;

const YM_COUNTER = `
<!-- Yandex.Metrika counter -->
<script type="text/javascript">
    (function(m,e,t,r,i,k,a){
        m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};
        m[i].l=1*new Date();
        for (var j = 0; j < document.scripts.length; j++) {if (document.scripts[j].src === r) { return; }}
        k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)
    })(window, document,'script','https://mc.yandex.ru/metrika/tag.js?id=115211095', 'ym');

    ym(115211095, 'init', {ssr:true, webvisor:true, clickmap:true, ecommerce:"dataLayer", referrer: document.referrer, url: location.href, accurateTrackBounce:true, trackLinks:true});
</script>
<noscript><div><img src="https://mc.yandex.ru/watch/115211095" style="position:absolute; left:-9999px;" alt="" /></div></noscript>
<!-- /Yandex.Metrika counter -->
`;

const GTM_COUNTER = `
<!-- Google Tag Manager -->
<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-K6BJSZ78"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>
<!-- End Google Tag Manager -->
`;

const read = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const projects = read('portfolio/projects.json').projects;
const { summaries, updatedAt, appVersion } = read('portfolio/summaries.json');
const links = JSON.parse(readFileSync(join(ROOT, 'portfolio-links.json'), 'utf8'));
const metaPath = join(ROOT, 'portfolio', 'repo-meta.json');
const repoMeta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, 'utf8')).repos ?? {} : {};

const rows = projects
  .filter((p) => summaries[p.slug] && !summaries[p.slug].scanError && summaries[p.slug].deps > 0)
  .map((p) => {
    const s = summaries[p.slug];
    // small projects otherwise dominate: the denominator never drops below 30
    const risk = (s.critical * 3 + s.high) / Math.max(s.deps, 30) * 100;
    return {
      slug: p.slug,
      url: `https://github.com/${p.slug}`,
      stars: repoMeta[p.slug]?.stars ?? null,
      downloads: repoMeta[p.slug]?.downloads ?? null,
      archived: repoMeta[p.slug]?.archived ?? false,
      eco: s.eco ?? p.eco ?? '?',
      deps: s.deps,
      outdated: s.outdated ?? 0,
      vulnerable: s.vulnerable ?? 0,
      critical: s.critical ?? 0,
      high: s.high ?? 0,
      errors: s.errors ?? 0,
      risk: Math.round(risk * 10) / 10,
      scannedAt: s.scannedAt ?? '',
      pr: links[p.slug]?.url ?? null,
      prState: links[p.slug]?.status ?? null,
      verifiedAt: links[p.slug]?.verifiedAt ?? null,
      verifiedNote: links[p.slug]?.verifiedNote ?? null,
      finding: links[p.slug]?.finding ?? null,
      beforeFix: links[p.slug]?.beforeFix ?? null,
      thanks: links[p.slug]?.thanks ?? null,
    };
  })
  .sort((a, b) => b.critical * 3 + b.high - (a.critical * 3 + a.high) || b.risk - a.risk);

const totals = rows.reduce(
  (a, r) => ({
    deps: a.deps + r.deps,
    outdated: a.outdated + r.outdated,
    vulnerable: a.vulnerable + r.vulnerable,
    critical: a.critical + r.critical,
    high: a.high + r.high,
  }),
  { deps: 0, outdated: 0, vulnerable: 0, critical: 0, high: 0 },
);

const byEco = {};
for (const r of rows) {
  const e = (byEco[r.eco] ??= { projects: 0, critical: 0, high: 0 });
  e.projects += 1;
  e.critical += r.critical;
  e.high += r.high;
}

// Whitelist rule ("clean"): the scan completed without errors and found no package
// with a known advisory at scan time (snapshot, not a safety verdict).
const clean = rows
  .filter((r) => r.errors === 0 && r.vulnerable === 0 && r.critical === 0 && r.high === 0)
  .sort((a, b) => (b.scannedAt ?? '').localeCompare(a.scannedAt ?? '') || (b.stars ?? -1) - (a.stars ?? -1) || a.slug.localeCompare(b.slug));
const cleanUpToDate = clean.filter((r) => r.outdated === 0).length;

// Repositories where our pull request fixed the finding and a rescan confirmed it.
const fixed = rows
  .filter((r) => r.verifiedAt)
  .sort((a, b) => (b.verifiedAt ?? '').localeCompare(a.verifiedAt ?? '') || a.slug.localeCompare(b.slug));

const generated = new Date().toISOString().slice(0, 16) + 'Z';
const payload = { rows, totals, byEco, updatedAt, appVersion, generated, methodologyVersion: '1' };
const CORRECTION_URL =
  'https://github.com/webxed/deps-watch/issues/new?template=data-correction.yml&labels=data-correction';
const correctionUrl = (slug) =>
  `${CORRECTION_URL}&title=${encodeURIComponent(`Data correction: ${slug}`)}&project=${encodeURIComponent(slug)}`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>deps-watch board — dependency risk in public repositories</title>
<meta name="description" content="Dependency scans of public GitHub repositories: outdated packages, advisories, critical and high findings, normalised per 100 dependencies.">
<link rel="icon" href="favicon.ico" sizes="any">
<link rel="icon" type="image/svg+xml" href="favicon.svg">
<meta name="theme-color" content="#0d1117">
<meta property="og:title" content="deps-watch board — dependency risk in public repositories">
<meta property="og:description" content="${rows.length} public repositories scanned at HEAD: outdated dependencies, advisories, critical and high findings.">
<meta property="og:type" content="website">
<style>
  :root { --bg:#0d1117; --panel:#161b22; --line:#30363d; --fg:#e6edf3; --dim:#8b949e; --accent:#ff8a4c; --blue:#58a6ff; --green:#3fb950; --red:#f85149; --gold:#f0b400; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--fg); font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; }
  a { color:var(--blue); text-decoration:none; }
  a:hover { text-decoration:underline; }
  header { padding:40px 24px 12px; max-width:1200px; margin:0 auto; }
  h1 { font-size:30px; margin:0 0 6px; letter-spacing:-.02em; }
  .brand { display:flex; align-items:center; gap:14px; margin-bottom:6px; }
a.brand { color:inherit; text-decoration:none; }
a.brand:hover h1 span { text-decoration:underline; }
  .brand img { border-radius:10px; background:#161b22; padding:4px; }
  .nav { display:flex; gap:8px; align-items:center; margin-top:10px; font-size:13px; color:var(--dim); }
  .nav { flex-wrap:wrap; }
  .nav a { padding:2px 9px; border:1px solid var(--line); border-radius:999px; background:var(--panel); }
  .nav a:hover { border-color:var(--blue); text-decoration:none; }
  h1 span { color:var(--accent); }
  .sub { color:var(--dim); max-width:760px; }
  .cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:12px; max-width:1200px; margin:20px auto; padding:0 24px; }
  .card { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:14px 16px; }
  .card b { display:block; font-size:24px; font-variant-numeric:tabular-nums; }
  .card small { color:var(--dim); font-size:12px; text-transform:uppercase; letter-spacing:.06em; }
  .card.fixed { border-color:rgba(240,180,0,.55); background:linear-gradient(135deg, rgba(240,180,0,.12), var(--panel) 60%); }
  .card.fixed b { color:var(--gold); }
  .fixed-strip { max-width:1200px; margin:18px auto 0; padding:0 24px; }
  .fixed-box { border:1px solid rgba(240,180,0,.55); background:linear-gradient(135deg, rgba(240,180,0,.14), rgba(240,180,0,.04) 55%, transparent); border-radius:14px; padding:16px 18px; display:flex; flex-wrap:wrap; gap:14px 18px; align-items:center; justify-content:space-between; }
  .fixed-head { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
  .star { color:var(--gold); font-size:22px; line-height:1; }
  .fixed-head h2 { margin:0; font-size:18px; letter-spacing:-.01em; }
  .fixed-head .count { font-variant-numeric:tabular-nums; background:rgba(240,180,0,.18); color:var(--gold); border-radius:999px; padding:2px 10px; font-weight:600; font-size:13px; }
  .fixed-sub { color:var(--dim); font-size:13px; margin:4px 0 0; max-width:660px; }
  .fixed-btn { cursor:pointer; border:1px solid rgba(240,180,0,.7); color:var(--gold); background:rgba(240,180,0,.08); border-radius:10px; padding:11px 18px; font-size:14px; font-weight:600; display:inline-flex; align-items:center; gap:8px; }
  .fixed-btn:hover { background:rgba(240,180,0,.18); }
  .fixed-btn[aria-pressed="true"] { background:var(--gold); color:#1a1300; border-color:var(--gold); }
  .fixed-chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; width:100%; }
  .fixed-chip { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:12px; border:1px solid var(--line); border-radius:999px; padding:3px 10px; color:var(--fg); }
  .fixed-chip:hover { border-color:rgba(240,180,0,.6); text-decoration:none; color:var(--gold); }
  .star-inline { color:var(--gold); }
  .fixed-thanks { margin:8px 0 0; padding:8px 10px; border-left:3px solid var(--gold); background:rgba(240,180,0,.08); border-radius:6px; font-size:13px; max-width:880px; }
  .fixed-thanks a { color:var(--gold); }
  .req-strip { max-width:1200px; margin:14px auto 0; padding:0 24px; }
  .req-box { border:1px solid var(--line); background:var(--panel); border-radius:14px; padding:16px 18px; display:flex; flex-wrap:wrap; gap:12px 18px; align-items:center; justify-content:space-between; }
  .req-copy { min-width:0; max-width:560px; }
  .req-copy h2 { margin:0 0 4px; font-size:17px; }
  .req-sub { color:var(--dim); font-size:13px; margin:0; }
  .req-form { display:flex; gap:8px; flex-wrap:wrap; align-items:center; flex:1 1 380px; justify-content:flex-end; }
  .req-form input[type=text] { background:var(--bg); color:var(--fg); border:1px solid var(--line); border-radius:8px; padding:10px 12px; font-size:14px; min-width:260px; flex:1 1 260px; }
  .req-form input[type=text]:focus { outline:none; border-color:var(--blue); }
  .req-hint { width:100%; color:var(--dim); font-size:12px; margin:0; }
  .req-hint code { color:var(--fg); }
  .controls { display:flex; flex-wrap:wrap; gap:10px; align-items:center; max-width:1200px; margin:8px auto 0; padding:0 24px; }
  input[type=search], select { background:var(--panel); color:var(--fg); border:1px solid var(--line); border-radius:8px; padding:8px 10px; font-size:14px; }
  input[type=search] { flex:1 1 260px; }
  label.chk { color:var(--dim); font-size:13px; display:flex; gap:6px; align-items:center; }
  .wrap { max-width:1200px; margin:16px auto 60px; padding:0 24px; }
  table { width:100%; border-collapse:collapse; font-variant-numeric:tabular-nums; }
  th, td { text-align:right; padding:8px 10px; border-bottom:1px solid var(--line); white-space:nowrap; }
  th:first-child, td:first-child, th:nth-child(2), td:nth-child(2) { text-align:left; }
  th { color:var(--dim); font-weight:500; font-size:12px; text-transform:uppercase; letter-spacing:.05em; cursor:pointer; user-select:none; position:sticky; top:0; background:var(--bg); }
  th:hover { color:var(--fg); }
  tbody tr:hover { background:#1b2130; }
  .slug { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:13px; }
  .num-crit { color:var(--red); font-weight:600; }
  .num-high { color:var(--accent); }
  .num-ok { color:var(--dim); }
  .fix-was { color:var(--red); opacity:.8; text-decoration:line-through; }
  .fix-sep { color:var(--dim); }
  .fix-now { color:var(--blue); font-weight:600; }
  .fix-now.better { color:var(--green); }
  .fix-now.worse { color:var(--red); }
  .risk { font-weight:600; }
  .bar { height:4px; background:var(--line); border-radius:2px; overflow:hidden; margin-top:4px; min-width:70px; }
  .bar i { display:block; height:100%; background:var(--accent); }
  .tag { font-size:11px; color:var(--dim); border:1px solid var(--line); border-radius:999px; padding:1px 7px; }
  .panel { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:18px 20px; margin-top:22px; }
  .panel h2 { margin:0 0 8px; font-size:17px; }
  .panel p, .panel li { color:var(--dim); }
  .grid2 { display:grid; grid-template-columns:repeat(auto-fit,minmax(280px,1fr)); gap:18px; }
  footer { border-top:1px solid var(--line); padding:18px 24px 40px; color:var(--dim); font-size:13px; max-width:1200px; margin:0 auto; }
  #detail { position:fixed; inset:0; background:rgba(1,4,9,.72); display:none; align-items:center; justify-content:center; padding:24px; z-index:10; }
  #detail.open { display:flex; }
  #detail .box { background:var(--panel); border:1px solid var(--line); border-radius:12px; max-width:640px; width:100%; padding:22px; max-height:80vh; overflow:auto; }
  #detail h3 { margin:0 0 4px; font-family:ui-monospace,monospace; font-size:16px; }
  #detail dl { display:grid; grid-template-columns:auto 1fr; gap:6px 18px; margin:14px 0; }
  #detail dt { color:var(--dim); }
  #detail dd { margin:0; font-variant-numeric:tabular-nums; }
  .close { float:right; cursor:pointer; color:var(--dim); font-size:20px; line-height:1; }
${INVITE_CSS}
</style>
${YM_COUNTER}
${GTM_COUNTER}
<script src="i18n.js" defer></script>
</head>
<body>
<header>
  <a class="brand" href="https://github.com/webxed/deps-watch" title="deps-watch on GitHub">
    <img src="logo.svg" alt="" width="44" height="44">
    <h1>deps-watch <span>board</span></h1>
  </a>
  <p class="sub">Dependency scans of public GitHub repositories, taken at each repository's HEAD.
  Ranked by critical + high advisories, with a size-normalised risk column for comparing projects of different scale.
  A snapshot, not a verdict — read the methodology below before quoting a row.</p>
  <nav class="nav">
    <a href="#fixed">★ fixed by our PRs (${fixed.length})</a>
    <a href="#check">check a repository</a>
    <a href="world.html">deps-watch world</a>
    <a href="clean.html">clean repositories (${clean.length})</a>
    <a href="https://github.com/webxed/deps-watch/tree/main/portfolio">portfolio data</a>
    <a href="https://github.com/webxed/deps-watch/blob/main/portfolio/SUBMISSIONS.md">submissions</a>
    <a href="https://github.com/webxed/deps-watch/blob/main/CI-RECIPES.md">CI recipes</a>
    <a href="https://github.com/webxed/deps-watch/blob/main/dashboard/METHODOLOGY.md">methodology v1</a>
    <a href="${CORRECTION_URL}">report an error</a>
  </nav>
${TETRIS_INVITE}
</header>

<section class="cards">
  <div class="card fixed"><b>★ ${fixed.length}</b><small>fixed &amp; verified</small></div>
  <div class="card"><b>${rows.length}</b><small>repositories</small></div>
  <div class="card"><b>${totals.deps.toLocaleString('en-US')}</b><small>dependencies</small></div>
  <div class="card"><b>${totals.vulnerable.toLocaleString('en-US')}</b><small>packages with advisories</small></div>
  <div class="card"><b>${totals.critical.toLocaleString('en-US')}</b><small>critical advisories</small></div>
  <div class="card"><b>${totals.high.toLocaleString('en-US')}</b><small>high advisories</small></div>
  <div class="card"><b>${Math.round(totals.outdated / totals.deps * 100)}%</b><small>outdated</small></div>
</section>

<section class="fixed-strip" id="fixed">
  <div class="fixed-box">
    <div>
      <div class="fixed-head"><span class="star" aria-hidden="true">★</span><h2>Fixed by our pull requests</h2><span class="count">${fixed.length}</span></div>
      <p class="fixed-sub">Repositories where a pull request from <a href="https://github.com/webxed/deps-watch">deps-watch</a> closed the advisory and a rescan confirmed it. Click a chip to open the merged PR, or use the button to show only these rows in the table.</p>
      <div class="fixed-chips">${fixed.map((r) => `<a class="fixed-chip" href="${esc(r.pr)}" target="_blank" rel="noopener">${esc(r.slug)} ↗</a>`).join('')}</div>
      ${fixed.filter((r) => r.thanks).map((r) => `<p class="fixed-thanks">🎉 ${esc(r.thanks.by)} thanked us in ${r.thanks.kind === 'release' ? 'the ' : ''}<a href="${esc(r.thanks.url)}" target="_blank" rel="noopener">${esc(r.thanks.label || r.thanks.release)}</a>${r.thanks.kind === 'release' ? ' release' : ''}: “${esc(r.thanks.quote)}”</p>`).join('\n      ')}

    </div>
    <button class="fixed-btn" id="onlyFixed" type="button" aria-pressed="false">★ Show only these ${fixed.length}</button>
  </div>
</section>

<section class="req-strip" id="check">
  <div class="req-box">
    <div class="req-copy">
      <h2>Check your repository</h2>
      <p class="req-sub">Paste a public GitHub URL (or <code>owner/repo</code>). It opens a scan request issue; the <b>scan request</b> workflow downloads HEAD, runs deps-watch and posts the report in that issue.</p>
    </div>
    <form class="req-form" id="scanForm" action="https://github.com/webxed/deps-watch/issues/new" method="get" target="_blank">
      <input type="hidden" name="template" value="scan-request.yml">
      <input type="hidden" name="title" id="scanTitle" value="Scan request:">
      <input type="text" name="repository" id="scanRepo" placeholder="https://github.com/owner/repo" aria-label="Repository URL or owner/repo" required autocomplete="off" spellcheck="false">
      <button class="fixed-btn" type="submit">Check it →</button>
    </form>
    <p class="req-hint">Only public repositories; nothing is executed — only manifests and lockfiles are read. Already have a thread here? Comment <code>/scan owner/repo</code> in any <a href="https://github.com/webxed/deps-watch/issues">deps-watch issue</a>. Prefer locally? <code>deps-watch /path/to/repo --security --audit --transitive</code></p>
  </div>
</section>

<div class="controls">
  <input type="search" id="q" placeholder="Filter by owner/repo or ecosystem…" autocomplete="off">
  <select id="eco"><option value="">all ecosystems</option></select>
  <select id="sort">
    <option value="verified" selected>sort: ★ verified first</option>
    <option value="abs">sort: critical + high</option>
    <option value="risk">sort: risk per 100 deps (deps ≥ 30)</option>
    <option value="crit">sort: critical</option>
    <option value="high">sort: high</option>
    <option value="out">sort: outdated share</option>
    <option value="deps">sort: dependencies</option>
    <option value="stars">sort: stars</option>
    <option value="downloads">sort: release downloads</option>
    <option value="name">sort: name</option>
  </select>
  <label class="chk"><input type="checkbox" id="only"> only with advisories</label>
</div>

<div class="wrap">
  <table>
    <thead>
      <tr>
        <th data-k="idx">#</th><th data-k="name">repository</th><th data-k="eco">eco</th>
        <th data-k="deps">deps</th><th data-k="stars">stars</th><th data-k="downloads">downloads</th><th data-k="out">outdated</th><th data-k="vuln">vulnerable</th>
        <th data-k="crit">crit</th><th data-k="high">high</th><th data-k="risk">risk/100</th>
        <th data-k="scan">scanned</th><th data-k="verified">PR</th>
      </tr>
    </thead>
    <tbody id="rows"></tbody>
  </table>
</div>

<div class="panel wrap" style="max-width:1200px">
  <div class="grid2">
    <div>
      <h2>How to read this</h2>
      <p><b>risk/100</b> = (critical × 3 + high) ÷ max(dependencies, 30) × 100. The floor keeps a six-dependency project from topping the board;
      it is not a vulnerability score and it does not say a project is unsafe to use.</p>
      <p><b>vulnerable</b> counts packages with at least one known advisory, including transitive and dev
      dependencies. A test runner with an advisory is not a hole in the product.</p>
      <p><b>stars</b> and <b>downloads</b> come from the GitHub API at build time; downloads count
      release assets only, so a library published to npm or PyPI can honestly show 0 here.</p>
      <p><b>scanned</b> is the date of the snapshot. Projects fix things daily; a row can be stale the next day.</p>
      <p><b>was / now</b> on ★ verified rows: the red, struck number is the last snapshot before the PR; the number after the / is the latest scan. Green means lower, red means higher. Between the two dates upstream code, advisories and counts can also change, so this is not a causal measurement.</p>
    </div>
    <div>
      <h2>What this is not</h2>
      <ul>
        <li>Not a ranking of project quality: monorepos, examples and vendored trees inflate the counts.</li>
        <li>Not complete: advisories are matched against OSV/GHSA/RustSec at scan time.</li>
        <li>Not a CVE feed: only findings present in the scanned tree appear here.</li>
      </ul>
      <p>Data: <a href="https://github.com/webxed/deps-watch/tree/main/portfolio">portfolio</a> ·
      methodology and raw numbers in <a href="https://github.com/webxed/deps-watch/blob/main/portfolio/STATS.md">STATS.md</a>.</p>
    </div>
    <div>
      <h2>Corrections and right of reply</h2>
      <p>Every project owner can challenge a row: <a href="${CORRECTION_URL}">open a data-correction issue</a>.
      We acknowledge within two working days, fix or re-scan when the row is wrong, and add a context
      note when the number is right but the framing is not. Every correction lands in the public
      <a href="https://github.com/webxed/deps-watch/blob/main/dashboard/METHODOLOGY.md#changelog">methodology changelog</a>.</p>
      <p>We do not remove a project because its numbers are unpleasant, and we do not rank projects by
      “code quality” — the board ranks findings, not people.</p>
    </div>
  </div>
</div>

<div id="detail"><div class="box"><span class="close" id="close">×</span><h3 id="d-name"></h3><div id="d-body"></div></div></div>

<footer>
  Generated ${generated} · deps-watch ${esc(appVersion ?? '?')} · snapshot ${esc(updatedAt ?? '?')} ·
  <a href="https://github.com/webxed/deps-watch">source</a> ·
  <a href="https://github.com/webxed/deps-watch/blob/main/dashboard/METHODOLOGY.md">methodology v1</a> ·
  an empty scan means "no known advisory at scan time", not "safe".
  · © 2026 markovskiy.pavel · <a href="https://github.com/webxed/deps-watch/blob/main/LICENSE">MIT</a>
</footer>

<script id="data" type="application/json">${JSON.stringify(payload).replace(/</g, '\\u003c')}</script>
<script>
const data = JSON.parse(document.getElementById('data').textContent);
const rows = data.rows;
const tbody = document.getElementById('rows');
const ecoSel = document.getElementById('eco');
const q = document.getElementById('q');
const sortSel = document.getElementById('sort');
const only = document.getElementById('only');
const onlyFixedBtn = document.getElementById('onlyFixed');
const detail = document.getElementById('detail');
let onlyFixed = false;

for (const eco of [...new Set(rows.map(r => r.eco))].sort()) {
  const o = document.createElement('option');
  o.value = eco; o.textContent = eco + ' (' + rows.filter(r => r.eco === eco).length + ')';
  ecoSel.appendChild(o);
}

let state = { k: 'verified', dir: -1 };
const fmt = (n) => Number(n).toLocaleString('en-US');
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fixDelta = (r, key) => {
  const was = r.beforeFix && r.beforeFix[key];
  const now = r[key];
  if (!r.verifiedAt || was == null || was === now) return null;
  const cls = now < was ? 'better' : now > was ? 'worse' : '';
  const wasWhen = r.beforeFix.scannedAt ? ' (' + escHtml(r.beforeFix.scannedAt.slice(0, 10)) + ')' : '';
  const nowWhen = r.scannedAt ? ' (' + escHtml(r.scannedAt.slice(0, 10)) + ')' : '';
  return '<span class="fix-was" title="before the PR' + wasWhen + '">' + was + '</span><span class="fix-sep"> / </span><span class="fix-now ' + cls + '" title="latest scan' + nowWhen + '">' + now + '</span>';
};
const keyOf = (r) => ({
  risk: r.risk, abs: r.critical * 3 + r.high, crit: r.critical, high: r.high,
  out: r.deps ? r.outdated / r.deps : 0, deps: r.deps, name: r.slug, eco: r.eco, idx: 0, vuln: r.vulnerable,
  stars: r.stars ?? -1, downloads: r.downloads ?? -1,
  verified: r.verifiedAt ?? '',
}[state.k]);

function render() {
  const text = q.value.trim().toLowerCase();
  const eco = ecoSel.value;
  let list = rows.filter(r =>
    (!eco || r.eco === eco) &&
    (!only.checked || r.vulnerable > 0) &&
    (!onlyFixed || r.verifiedAt) &&
    (!text || r.slug.toLowerCase().includes(text) || r.eco.includes(text))
  );
  list.sort((a, b) => {
    const ka = keyOf(a), kb = keyOf(b);
    if (typeof ka === 'string') return state.dir * ka.localeCompare(kb);
    return state.dir * (ka - kb);
  });
  tbody.innerHTML = list.map((r, i) => {
    const outShare = r.deps ? Math.round(r.outdated / r.deps * 100) : 0;
    const outFix = fixDelta(r, 'outdated');
    const vulnFix = fixDelta(r, 'vulnerable');
    const crit = fixDelta(r, 'critical') || (r.critical ? '<span class="num-crit">' + r.critical + '</span>' : '<span class="num-ok">0</span>');
    const high = fixDelta(r, 'high') || (r.high ? '<span class="num-high">' + r.high + '</span>' : '<span class="num-ok">0</span>');
    return '<tr data-slug="' + escHtml(r.slug) + '">' +
      '<td>' + (i + 1) + '</td>' +
      '<td>' + (r.verifiedAt ? '<span class="star-inline" title="fix merged and verified">★</span> ' : '') + (r.thanks ? '<span title="Author thanked us">🎉</span> ' : '') + '<a class="slug" href="' + escHtml(r.url) + '" target="_blank" rel="noopener">' + escHtml(r.slug) + '</a>' + (r.archived ? ' <span class="tag">archived</span>' : '') + '</td>' +
      '<td><span class="tag">' + escHtml(r.eco) + '</span></td>' +
      '<td>' + r.deps + '</td>' +
      '<td>' + (r.stars === null ? '—' : fmt(r.stars)) + '</td>' +
      '<td>' + (r.downloads === null ? '—' : fmt(r.downloads)) + '</td>' +
      '<td>' + (outFix || outShare + '%') + '<div class="bar"><i style="width:' + Math.min(outShare, 100) + '%"></i></div></td>' +
      '<td>' + (vulnFix || r.vulnerable) + '</td>' +
      '<td>' + crit + '</td>' +
      '<td>' + high + '</td>' +
      '<td class="risk"><span class="num-' + (r.risk >= 30 ? 'crit' : r.risk >= 10 ? 'high' : 'ok') + '">' + r.risk.toFixed(1) + '</span></td>' +
      '<td>' + (r.scannedAt ? escHtml(r.scannedAt.slice(0, 10)) : '—') + '</td>' +
      '<td>' + (r.pr ? '<a href="' + escHtml(r.pr) + '" target="_blank" rel="noopener">' + (r.verifiedAt ? '✓ verified' : 'PR') + ' ↗</a>' : '—') + '</td>' +
      '</tr>';
  }).join('');
}

tbody.addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-slug]');
  if (!tr) return;
  const r = rows.find(x => x.slug === tr.dataset.slug);
  document.getElementById('d-name').textContent = r.slug;
  document.getElementById('d-body').innerHTML =
    '<dl>' +
    '<dt>ecosystem</dt><dd>' + escHtml(r.eco) + '</dd>' +
    '<dt>stars</dt><dd>' + (r.stars === null ? '—' : fmt(r.stars)) + '</dd>' +
    '<dt>release downloads</dt><dd>' + (r.downloads === null ? '—' : fmt(r.downloads)) + '</dd>' +
    '<dt>dependencies</dt><dd>' + r.deps + '</dd>' +
    '<dt>outdated</dt><dd>' + r.outdated + '</dd>' +
    '<dt>packages with advisories</dt><dd>' + r.vulnerable + '</dd>' +
    '<dt>critical / high</dt><dd>' + r.critical + ' / ' + r.high + '</dd>' +
    '<dt>risk per 100 deps</dt><dd>' + r.risk.toFixed(1) + '</dd>' +
    '<dt>scanned</dt><dd>' + (r.scannedAt ? escHtml(r.scannedAt) : '—') + '</dd>' +
    '</dl>' +
    (r.finding ? '<p><b>Pull request sent:</b> ' + escHtml(r.finding) + '</p>' : '') +
    (r.verifiedAt ? '<p><b>Fix confirmed by scan</b> (' + escHtml(r.verifiedAt.slice(0, 10)) + '): ' + escHtml(r.verifiedNote ?? 'the advisory is gone at HEAD') + '</p>' : '') +
    (r.beforeFix ? '<p><b>Snapshot before PR → latest scan</b> (' + escHtml((r.beforeFix.scannedAt ?? '?').slice(0, 10)) + ' → ' + escHtml((r.scannedAt ?? '?').slice(0, 10)) + '): deps ' + r.beforeFix.deps + ' → ' + r.deps + '; outdated ' + r.beforeFix.outdated + ' → ' + r.outdated + '; vulnerable ' + r.beforeFix.vulnerable + ' → ' + r.vulnerable + '; critical ' + r.beforeFix.critical + ' → ' + r.critical + '; high ' + r.beforeFix.high + ' → ' + r.high + '</p>' : '') +
    (r.thanks ? '<p><b>Thanked by ' + escHtml(r.thanks.by) + ':</b> <a href="' + escHtml(r.thanks.url) + '" target="_blank" rel="noopener">' + escHtml(r.thanks.label || r.thanks.release) + ' ↗</a> — “' + escHtml(r.thanks.quote) + '”</p>' : '') +
    '<p><a href="' + escHtml('https://github.com/' + r.slug) + '" target="_blank" rel="noopener">open repository ↗</a> · ' +
    '<a href="https://github.com/webxed/deps-watch/tree/main/portfolio" target="_blank" rel="noopener">portfolio data ↗</a> · ' +
    '<a href="' + escHtml('https://github.com/webxed/deps-watch/issues/new?template=data-correction.yml&labels=data-correction&title=' +
      encodeURIComponent('Data correction: ' + r.slug) + '&project=' + encodeURIComponent(r.slug)) +
      '" target="_blank" rel="noopener">report an error ↗</a></p>';
  detail.classList.add('open');
});
document.getElementById('close').addEventListener('click', () => detail.classList.remove('open'));
detail.addEventListener('click', (e) => { if (e.target === detail) detail.classList.remove('open'); });

document.querySelectorAll('th[data-k]').forEach(th => {
  th.addEventListener('click', () => {
    const k = th.dataset.k;
    if (k === 'idx' || k === 'scan') return;
    if (state.k === k) state.dir *= -1; else state = { k, dir: k === 'name' || k === 'eco' ? 1 : -1 };
    if (k === 'name') state.dir = 1;
    render();
  });
});

q.addEventListener('input', render);
ecoSel.addEventListener('change', render);
only.addEventListener('change', render);
const scanForm = document.getElementById('scanForm');
const scanRepo = document.getElementById('scanRepo');
const scanTitle = document.getElementById('scanTitle');
if (scanForm) scanForm.addEventListener('submit', () => {
  let raw = (scanRepo.value || '').trim();
  const marker = 'github.com/';
  const idx = raw.indexOf(marker);
  if (idx >= 0) raw = raw.slice(idx + marker.length);
  raw = raw.split('?')[0].split('#')[0];
  while (raw.endsWith('/')) raw = raw.slice(0, -1);
  if (raw.endsWith('.git')) raw = raw.slice(0, -4);
  const parts = raw.split('/');
  if (parts.length >= 2 && /^[A-Za-z0-9_.-]+$/.test(parts[0]) && /^[A-Za-z0-9_.-]+$/.test(parts[1])) {
    scanTitle.value = 'Scan request: ' + parts[0] + '/' + parts[1];
  }
});
onlyFixedBtn.addEventListener('click', () => {
  onlyFixed = !onlyFixed;
  onlyFixedBtn.setAttribute('aria-pressed', String(onlyFixed));
  onlyFixedBtn.textContent = onlyFixed
    ? '★ Fixed only — click to show all ' + rows.length
    : '★ Show only these ' + rows.filter(r => r.verifiedAt).length;
  render();
  if (onlyFixed) document.querySelector('.wrap table').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
sortSel.addEventListener('change', () => { state = { k: sortSel.value, dir: sortSel.value === 'name' ? 1 : -1 }; render(); });
render();
</script>
</body>
</html>
`;

mkdirSync(OUT, { recursive: true });
// the mark is the dark-background variant: light nodes + orange arrow
for (const [from, to] of [
  [join(ROOT, 'assets', 'logo-mark-dark.svg'), 'logo.svg'],
  [join(ROOT, 'assets', 'logo-mark-dark.svg'), 'favicon.svg'],
]) {
  if (existsSync(from)) writeFileSync(join(OUT, to), readFileSync(from, 'utf8'), 'utf8');
}
if (existsSync(join(ROOT, 'assets', 'favicon.ico'))) {
  writeFileSync(join(OUT, 'favicon.ico'), readFileSync(join(ROOT, 'assets', 'favicon.ico')));
}
if (existsSync(join(ROOT, 'assets', 'header-tetris.webp'))) {
  writeFileSync(join(OUT, 'header-tetris.webp'), readFileSync(join(ROOT, 'assets', 'header-tetris.webp')));
}
writeFileSync(join(OUT, 'index.html'), html, 'utf8');
writeFileSync(join(OUT, 'data.json'), JSON.stringify(payload, null, 2), 'utf8');

// --- clean.html: whitelist catalog — error-free scans with no known advisories ---
const cleanRowsHtml = clean
  .map(
    (r) =>
      '<tr data-slug="' + esc(r.slug) + '" data-name="' + esc(r.slug.toLowerCase()) + '" data-eco="' + esc(r.eco) + '" data-deps="' + r.deps + '" data-outdated="' + r.outdated + '" data-stars="' + (r.stars === null ? -1 : r.stars) + '" data-scan="' + esc(r.scannedAt) + '">' +
      '<td><a class="slug" href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.slug) + '</a>' + (r.archived ? ' <span class="tag">archived</span>' : '') + '</td>' +
      '<td><span class="tag">' + esc(r.eco) + '</span></td>' +
      '<td>' + r.deps + '</td>' +
      '<td>' + r.outdated + (r.outdated === 0 ? ' <span class="tag">up to date</span>' : '') + '</td>' +
      '<td>' + (r.stars === null ? '—' : r.stars.toLocaleString('en-US')) + '</td>' +
      '<td>' + (r.scannedAt ? esc(r.scannedAt.slice(0, 10)) : '—') + '</td>' +
      '</tr>',
  )
  .join('\n');

const cleanJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name: 'Clean repositories — no known dependency advisories',
  description: `Public GitHub repositories where the deps-watch scan found no package with a known advisory at HEAD (${clean.length} of ${rows.length} scanned).`,
  numberOfItems: clean.length,
  itemListElement: clean.map((r, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: r.slug,
    url: r.url,
  })),
};

const cleanHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Clean repositories — no known advisories · deps-watch board</title>
<meta name="description" content="${clean.length} public GitHub repositories where deps-watch found no package with a known advisory at HEAD (${cleanUpToDate} also fully up to date). Outdated dependencies are shown; this is a snapshot, not a safety verdict.">
<link rel="icon" href="favicon.ico" sizes="any">
<link rel="icon" type="image/svg+xml" href="favicon.svg">
<meta name="theme-color" content="#0d1117">
<meta property="og:title" content="Clean repositories — no known advisories · deps-watch board">
<meta property="og:description" content="${clean.length} of ${rows.length} scanned public repositories have no package with a known advisory at HEAD.">
<meta property="og:type" content="website">
<script type="application/ld+json">${JSON.stringify(cleanJsonLd).replace(/</g, '\\u003c')}</script>
<style>
  :root { --bg:#0d1117; --panel:#161b22; --line:#30363d; --fg:#e6edf3; --dim:#8b949e; --accent:#ff8a4c; --blue:#58a6ff; --green:#3fb950; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--fg); font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; }
  a { color:var(--blue); text-decoration:none; }
  a:hover { text-decoration:underline; }
  header { padding:40px 24px 12px; max-width:1200px; margin:0 auto; }
  h1 { font-size:30px; margin:0 0 6px; letter-spacing:-.02em; }
  .brand { display:flex; align-items:center; gap:14px; margin-bottom:6px; }
a.brand { color:inherit; text-decoration:none; }
a.brand:hover h1 span { text-decoration:underline; }
  .brand img { border-radius:10px; background:#161b22; padding:4px; }
  h1 span { color:var(--green); }
  .sub { color:var(--dim); max-width:820px; }
  .nav { display:flex; gap:8px; align-items:center; margin-top:10px; font-size:13px; color:var(--dim); flex-wrap:wrap; }
  .card { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:14px 16px; display:inline-block; margin:16px 0 0; }
  .card b { font-size:24px; font-variant-numeric:tabular-nums; margin-right:6px; }
  .card small { color:var(--dim); text-transform:uppercase; letter-spacing:.06em; font-size:12px; }
  .wrap { max-width:1200px; margin:16px auto 60px; padding:0 24px; }
  table { width:100%; border-collapse:collapse; font-variant-numeric:tabular-nums; }
  th, td { text-align:right; padding:8px 10px; border-bottom:1px solid var(--line); white-space:nowrap; }
  th:first-child, td:first-child, th:nth-child(2), td:nth-child(2) { text-align:left; }
  th { color:var(--dim); font-weight:500; font-size:12px; text-transform:uppercase; letter-spacing:.05em; position:sticky; top:0; background:var(--bg); }
  th[data-k] { cursor:pointer; user-select:none; }
  th[data-k]:hover { color:var(--fg); }
  th.sorted-asc::after { content:" ↑"; color:var(--fg); }
  th.sorted-desc::after { content:" ↓"; color:var(--fg); }
  tbody tr:hover { background:#1b2130; }
  .slug { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:13px; }
  .tag { font-size:11px; color:var(--dim); border:1px solid var(--line); border-radius:999px; padding:1px 7px; }
  .panel { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:18px 20px; margin-top:22px; }
  .panel h2 { margin:0 0 8px; font-size:17px; }
  .panel p { color:var(--dim); }
  footer { border-top:1px solid var(--line); padding:18px 24px 40px; color:var(--dim); font-size:13px; max-width:1200px; margin:0 auto; }
${INVITE_CSS}
</style>
${YM_COUNTER}
${GTM_COUNTER}
<script src="i18n.js" defer></script>
</head>
<body>
<header>
  <a class="brand" href="https://github.com/webxed/deps-watch" title="deps-watch on GitHub">
    <img src="logo.svg" alt="" width="44" height="44">
    <h1>clean <span>repositories</span></h1>
  </a>
  <p class="sub">Public GitHub repositories in the deps-watch portfolio where the scan found <b>no package with a known advisory</b> at HEAD.
  Outdated dependencies are shown and are not counted as problems. <b>Clean is a snapshot statement, not a safety verdict</b>:
  it says no known advisory matched the scanned tree on the scan date, dev and transitive dependencies included.</p>
  <nav class="nav">
    <a href="index.html">← the board (risk ranking)</a>
    <span>·</span>
    <a href="https://github.com/webxed/deps-watch/blob/main/portfolio/CLEAN.md">catalog on GitHub</a>
    <span>·</span>
    <a href="https://github.com/webxed/deps-watch/blob/main/portfolio/clean.json">clean.json</a>
    <span>·</span>
    <a href="https://github.com/webxed/deps-watch/blob/main/dashboard/METHODOLOGY.md">methodology v1</a>
    <span>·</span>
    <a href="world.html">deps-watch world</a>
  </nav>
${TETRIS_INVITE}
  <div class="card"><b>${clean.length}</b><small>clean of ${rows.length} scanned</small></div>
  <div class="card" style="margin-left:10px"><b>${cleanUpToDate}</b><small>also fully up to date</small></div>
</header>

  <div class="wrap">
  <table>
    <thead>
      <tr>
        <th data-k="name">repository</th>
        <th data-k="eco">eco</th>
        <th data-k="deps">deps</th>
        <th data-k="outdated">outdated</th>
        <th data-k="stars">stars</th>
        <th data-k="scan" class="sorted-desc">scanned</th>
      </tr>
    </thead>
    <tbody>
${cleanRowsHtml}
    </tbody>
  </table>
</div>

<div class="panel wrap" style="max-width:1200px">
  <h2>How to read this catalog</h2>
  <p><b>Whitelist rule:</b> a repository enters this catalog when the scan completes <b>without errors</b>
  (no scan failure, <code>errors == 0</code>, dependencies &gt; 0) and its scan at HEAD matched no known advisory (OSV/GHSA/RustSec)
  for any dependency package, transitive and dev included.
  It does not mean the project is safe or well maintained; an advisory published after the scan date will not show up here until the next scan.</p>
  <p><b>Outdated</b> counts dependencies behind the latest release. The <span class="tag">up to date</span> tag marks repositories with none.
  A row can be wrong or stale: <a href="https://github.com/webxed/deps-watch/issues/new?template=data-correction.yml&labels=data-correction">report an error</a>.</p>
  <p>Data: <a href="https://github.com/webxed/deps-watch/tree/main/portfolio">portfolio data</a> · <a href="https://github.com/webxed/deps-watch/blob/main/portfolio/CLEAN.md">CLEAN.md</a> ·
  <a href="https://github.com/webxed/deps-watch/blob/main/portfolio/clean.json">clean.json</a>.</p>
</div>

<footer>
  Generated ${generated} · deps-watch ${esc(appVersion ?? '?')} · snapshot ${esc(updatedAt ?? '?')} ·
  <a href="https://github.com/webxed/deps-watch">source</a> ·
  <a href="index.html">the board</a> ·
  an empty scan means "no known advisory at scan time", not "safe".
  · © 2026 markovskiy.pavel · <a href="https://github.com/webxed/deps-watch/blob/main/LICENSE">MIT</a>
</footer>
<script>
const tbody = document.querySelector('tbody');
const ths = [...document.querySelectorAll('th[data-k]')];
let sort = { k: 'scan', dir: -1 };
function sortVal(tr, k) {
  const v = tr.dataset[k];
  if (k === 'name' || k === 'eco' || k === 'scan') return v;
  return Number(v);
}
function renderClean() {
  const list = [...tbody.querySelectorAll('tr')];
  list.sort((a, b) => {
    const ka = sortVal(a, sort.k), kb = sortVal(b, sort.k);
    const c = typeof ka === 'string' ? ka.localeCompare(kb) : ka - kb;
    return sort.dir * c;
  });
  for (const tr of list) tbody.appendChild(tr);
  for (const th of ths) {
    th.classList.toggle('sorted-asc', th.dataset.k === sort.k && sort.dir === 1);
    th.classList.toggle('sorted-desc', th.dataset.k === sort.k && sort.dir === -1);
  }
}
for (const th of ths) th.addEventListener('click', () => {
  if (sort.k === th.dataset.k) sort.dir *= -1;
  else sort = { k: th.dataset.k, dir: (th.dataset.k === 'name' || th.dataset.k === 'eco') ? 1 : -1 };
  renderClean();
});
renderClean();
</script>
</body>
</html>
`;
writeFileSync(join(OUT, 'clean.html'), cleanHtml, 'utf8');

// Three-language layer (EN source + RU/ZH packs) shared by all static pages.
const i18nData = readFileSync(join(ROOT, 'scripts', 'i18n-data.json'), 'utf8');
const i18nRunner = readFileSync(join(ROOT, 'scripts', 'i18n-runner.js'), 'utf8');
writeFileSync(join(OUT, 'i18n.js'), 'window.__DW_I18N = ' + i18nData + ';\n' + i18nRunner, 'utf8');

// Catch broken inline scripts at build time (e.g. a regex broken by template escaping).
for (const [name, page] of [['index.html', html], ['clean.html', cleanHtml]]) {
  for (const [, script] of page.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    try {
      new Function(script);
    } catch (error) {
      console.error(`dashboard: inline script in ${name} has a syntax error: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
console.log(`dashboard: ${rows.length} repositories, ${totals.deps} deps → ${OUT}`);
