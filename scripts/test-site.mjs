#!/usr/bin/env node
/**
 * End-to-end interaction tests for the static deps-watch site.
 *
 *   node scripts/build-dashboard.mjs && node scripts/build-world.mjs
 *   node scripts/test-site.mjs
 *   SITE_TEST_FILTER="build progress" node scripts/test-site.mjs   # optional subset
 *
 * Chrome/Chromium is driven over CDP (no npm dependencies). Set CHROME_PATH
 * if it is not in a usual location. The suite covers board/clean controls,
 * language switching, world navigation/pan/zoom, TETRIS gameplay + autosave,
 * mobile touch controls and the lightweight header invitation.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'dashboard', 'site');
const DATA = JSON.parse(readFileSync(path.join(SITE, 'data.json'), 'utf8'));
const ROWS = DATA.rows;
const CLEAN = ROWS.filter((r) => r.errors === 0 && r.vulnerable === 0 && r.critical === 0 && r.high === 0);
const FIXED = ROWS.filter((r) => r.verifiedAt);
const ECOS = [...new Set(ROWS.map((r) => r.eco))];

function findChrome() {
  const candidates = [process.env.CHROME_PATH, process.env.CHROME_BIN];
  const pf = process.env.PROGRAMFILES || 'C:\\Program Files';
  const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  candidates.push(
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  );
  for (const c of candidates) if (c && existsSync(c)) return c;
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim().split(/\r?\n/)[0];
  }
  throw new Error('Chrome/Chromium not found. Set CHROME_PATH to its executable.');
}

async function freePort() {
  return await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

const stats = { passed: 0, failed: 0, failures: [], exceptions: [] };
let sectionName = '';

function section(name) {
  sectionName = name;
  console.log(`\n${name}`);
}

const SITE_TEST_FILTERS = (process.env.SITE_TEST_FILTER || '').toLowerCase().split('|').map(s => s.trim()).filter(Boolean);
async function test(name, fn) {
  if (SITE_TEST_FILTERS.length && !SITE_TEST_FILTERS.some(f => name.toLowerCase().includes(f))) return;
  const before = stats.exceptions.length;
  try {
    await fn();
    assert.equal(stats.exceptions.length, before, `page threw JS exception(s): ${stats.exceptions.slice(before).join(' | ')}`);
    stats.passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    stats.failed++;
    const thrown = stats.exceptions.slice(before);
    const first = String(e && e.message ? e.message : e).split('\n')[0] + (thrown.length ? ' | page JS exception(s): ' + thrown.join(' | ') : '');
    stats.failures.push(`${sectionName} / ${name}: ${first}`);
    console.log(`  ✗ ${name}\n      ${first}`);
  }
}

let cdp;
let chrome;
let profileDir;
let loadSeq = 0;
const pending = new Map();

async function send(method, params = {}) {
  const id = ++loadSeq + 100000; // ids only need to be unique within the session
  return await new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    cdp.send(JSON.stringify({ id, method, params }));
  });
}

async function ev(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) {
    const d = r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text;
    throw new Error(String(d).split('\n')[0]);
  }
  return r.result && r.result.value;
}

async function waitFor(label, fn, timeout = 8000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) { last = e; }
    await sleep(40);
  }
  throw new Error(`timeout after ${timeout}ms waiting for ${label}${last ? ` (${String(last.message).split('\n')[0]})` : ''}`);
}

async function launchChrome() {
  const exe = findChrome();
  profileDir = mkdtempSync(path.join(os.tmpdir(), 'deps-watch-site-test-'));
  const port = await freePort();
  const args = [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--disable-features=Translate,MediaRouter,OptimizationHints',
    '--window-size=1600,1100', `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${port}`, 'about:blank',
  ];
  if (process.platform === 'linux') args.push('--no-sandbox', '--disable-dev-shm-usage');
  chrome = spawn(exe, args, { stdio: 'ignore' });
  let target;
  await waitFor('Chrome DevTools endpoint', async () => {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === 'page');
      return !!target;
    } catch { return false; }
  }, 15000);
  cdp = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    cdp.onopen = resolve;
    cdp.onerror = () => reject(new Error('CDP WebSocket failed to open'));
  });
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      stats.exceptions.push(d.exception && d.exception.description ? String(d.exception.description).split('\n')[0] : d.text);
    }
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result || {});
    }
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['*googletagmanager.com*', '*yandex*', '*google-analytics*', '*googlesyndication*'] });
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
}

async function openPage(file, params = {}) {
  const u = pathToFileURL(path.join(SITE, file));
  const token = `st${++loadSeq}`;
  u.searchParams.set('siteTest', token);
  u.searchParams.set('lang', 'en');
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  await send('Page.navigate', { url: u.href });
  await sleep(50);
  await waitFor(`load ${file}`, async () => {
    try {
      return await ev(`location.search.includes(${JSON.stringify('siteTest=' + token)}) && document.readyState === 'complete'`);
    } catch { return false; }
  }, 20000);
  await sleep(250); // deferred i18n + mutation-observer translations
  return token;
}

async function reload() {
  const t0 = await ev('performance.timeOrigin');
  await send('Page.reload', { ignoreCache: true });
  await sleep(50);
  await waitFor('page reload', async () => {
    try { return await ev('performance.timeOrigin') !== t0 && await ev('document.readyState === "complete"'); } catch { return false; }
  }, 15000);
  await sleep(250);
}

async function count(sel) { return await ev(`document.querySelectorAll(${JSON.stringify(sel)}).length`); }
async function text(sel) { return await ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`); }
async function click(sel) { return await ev(`document.querySelector(${JSON.stringify(sel)}).click()`); }
async function setValue(sel, value, event = 'input') {
  return await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true })); return el.value; })()`);
}

async function run() {
  console.log('Site E2E: Chrome =', findChrome());
  console.log(`Site: ${SITE}`);
  await launchChrome();

  /* ------------------------------------------------------------------ */
  section('BOARD — table, filters, sort, detail, scan form');
  await openPage('index.html');

  await test('initial page renders every board row and ecosystem option', async () => {
    assert.equal(await count('#rows tr'), ROWS.length);
    assert.equal(await count('#eco option'), ECOS.length + 1);
    assert.equal(await ev('document.querySelectorAll("#eco option")[0].value'), '');
    assert.match(await ev('document.getElementById("q").placeholder'), /Filter by owner\/repo or ecosystem/);
    assert.equal(await count('.tetris-invite'), 1);
    assert.equal(await ev('document.querySelector(".tetris-invite img").naturalWidth'), 150);
    assert.match(await ev('document.querySelector(".tetris-invite").getAttribute("href")'), /^world\.html\?play=tetris$/);
    assert.equal(await ev('!!document.querySelector(\'link[rel="icon"][href="favicon.ico"]\')'), true);
    assert.match(await ev('document.querySelector("footer").textContent'), /© 2026 markovskiy\.pavel/);
  });

  await test('dashboard escapes HTML in dynamic table and detail fields', async () => {
    const raw = 'a<b>&"\'';
    assert.equal(await ev(`escHtml(${JSON.stringify(raw)})`), 'a&lt;b&gt;&amp;&quot;&#39;');
    assert.equal(await ev('typeof escHtml'), 'function');
  });

  await test('search input filters rows by slug and clears back', async () => {
    const expected = ROWS.filter((r) => r.slug.toLowerCase().includes('react') || r.eco.includes('react')).length;
    await setValue('#q', 'react');
    assert.equal(await count('#rows tr'), expected);
    assert.ok(expected > 0 && expected < ROWS.length);
    await setValue('#q', '');
    assert.equal(await count('#rows tr'), ROWS.length);
  });

  await test('ecosystem select filters and clears', async () => {
    const expected = ROWS.filter((r) => r.eco === 'npm').length;
    await setValue('#eco', 'npm', 'change');
    assert.equal(await count('#rows tr'), expected);
    assert.ok(await ev('[...document.querySelectorAll("#rows tr")].every(tr => tr.children[2].textContent.trim() === "npm")'));
    await setValue('#eco', '', 'change');
    assert.equal(await count('#rows tr'), ROWS.length);
  });

  await test('only-with-advisories checkbox filters and unchecks', async () => {
    const expected = ROWS.filter((r) => r.vulnerable > 0).length;
    await click('#only');
    assert.equal(await count('#rows tr'), expected);
    assert.equal(await ev('document.getElementById("only").checked'), true);
    await click('#only');
    assert.equal(await count('#rows tr'), ROWS.length);
  });

  await test('sort select sorts by name; column headers sort by deps in both directions', async () => {
    await setValue('#sort', 'name', 'change');
    let slugs = await ev('[...document.querySelectorAll("#rows tr")].map(tr => tr.dataset.slug)');
    const byName = [...slugs].sort((a, b) => a.localeCompare(b));
    assert.deepEqual(slugs, byName);
    await click('th[data-k="deps"]');
    let deps = await ev('[...document.querySelectorAll("#rows tr")].map(tr => tr.dataset.slug)').then((s) => s.map((x) => ROWS.find((r) => r.slug === x).deps));
    assert.equal(deps[0], Math.max(...ROWS.map((r) => r.deps)));
    assert.ok(deps.every((v, i) => i === 0 || deps[i - 1] >= v));
    await click('th[data-k="deps"]');
    deps = await ev('[...document.querySelectorAll("#rows tr")].map(tr => tr.dataset.slug)').then((s) => s.map((x) => ROWS.find((r) => r.slug === x).deps));
    assert.ok(deps.every((v, i) => i === 0 || deps[i - 1] <= v));
    const before = await ev('document.querySelector("#rows tr").dataset.slug');
    await click('th[data-k="scan"]');
    assert.equal(await ev('document.querySelector("#rows tr").dataset.slug'), before);
  });

  await test('fixed-only button filters to the eight PR-fixed rows and toggles back', async () => {
    await openPage('index.html');
    await click('#onlyFixed');
    assert.equal(await count('#rows tr'), FIXED.length);
    assert.equal(await ev('document.getElementById("onlyFixed").getAttribute("aria-pressed")'), 'true');
    assert.match(await text('#onlyFixed'), /Fixed only — click to show all/);
    await click('#onlyFixed');
    assert.equal(await count('#rows tr'), ROWS.length);
    assert.equal(await ev('document.getElementById("onlyFixed").getAttribute("aria-pressed")'), 'false');
    assert.match(await text('#onlyFixed'), /^★ Show only these \d+$/);
  });

  await test('verified rows show before / after counts with direction colors', async () => {
    await openPage('index.html');
    const improved = ROWS.find((r) => r.verifiedAt && r.beforeFix && r.beforeFix.outdated > r.outdated);
    const worsened = ROWS.find((r) => r.verifiedAt && r.beforeFix && r.beforeFix.vulnerable < r.vulnerable);
    assert.ok(improved && worsened, 'fixture needs improved and worsened verified rows');
    const info = await ev(`(() => {
      const get = (slug, col) => {
        const tr = [...document.querySelectorAll('#rows tr')].find((r) => r.dataset.slug === slug);
        const td = tr.children[col];
        const was = td.querySelector('.fix-was');
        const now = td.querySelector('.fix-now');
        return { was: was && was.textContent, now: now && now.textContent,
          wasColor: was && getComputedStyle(was).color, nowColor: now && getComputedStyle(now).color,
          better: !!(now && now.classList.contains('better')), worse: !!(now && now.classList.contains('worse')) };
      };
      return { good: get(${JSON.stringify(improved.slug)}, 6), bad: get(${JSON.stringify(worsened.slug)}, 7) };
    })()`);
    assert.equal(info.good.was, String(improved.beforeFix.outdated));
    assert.equal(info.good.now, String(improved.outdated));
    assert.equal(info.good.better, true);
    assert.equal(info.good.worse, false);
    assert.notEqual(info.good.wasColor, info.good.nowColor);
    assert.equal(info.bad.was, String(worsened.beforeFix.vulnerable));
    assert.equal(info.bad.now, String(worsened.vulnerable));
    assert.equal(info.bad.worse, true);
    assert.equal(info.bad.better, false);
  });
  await test('author thanks from PRs and the Antares release are visible on the board', async () => {
    await openPage('index.html');
    const thanks = await ev('Array.from(document.querySelectorAll("#fixed .fixed-thanks")).map(e => e.textContent).join(" | ")');
    assert.match(thanks, /Fabio286.*v1\.1\.0-beta\.0.*Thanks to @webxed!/);
    assert.match(thanks, /dextmorgn.*PR #260.*Thanks! Merging\./);
    assert.match(thanks, /madcodelife.*PR #5106.*Thank you!/);
    assert.match(thanks, /physicsdolphin.*PR #353.*CI is green/);
    const hrefs = await ev('Array.from(document.querySelectorAll("#fixed .fixed-thanks a")).map(a => a.href)');
    assert.equal(hrefs.includes('https://github.com/flowsint/flowsint/pull/260#issuecomment-7657626584'), true);
    assert.equal(hrefs.includes('https://github.com/orgs/antares-sql/discussions/1100'), true);
  });

  await test('row click opens detail; × and backdrop close it', async () => {
    await openPage('index.html');
    const first = await ev('document.querySelector("#rows tr").dataset.slug');
    await click('#rows tr');
    assert.equal(await ev('document.getElementById("detail").classList.contains("open")'), true);
    assert.equal(await text('#d-name'), first);
    assert.match(await ev('document.getElementById("d-body").innerText'), /dependencies/i);
    assert.ok((await count('#d-body a')) >= 3);
    await click('#close');
    assert.equal(await ev('document.getElementById("detail").classList.contains("open")'), false);
    await click('#rows tr');
    await click('#detail');
    assert.equal(await ev('document.getElementById("detail").classList.contains("open")'), false);
  });

  await test('scan form normalizes a GitHub URL into the scan-request title', async () => {
    await setValue('#scanRepo', 'https://github.com/acme/widgets.git/?tab=readme#top');
    await ev('document.getElementById("scanForm").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))');
    assert.equal(await ev('document.getElementById("scanTitle").value'), 'Scan request: acme/widgets');
    await setValue('#scanRepo', 'not a repository');
    await ev('document.getElementById("scanForm").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))');
    assert.equal(await ev('document.getElementById("scanTitle").value'), 'Scan request: acme/widgets');
  });

  await test('EN → RU → 中文 → EN switcher reloads, translates and remembers the choice', async () => {
    await openPage('index.html');
    let t0 = await ev('performance.timeOrigin');
    await ev('[...document.querySelectorAll(".lang-switch button")].find(b => b.title === "Русский").click()');
    await waitFor('RU switch reload', async () => {
      try { return await ev('performance.timeOrigin') !== t0 && await ev('window.__dwLang === "ru"') && await ev('document.readyState === "complete"'); } catch { return false; }
    }, 12000);
    assert.equal(await ev('document.documentElement.lang'), 'ru');
    assert.match(await ev('document.getElementById("q").placeholder'), /Фильтр/);
    assert.match(await ev('document.querySelector("h1").textContent'), /доска/);
    assert.match(await ev('location.search'), /lang=ru/);
    assert.equal(await ev('localStorage.getItem("dw_lang")'), 'ru');
    await reload();
    assert.equal(await ev('window.__dwLang'), 'ru');
    assert.match(await ev('document.querySelector("h1").textContent'), /доска/);
    t0 = await ev('performance.timeOrigin');
    await ev('[...document.querySelectorAll(".lang-switch button")].find(b => b.title === "中文").click()');
    await waitFor('ZH switch reload', async () => {
      try { return await ev('performance.timeOrigin') !== t0 && await ev('window.__dwLang === "zh"') && await ev('document.readyState === "complete"'); } catch { return false; }
    }, 12000);
    assert.equal(await ev('document.documentElement.lang'), 'zh-CN');
    assert.match(await ev('document.querySelector("h1").textContent'), /看板/);
    t0 = await ev('performance.timeOrigin');
    await ev('[...document.querySelectorAll(".lang-switch button")].find(b => b.title === "English").click()');
    await waitFor('EN switch reload', async () => {
      try { return await ev('performance.timeOrigin') !== t0 && await ev('window.__dwLang === "en"') && await ev('document.readyState === "complete"'); } catch { return false; }
    }, 12000);
    assert.equal(await ev('document.documentElement.lang'), 'en');
    assert.match(await ev('document.querySelector("h1").textContent'), /board/);
    assert.equal(await ev('location.search.includes("lang=")'), false);
    assert.equal(await ev('localStorage.getItem("dw_lang")'), 'en');
  });

  await test('header invitation is static HTML/CSS/WebP and links straight into TETRIS', async () => {
    await openPage('index.html');
    assert.equal(await ev('document.querySelector(".tetris-invite img").naturalWidth'), 150);
    assert.equal(await ev('document.querySelector(".tetris-invite img").naturalHeight'), 300);
    assert.equal(await ev('document.querySelector(".tetris-invite img").getAttribute("loading")'), 'lazy');
    assert.equal(await ev('document.querySelector(".tetris-invite img").getAttribute("decoding")'), 'async');
    assert.equal(await ev('typeof window.tetrisOpenModal'), 'undefined');
    assert.equal(await ev('document.documentElement.innerHTML.includes("TETRIS_SAVE_KEY")'), false);
  });

  await test('invitation remains visible when JavaScript is disabled', async () => {
    await send('Emulation.setScriptExecutionDisabled', { value: true });
    try {
      const u = pathToFileURL(path.join(SITE, 'index.html')); u.searchParams.set('siteTest', `nojs${++loadSeq}`); u.searchParams.set('lang', 'en');
      await send('Page.navigate', { url: u.href });
      await waitFor('no-JS page load', async () => { try { return await ev('document.readyState === "complete"'); } catch { return false; } }, 15000);
      assert.equal(await count('.tetris-invite'), 1);
      assert.match(await text('.ti-title'), /WANNA PLAY TETRIS\?/);
      assert.equal(await ev('document.querySelector(".tetris-invite img").naturalWidth'), 150);
    } finally {
      await send('Emulation.setScriptExecutionDisabled', { value: false });
    }
  });

  /* ------------------------------------------------------------------ */
  section('CLEAN — catalog sorting and links');
  await openPage('clean.html');

  await test('clean catalog renders the whitelist rows and summary counts', async () => {
    assert.equal(await count('tbody tr'), CLEAN.length);
    assert.match(await ev('document.querySelector(".sub").textContent'), /no package with a known advisory/i);
    assert.equal(await count('.tetris-invite'), 1);
    assert.equal(await ev('document.querySelector(".tetris-invite").getAttribute("href")'), 'world.html?play=tetris');
  });

  await test('clean column headers sort asc/desc and mark the active column', async () => {
    await click('th[data-k="name"]');
    assert.equal(await ev('document.querySelector(\'th[data-k="name"]\').classList.contains("sorted-asc")'), true);
    let names = await ev('[...document.querySelectorAll("tbody tr")].map(tr => tr.dataset.name)');
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
    await click('th[data-k="name"]');
    assert.equal(await ev('document.querySelector(\'th[data-k="name"]\').classList.contains("sorted-desc")'), true);
    names = await ev('[...document.querySelectorAll("tbody tr")].map(tr => tr.dataset.name)');
    assert.ok(names.every((v, i) => i === 0 || names[i - 1] >= v));
    await click('th[data-k="deps"]');
    assert.equal(await ev('document.querySelector(\'th[data-k="deps"]\').classList.contains("sorted-desc")'), true);
    let deps = await ev('[...document.querySelectorAll("tbody tr")].map(tr => Number(tr.dataset.deps))');
    assert.ok(deps.every((v, i) => i === 0 || deps[i - 1] >= v));
  });

  await test('the board link and clean catalog share the EN/RU/中文 switcher', async () => {
    assert.equal(await count('.lang-switch button'), 3);
    assert.equal(await count('.lang-switch button svg.flag'), 3);
    assert.match(await ev('document.querySelector(".lang-switch button").getAttribute("aria-label")'), /English/);
  });

  /* ------------------------------------------------------------------ */
  section('WORLD — solar map, zoom, spin, pan, reset');
  const readWorld = async () => JSON.parse(await ev(`JSON.stringify({
    kicker: document.getElementById('dos-kicker').textContent,
    solar: document.getElementById('solar').style.display,
    eco: document.getElementById('eco').style.display,
    dep: document.getElementById('dep').style.display,
    backbar: document.getElementById('backbar').style.display,
    backtext: document.getElementById('backbar').textContent,
    btnBack: document.getElementById('btn-back').style.display,
    banner: getComputedStyle(document.getElementById('tetrisBanner')).display,
    tetrisBtn: getComputedStyle(document.getElementById('tetrisBtn')).display,
    cam: document.getElementById('camreadout').textContent,
    spin: document.getElementById('btn-spin').textContent,
    deep: document.body.classList.contains('deep'),
    h: history.state,
    transform: document.getElementById('solar').getAttribute('transform')
  })`));

  await openPage('world.html');
  await test('world starts at solar with standby dossier, hidden backbar/TETRIS entry', async () => {
    const w = await readWorld();
    assert.equal(w.kicker, 'WORLD DOSSIER');
    assert.notEqual(w.solar, 'none');
    assert.equal(w.eco, 'none');
    assert.equal(w.dep, 'none');
    assert.equal(w.backbar, 'none');
    assert.equal(w.deep, false);
    assert.equal(w.banner, 'none');
    assert.equal(w.tetrisBtn, 'none');
    assert.match(await text('#dos-body'), /\[ SELECT A PLANET \]/);
    assert.equal(await count('#planets .planet'), ECOS.length);
    assert.equal(
      await ev(`document.getElementById("worldstats").textContent.includes(${JSON.stringify(ROWS.length + ' projects')})`),
      true,
    );
  });

  await test('spin toggle flips SPIN ON/OFF', async () => {
    await click('#btn-spin');
    assert.match(await text('#btn-spin'), /SPIN: OFF/);
    await click('#btn-spin');
    assert.match(await text('#btn-spin'), /SPIN: ON/);
  });

  await test('rotating planets keep clear click centers (no hit target covers another planet)', async () => {
    for (let sample = 0; sample < 8; sample++) {
      const planets = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('#planets .planet')].map(g => {
        const t = g.transform.baseVal.consolidate().matrix;
        const c = g.getScreenCTM();
        const el = document.elementFromPoint(c.e, c.f);
        const hit = +g.querySelector('circle').getAttribute('r');
        return { k: g.dataset.eco, x: t.e, y: t.f, sc: t.a, hit, at: el && el.closest ? ((el.closest('.planet') || {}).dataset || {}).eco : null };
      }))`));
      assert.equal(planets.length, ECOS.length);
      for (const a of planets) assert.equal(a.at, a.k, 'center of ' + a.k + ' is clickable at rotation sample ' + sample);
      for (let i = 0; i < planets.length; i++) for (let j = i + 1; j < planets.length; j++) {
        const a = planets[i], b = planets[j];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        assert.ok(d >= b.hit * b.sc, a.k + ' center is covered by ' + b.k + ' hit circle at sample ' + sample);
        const visible = (a.hit - 34) * a.sc + (b.hit - 34) * b.sc;
        assert.ok(d >= visible, 'visible discs of ' + a.k + ' and ' + b.k + ' overlap at sample ' + sample);
      }
      await sleep(350);
    }
  });

  await test('zoom +/− buttons change CAM and reset restores 1.00×', async () => {
    assert.match(await text('#camreadout'), /CAM 1\.00×/);
    await click('#btn-zoom-in');
    assert.match(await text('#camreadout'), /CAM 1\.30×/);
    await click('#btn-zoom-out');
    assert.match(await text('#camreadout'), /CAM 1\.04×/);
    await click('#btn-reset');
    assert.match(await text('#camreadout'), /CAM 1\.00×/);
  });

  await test('mouse wheel zooms the world map', async () => {
    await ev('document.getElementById("world").dispatchEvent(new WheelEvent("wheel", { deltaY: -300, bubbles: true, cancelable: true }))');
    await sleep(100);
    assert.notEqual(await text('#camreadout'), 'CAM 1.00×');
    await click('#btn-reset');
  });

  await test('left-drag pans X and Y; reset clears the pan', async () => {
    const point = JSON.parse(await ev(`(() => {
      const r = document.getElementById('world').getBoundingClientRect();
      for (let y = r.top + 80; y < r.bottom - 80; y += 20) for (let x = r.left + 60; x < r.right - 60; x += 20) {
        const e = document.elementFromPoint(x, y);
        if (e && (e.id === 'world' || e.id === 'bg')) return JSON.stringify({ x, y });
      }
      return JSON.stringify({ x: r.left + 100, y: r.top + r.height / 2 });
    })()`));
    const before = await ev('document.getElementById("solar").getAttribute("transform")');
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 4; i++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x + i * 30, y: point.y + i * 20, button: 'left', buttons: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x + 120, y: point.y + 80, button: 'left', clickCount: 1 });
    await sleep(150);
    const after = await ev('document.getElementById("solar").getAttribute("transform")');
    assert.notEqual(after, before);
    assert.match(after, /translate\([\d.-]+ [\d.-]+\)/);
    assert.ok(after.split(' ')[1] !== before.split(' ')[1], 'Y translation should change');
    await click('#btn-reset');
    assert.equal(await ev('document.getElementById("solar").getAttribute("transform")'), before);
  });

  /* ------------------------------------------------------------------ */
  section('WORLD — planets, dossiers, filter, tooltip, back navigation');

  const clickPlanet = async (key = 'npm') => {
    const ok = await ev(`(() => { const p = document.querySelector('#planets .planet[data-eco="${key}"]'); if (!p) return false; p.dispatchEvent(new MouseEvent('click', { bubbles: true })); return true; })()`);
    assert.equal(ok, true, 'planet node exists');
    await waitFor('ecosystem dossier', async () => (await text('#dos-kicker')).startsWith('ECOSYSTEM DOSSIER'), 4000);
    await sleep(250);
  };
  const openReact = async () => {
    const ok = await ev(`(() => { const n = [...document.querySelectorAll('#eco .pnode')].find(x => (x.getAttribute('aria-label') || '').startsWith('react/react')); if (!n) return false; n.dispatchEvent(new MouseEvent('click', { bubbles: true })); return true; })()`);
    assert.equal(ok, true, 'react/react node exists');
    await waitFor('project dossier', async () => (await text('#dos-kicker')).startsWith('PROJECT DOSSIER'), 5000);
    await waitFor('project zoom animation', async () => (await text('#backbar')).startsWith('← PROJECTS ') && await ev('document.getElementById("dep").style.opacity === "1" && !window.__dwAnimating()'), 5000);
  };

  await openPage('world.html');
  await test('clicking a planet opens the ecosystem dossier, threads and TETRIS entry', async () => {
    await clickPlanet('npm');
    const w = await readWorld();
    assert.equal(w.kicker, 'ECOSYSTEM DOSSIER // NPM');
    assert.equal(w.solar, 'none');
    assert.equal(w.eco, '');
    assert.equal(w.dep, 'none');
    assert.equal(w.deep, true);
    assert.notEqual(w.backbar, 'none');
    assert.equal(w.backtext, '← PLANETS');
    assert.notEqual(w.btnBack, 'none');
    assert.notEqual(w.tetrisBtn, 'none');
    assert.notEqual(w.banner, 'none');
    assert.deepEqual(w.h, { dw: 1, depth: 1, eco: 'npm' });
    assert.equal(await count('#eco .pnode'), ROWS.filter((r) => r.eco === 'npm').length);
    assert.match(await ev('document.querySelector("#eco .pnode").getAttribute("aria-label")'), /^\S+ — \d+% fresh, \d+ dependencies$/);
    assert.match(await text('#dos-body'), /QUALITY THREADS/);
    assert.equal(await ev('document.getElementById("btn-spin").style.display'), 'none');
  });

  await test('ecosystem project filter hides non-matching rows and clears', async () => {
    const total = await count('#eco .pnode');
    const expected = ROWS.filter((r) => r.eco === 'npm' && r.slug.toLowerCase().includes('react')).length;
    await setValue('#projfilter', 'react');
    assert.equal(await ev('[...document.querySelectorAll("#projlist .projrow")].filter(b => b.style.display !== "none").length'), expected);
    assert.ok(expected > 0 && expected < total);
    assert.ok(await ev('[...document.querySelectorAll("#projlist .projrow")].filter(b => b.style.display !== "none").every(b => b.querySelector("span").textContent.toLowerCase().includes("react"))'));
    await setValue('#projfilter', '');
    assert.equal(await ev('[...document.querySelectorAll("#projlist .projrow")].filter(b => b.style.display !== "none").length'), total);
  });

  await test('hovering a project dot shows the tooltip, pointerleave hides it', async () => {
    const a = await ev('document.querySelector("#eco .pnode").getAttribute("aria-label")');
    const slug = a.split(' — ')[0];
    await ev('document.querySelector("#eco .pnode").dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 500, clientY: 500 }))');
    assert.equal(await ev('document.getElementById("tip").style.display'), 'block');
    assert.match(await text('#tip'), new RegExp(slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' · '));
    await ev('document.getElementById("eco").dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))');
    assert.equal(await ev('document.getElementById("tip").style.display'), 'none');
  });

  await test('clicking react/react opens its dossier, dependency star and safe CTA link', async () => {
    await openReact();
    assert.equal(await ev('document.querySelector("#dos-body h2").textContent'), 'react/react');
    assert.equal(await ev('document.getElementById("eco").style.display'), 'none');
    assert.equal(await ev('document.getElementById("dep").style.display'), '');
    assert.equal(await text('#dos-kicker'), 'PROJECT DOSSIER // NPM');
    assert.equal(await text('#backbar'), '← PROJECTS NPM');
    assert.equal(await ev('history.state.depth'), 2);
    assert.equal(await ev('history.state.slug'), 'react/react');
    assert.ok(await count('#dep .dnode') > 0);
    assert.ok(await ev('document.querySelector("#dep .dnode").getAttribute("aria-label").length > 0'));
    const href = await ev('document.querySelector("#dos-body a.bigcheck").getAttribute("href")');
    assert.match(href, /^https:\/\/github\.com\/webxed\/deps-watch\/issues\/new\?template=scan-request\.yml/);
    assert.match(href, /repository=react%2Freact/);
    assert.match(href, /title=Scan%20request%3A%20react%2Freact/);
    assert.equal(await ev('document.querySelector("#dos-body a.bigcheck").textContent'), 'CHECK IT !');
  });

  await test('wheel zoom reveals dependency labels; backbar returns to ecosystem and restores zoom', async () => {
    assert.equal(await ev('[...document.querySelectorAll("#dep .pnlabel")].filter(x => x.getAttribute("opacity") === "1").length'), 0);
    for (let i = 0; i < 4; i++) await ev('document.getElementById("world").dispatchEvent(new WheelEvent("wheel", { deltaY: -300, bubbles: true, cancelable: true }))');
    await sleep(200);
    assert.match(await text('#camreadout'), /CAM 3\.60×/);
    assert.ok(await ev('[...document.querySelectorAll("#dep .pnlabel")].filter(x => x.getAttribute("opacity") === "1").length') > 0);
    await click('#backbar');
    await waitFor('back to ecosystem', async () => (await text('#dos-kicker')).startsWith('ECOSYSTEM DOSSIER'), 5000);
    await sleep(200);
    assert.equal(await text('#camreadout'), 'CAM 1.00×');
    assert.equal(await ev('document.getElementById("dep").style.display'), 'none');
    assert.equal(await ev('document.getElementById("eco").style.display'), '');
    assert.equal(await ev('history.state.depth'), 1);
    assert.equal(await text('#backbar'), '← PLANETS');
  });

  await test('browser Forward/Back re-enter the project star; btn-back returns to solar', async () => {
    await ev('history.forward()');
    await waitFor('history forward project', async () => (await text('#dos-kicker')).startsWith('PROJECT DOSSIER'), 5000);
    await waitFor('project zoom animation after history forward', async () => (await text('#backbar')).startsWith('← PROJECTS ') && await ev('document.getElementById("dep").style.opacity === "1" && !window.__dwAnimating()'), 5000);
    assert.equal(await ev('history.state.depth'), 2);
    await ev('history.back()');
    await waitFor('history back ecosystem', async () => (await text('#dos-kicker')).startsWith('ECOSYSTEM DOSSIER'), 5000);
    await sleep(200);
    await click('#btn-back');
    await waitFor('btn-back to solar', async () => { const w = await readWorld(); return w.deep === false && w.kicker === 'WORLD DOSSIER'; }, 5000);
    await sleep(200);
    const w = await readWorld();
    assert.notEqual(w.solar, 'none');
    assert.equal(w.backbar, 'none');
    assert.equal(w.h.depth, 0);
  });

  /* ------------------------------------------------------------------ */
  section('WORLD — reset, close, Esc, eco-home, dep-home, project rows');

  const isSolarView = async () => { const w = await readWorld(); return w.deep === false && w.kicker === 'WORLD DOSSIER' && w.solar !== 'none' && w.eco === 'none' && w.dep === 'none'; };

  await test('RESET VIEW from a project runs history.go(-depth) back to solar', async () => {
    await openPage('world.html');
    await clickPlanet('npm');
    await openReact();
    await click('#btn-reset');
    await waitFor('reset view to solar', isSolarView, 5000);
    await sleep(200);
    assert.equal(await ev('history.state.depth'), 0);
  });

  await test('dos-close climbs project → eco → solar; Esc and eco-home also go up', async () => {
    await openPage('world.html');
    await clickPlanet('npm');
    await openReact();
    await click('#dos-close');
    await waitFor('dos-close to ecosystem', async () => (await text('#dos-kicker')).startsWith('ECOSYSTEM DOSSIER'), 5000);
    await sleep(200);
    await click('#dos-close');
    await waitFor('dos-close to solar', isSolarView, 5000);
    await sleep(200);

    await clickPlanet('npm');
    await ev('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))');
    await waitFor('Escape to solar', isSolarView, 5000);
    await sleep(200);

    await clickPlanet('npm');
    await ev('document.getElementById("eco-home").dispatchEvent(new MouseEvent("click", { bubbles: true }))');
    await waitFor('eco-home to solar', isSolarView, 5000);
    await sleep(200);
    assert.equal(await ev('history.state.depth'), 0);
  });

  await test('dep-home click returns to the ecosystem; a project row opens the same dossier', async () => {
    await openPage('world.html');
    await clickPlanet('npm');
    await ev('document.querySelector("#projlist .projrow[data-proj]").dispatchEvent(new MouseEvent("click", { bubbles: true }))');
    await waitFor('project via dossier row', async () => (await text('#dos-kicker')).startsWith('PROJECT DOSSIER'), 5000);
    await waitFor('project zoom animation after row click', async () => (await text('#backbar')).startsWith('← PROJECTS ') && await ev('document.getElementById("dep").style.opacity === "1" && !window.__dwAnimating()'), 5000);
    assert.match(await ev('document.querySelector("#dos-body h2").textContent'), /^\S+\/\S+$/);
    await ev('document.getElementById("dep-home").dispatchEvent(new MouseEvent("click", { bubbles: true }))');
    await waitFor('dep-home to ecosystem', async () => (await text('#dos-kicker')).startsWith('ECOSYSTEM DOSSIER'), 5000);
    await sleep(200);
    assert.equal(await ev('document.getElementById("dep").style.display'), 'none');
    assert.equal(await ev('document.getElementById("eco").style.display'), '');
  });

  await test('the project dossier ← ALL NPM PROJECTS button goes up one level', async () => {
    await clickPlanet('npm');
    await openReact();
    await click('#dos-body [data-eco-back="npm"]');
    await waitFor('data-eco-back to ecosystem', async () => (await text('#dos-kicker')).startsWith('ECOSYSTEM DOSSIER'), 5000);
    await sleep(200);
    assert.equal(await ev('history.state.depth'), 1);
    assert.equal(await ev('document.getElementById("dep").style.display'), 'none');
  });

  /* ------------------------------------------------------------------ */
  section('WORLD — language switch keeps level; board invite opens game');

  await openPage('world.html');
  await clickPlanet('npm');
  await test('switching RU → 中文 → EN inside an ecosystem keeps the dossier and depth', async () => {
    let t0 = await ev('performance.timeOrigin');
    await ev('[...document.querySelectorAll(".lang-switch button")].find(b => b.title === "Русский").click()');
    await waitFor('world RU reload', async () => {
      try { return await ev('performance.timeOrigin') !== t0 && await ev('window.__dwLang === "ru"') && await ev('document.readyState === "complete"'); } catch { return false; }
    }, 12000);
    await waitFor('RU dossier', async () => (await text('#dos-kicker')) === 'ДОСЬЕ ЭКОСИСТЕМЫ // NPM', 3000);
    assert.equal(await text('#tetBuild .tet-label'), 'ПРОГРЕСС СБОРКИ');
    assert.equal(await ev('document.getElementById("tetBuild").getAttribute("aria-label")'), 'прогресс сборки');
    assert.equal(await ev('window.__dwTr("critical: 17")'), 'критичных: 17');
    assert.equal(await ev('window.__dwTr("high: 79")'), 'высоких: 79');
    assert.equal(await ev('window.__dwTr("PACKAGE BUILT!")'), 'ПАКЕТ СОБРАН!');
    assert.equal(await ev('window.__dwTr("BUILD COMPLETE")'), 'СБОРКА ЗАВЕРШЕНА');
    assert.equal(await ev('window.__dwTr("CONTINUE")'), 'ПРОДОЛЖИТЬ');
    assert.equal(await ev('history.state.depth'), 1);
    assert.equal(await ev('document.body.classList.contains("deep")'), true);

    t0 = await ev('performance.timeOrigin');
    await ev('[...document.querySelectorAll(".lang-switch button")].find(b => b.title === "中文").click()');
    await waitFor('world ZH reload', async () => {
      try { return await ev('performance.timeOrigin') !== t0 && await ev('window.__dwLang === "zh"') && await ev('document.readyState === "complete"'); } catch { return false; }
    }, 12000);
    await waitFor('ZH dossier', async () => (await text('#dos-kicker')) === '生态系统档案 // NPM', 3000);
    assert.equal(await text('#tetBuild .tet-label'), '构建进度');
    assert.equal(await ev('document.getElementById("tetBuild").getAttribute("aria-label")'), '构建进度');
    assert.equal(await ev('history.state.depth'), 1);

    t0 = await ev('performance.timeOrigin');
    await ev('[...document.querySelectorAll(".lang-switch button")].find(b => b.title === "English").click()');
    await waitFor('world EN reload', async () => {
      try { return await ev('performance.timeOrigin') !== t0 && await ev('window.__dwLang === "en"') && await ev('document.readyState === "complete"'); } catch { return false; }
    }, 12000);
    await waitFor('EN dossier', async () => (await text('#dos-kicker')) === 'ECOSYSTEM DOSSIER // NPM', 3000);
    assert.equal(await text('#tetBuild .tet-label'), 'BUILD PROGRESS');
    assert.equal(await ev('history.state.depth'), 1);
    assert.equal(await ev('document.getElementById("eco").style.display'), '');
    assert.equal(await ev('document.getElementById("dos-body").textContent.includes("QUALITY THREADS")'), true);
  });

  await test('header invitation click goes to world.html?play=tetris and opens npm TETRIS immediately', async () => {
    await openPage('index.html');
    await ev('document.querySelector(".tetris-invite").click()');
    await waitFor('invite navigates to world', async () => { try { return await ev('location.pathname.endsWith("/world.html") && location.search.includes("play=tetris")'); } catch { return false; } });
    await waitFor('invite opens modal', async () => { try { return await ev('document.readyState === "complete" && document.getElementById("tetrisModal").classList.contains("open")'); } catch { return false; } }, 15000);
    await sleep(250);
    assert.equal(await text('#dos-kicker'), 'ECOSYSTEM DOSSIER // NPM');
    assert.equal(await ev('document.body.classList.contains("deep")'), true);
    assert.equal(await ev('history.state.depth'), 1);
    assert.equal(await ev('history.state.eco'), 'npm');
    await click('#tetrisClose');
    assert.equal(await ev('document.getElementById("tetrisModal").classList.contains("open")'), false);
  });

  /* ------------------------------------------------------------------ */
  section('TETRIS — opening, controls, save/resume, AUTO, holey theme');

  const tstate = async () => {
    const raw = await ev('localStorage.getItem("depsWatchWorld.tetris.v1")');
    return raw ? JSON.parse(raw) : null;
  };
  const key = async (k) => {
    await ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true }))`);
    await sleep(30);
  };
  const TET_REDS = ['#ff8b9c', '#ff607a', '#ff4765', '#e24a66', '#ffa08a'];

  await openPage('world.html');
  await ev('localStorage.removeItem("depsWatchWorld.tetris.v1")');
  await clickPlanet('npm');

  await test('banner and button open TETRIS; close ×, backdrop and Escape close it', async () => {
    assert.notEqual(await ev('getComputedStyle(document.getElementById("tetrisBanner")).display'), 'none');
    assert.notEqual(await ev('getComputedStyle(document.getElementById("tetrisBtn")).display'), 'none');
    await click('#tetrisBanner');
    await sleep(150);
    assert.equal(await ev('document.getElementById("tetrisModal").classList.contains("open")'), true);
    assert.equal(await ev('document.getElementById("tetrisModal").getAttribute("aria-hidden")'), 'false');
    let s = await tstate();
    assert.ok(s && s.theme);
    assert.equal(s.theme.label, 'planet npm · ' + ROWS.filter((r) => r.eco === 'npm').length + ' projects');
    assert.equal(s.theme.holey, true);
    await click('#tetrisClose');
    assert.equal(await ev('document.getElementById("tetrisModal").classList.contains("open")'), false);
    await click('#tetrisBtn');
    await sleep(50);
    assert.equal(await ev('document.getElementById("tetrisModal").classList.contains("open")'), true);
    await ev('document.getElementById("tetrisModal").click()');
    assert.equal(await ev('document.getElementById("tetrisModal").classList.contains("open")'), false);
    await click('#tetrisBtn');
    await key('Escape');
    assert.equal(await ev('document.getElementById("tetrisModal").classList.contains("open")'), false);
    assert.equal(await ev('document.body.classList.contains("deep")'), true);
    assert.match(await text('#dos-kicker'), /^ECOSYSTEM DOSSIER/);
  });

  await test('keyboard moves, rotates, soft/hard drops and paints holey blocks red', async () => {
    await click('#tetrisBtn');
    await sleep(100);
    await click('#tetrisRestart');
    await sleep(60);
    let s0 = await tstate();
    assert.equal(s0.score, 0);
    assert.equal(s0.lines, 0);
    assert.equal(s0.x, 3);
    assert.equal(s0.y, -1);
    assert.equal(s0.paused, false);
    assert.equal(s0.auto, false);
    assert.equal(s0.board.flat().filter(Boolean).length, 0);

    await key('ArrowLeft');
    assert.equal((await tstate()).x, 2);
    await key('ArrowRight');
    assert.equal((await tstate()).x, 3);

    let rotated = false;
    for (let attempt = 0; attempt < 12 && !rotated; attempt++) {
      const a = await tstate();
      await key('ArrowUp');
      const b = await tstate();
      if (JSON.stringify(a.cur.shape) !== JSON.stringify(b.cur.shape)) rotated = true;
      else await key('r'); // O piece: reshuffle and try again
    }
    assert.ok(rotated, 'ArrowUp rotated a piece');

    await click('#tetrisRestart');
    await sleep(60);
    assert.equal((await tstate()).y, -1);
    await key('ArrowDown');
    assert.equal((await tstate()).y, 0);
    await key(' ');
    let hard = await tstate();
    assert.ok(hard.score > 0);
    assert.equal(hard.y, -1);
    const painted = [...new Set(hard.board.flat().filter(Boolean))];
    assert.ok(painted.length > 0);
    assert.ok(painted.every((c) => TET_REDS.includes(c)), 'holey slice paints every block red: ' + painted.join(','));
    assert.equal(await text('#tetScore'), String(hard.score));

    await click('#tetrisPause');
    assert.equal((await tstate()).paused, true);
    assert.equal(await text('#tetrisPause'), 'RESUME');
    const pausedY = (await tstate()).y;
    await sleep(900);
    assert.equal((await tstate()).y, pausedY, 'paused game ignores gravity');
    await click('#tetrisPause');
    assert.equal((await tstate()).paused, false);
    assert.equal(await text('#tetrisPause'), 'PAUSE');
    await waitFor('gravity resumes after PAUSE', async () => { const s = await tstate(); return s.y > pausedY || s.score > hard.score; }, 2500);

    await click('#tetrisRestart');
    assert.equal(await text('#tetScore'), '0');
    assert.equal((await tstate()).score, 0);
    assert.equal((await tstate()).board.flat().filter(Boolean).length, 0);
  });

  await test('P pauses/resumes, R restarts, and #tetrisRestart resets the HUD', async () => {
    await click('#tetrisRestart');
    await key('p');
    assert.equal((await tstate()).paused, true);
    await key('p');
    assert.equal((await tstate()).paused, false);
    await key(' ');
    assert.ok((await tstate()).score > 0);
    await key('r');
    assert.equal((await tstate()).score, 0);
    await key(' ');
    assert.ok((await tstate()).score > 0);
    await click('#tetrisRestart');
    assert.equal(await text('#tetScore'), '0');
    assert.equal((await tstate()).score, 0);
  });

  await test('closing + reload restores the saved score, and the restored piece starts falling (x/y regression)', async () => {
    await click('#tetrisRestart');
    await sleep(60);
    await key(' ');
    await key(' ');
    await sleep(80);
    const before = await tstate();
    assert.ok(before.score > 0);
    await click('#tetrisClose');
    await reload();
    assert.equal(await ev('document.body.classList.contains("deep")'), true);
    assert.equal(await ev('document.getElementById("tetrisModal").classList.contains("open")'), false);
    await click('#tetrisBtn');
    await sleep(300);
    assert.match(await text('#tetSaveNote'), /resumed from save · score: \d+/);
    assert.equal(await text('#tetScore'), String(before.score));
    const restored = await tstate();
    assert.equal(restored.score, before.score);
    assert.equal(typeof restored.x, 'number');
    assert.equal(typeof restored.y, 'number');
    const y0 = restored.y;
    await sleep(1600);
    const later = await tstate();
    assert.equal(typeof later.y, 'number');
    assert.ok(later.y > y0 || later.score > restored.score, 'restored current piece falls after reload');
    assert.ok(Number.isFinite(later.y), 'restored y must not be NaN/null');
  });

  await test('AUTO turns on, scores, stays saved; reload resumes AUTO and continues scoring', async () => {
    await openPage('world.html');
    await ev('localStorage.removeItem("depsWatchWorld.tetris.v1")');
    await clickPlanet('npm');
    await click('#tetrisBtn');
    await sleep(200);
    await click('#tetrisAuto');
    assert.equal(await ev('document.getElementById("tetrisAuto").className.includes("on")'), true);
    assert.equal(await ev('document.getElementById("tetrisAuto").getAttribute("aria-pressed")'), 'true');
    assert.equal((await tstate()).auto, true);
    const score0 = (await tstate()).score;
    const emptyY = (await tstate()).y;
    await waitFor('AUTO visibly lowers the piece before locking it', async () => { const s = await tstate(); return s.y > emptyY && s.score === score0 && s.board.flat().filter(Boolean).length === 0; }, 4000);
    await waitFor('AUTO to place pieces and score', async () => (await tstate()).score > score0, 7000);
    const autoS = await tstate();
    assert.ok(autoS.score > score0);
    assert.equal(autoS.auto, true);
    assert.ok(autoS.board.flat().filter(Boolean).length > 0);

    await click('#tetrisAuto');
    assert.equal((await tstate()).auto, false);
    assert.equal(await ev('document.getElementById("tetrisAuto").getAttribute("aria-pressed")'), 'false');
    await click('#tetrisAuto');
    assert.equal((await tstate()).auto, true);
    await sleep(500);
    const beforeReload = await tstate();
    await reload();
    await click('#tetrisBtn');
    await sleep(200);
    assert.equal(await ev('document.getElementById("tetrisAuto").className.includes("on")'), true);
    assert.equal((await tstate()).auto, true);
    assert.ok((await tstate()).score >= beforeReload.score);
    await waitFor('AUTO continues after reload', async () => (await tstate()).score > beforeReload.score, 7000);
    await click('#tetrisAuto');
    assert.equal((await tstate()).auto, false);
  });

  await test('a clean project (prettier/prettier) keeps the mixed fresh/stale theme (not holey)', async () => {
    await openPage('world.html');
    await ev('localStorage.removeItem("depsWatchWorld.tetris.v1")');
    await clickPlanet('npm');
    await setValue('#projfilter', 'prettier/prettier');
    const clicked = await ev('(() => { const r = [...document.querySelectorAll("#projlist .projrow")].find(x => x.querySelector("span").textContent === "prettier/prettier"); if (!r) return false; r.dispatchEvent(new MouseEvent("click", { bubbles: true })); return true; })()');
    assert.equal(clicked, true);
    await waitFor('prettier dossier', async () => (await text('#dos-body h2')) === 'prettier/prettier', 5000);
    await waitFor('prettier zoom animation', async () => (await text('#backbar')).startsWith('← PROJECTS ') && await ev('document.getElementById("dep").style.opacity === "1" && !window.__dwAnimating()'), 5000);
    assert.equal(ROWS.find((r) => r.slug === 'prettier/prettier').vulnerable, 0);
    await click('#tetrisBtn');
    await sleep(200);
    const s = await tstate();
    assert.equal(s.theme.label, 'prettier/prettier');
    assert.equal(s.theme.holey, false);
    assert.ok(s.theme.good > 0 && s.theme.bad > 0);
    await click('#tetrisClose');
  });

  await test('touch D-pad buttons drive left, rotate, right, down, hard-drop and pause', async () => {
    await openPage('world.html');
    await ev('localStorage.removeItem("depsWatchWorld.tetris.v1")');
    await clickPlanet('npm');
    await click('#tetrisBtn');
    await sleep(200);
    await click('#tetrisRestart');
    await sleep(60);
    const before = await tstate();
    await click('[data-tet="left"]');
    assert.equal((await tstate()).x, before.x - 1);
    await click('[data-tet="right"]');
    assert.equal((await tstate()).x, before.x);
    await click('[data-tet="down"]');
    assert.equal((await tstate()).y, 0);
    await click('[data-tet="drop"]');
    let afterDrop = await tstate();
    assert.ok(afterDrop.score > 0);
    assert.equal(afterDrop.y, -1);
    await click('[data-tet="pause"]');
    assert.equal((await tstate()).paused, true);
    await click('[data-tet="pause"]');
    assert.equal((await tstate()).paused, false);
    let rotated = false;
    for (let attempt = 0; attempt < 12 && !rotated; attempt++) {
      const a = await tstate();
      await click('[data-tet="rotate"]');
      const b = await tstate();
      if (JSON.stringify(a.cur.shape) !== JSON.stringify(b.cur.shape)) rotated = true;
      else { await click('#tetrisRestart'); await sleep(30); }
    }
    assert.ok(rotated, 'touch rotate changed shape');
    await click('#tetrisClose');
  });

  await test('GAME OVER opens the loss report: screenshot + no-scan issue, RESTART unfreezes', async () => {
    await openPage('world.html');
    await ev('localStorage.removeItem("depsWatchWorld.tetris.v1")');
    await clickPlanet('npm');
    await click('#tetrisBtn');
    await sleep(200);
    let over = false;
    for (let i = 0; i < 80 && !over; i++) {
      await key(' ');
      over = (await tstate()) === null;
    }
    assert.ok(over, 'hard drops reached GAME OVER');
    assert.equal(await ev('document.getElementById("tetLose").classList.contains("open")'), true, 'loss dialog opens');
    assert.equal(await ev('document.getElementById("tetLose").getAttribute("aria-hidden")'), 'false');
    assert.equal(await ev('document.activeElement && document.activeElement.id'), 'tetLoseRestart', 'RESTART is the default loss-screen action');

    const lossHref = await ev('document.getElementById("tetLoseIssue").getAttribute("href")');
    const lossUrl = new URL(lossHref);
    assert.equal(lossUrl.origin, 'https://github.com');
    assert.equal(lossUrl.pathname, '/webxed/deps-watch/issues/new');
    assert.equal(lossUrl.searchParams.get('template'), 'tetris-loss.yml');
    assert.equal(lossUrl.searchParams.has('labels'), false, 'loss issue must not carry the scan-request label');
    assert.equal(lossUrl.searchParams.get('repository'), await text('#tetLoseRepo'));
    assert.match(lossUrl.searchParams.get('title'), /^TETRIS loss: /);
    const lossForm = readFileSync(path.join(ROOT, '.github', 'ISSUE_TEMPLATE', 'tetris-loss.yml'), 'utf8');
    assert.match(lossForm, /^name: TETRIS loss report$/m);
    assert.doesNotMatch(lossForm, /^labels:/m, 'loss template must not opt into the scan-request label');
    assert.match(lossForm, /does not trigger a dependency\s+scan/i);
    for (const id of ['repository', 'score', 'lines', 'level', 'screenshot']) assert.match(lossForm, new RegExp('\\bid: ' + id + '\\b'));

    const loss = JSON.parse(await ev(`JSON.stringify({
      img: document.getElementById('tetLoseShot').getAttribute('src') || '',
      dl: document.getElementById('tetLoseDownload').getAttribute('href') || '',
      download: document.getElementById('tetLoseDownload').getAttribute('download') || '',
      score: document.getElementById('tetLoseScore').textContent,
      lines: document.getElementById('tetLoseLines').textContent,
      level: document.getElementById('tetLoseLevel').textContent
    })`));
    assert.match(loss.img, /^data:image\/png;base64,/);
    assert.ok(loss.img.length > 5000, 'board screenshot is captured');
    assert.equal(loss.dl, loss.img, 'DOWNLOAD PNG exposes the captured board');
    assert.match(loss.download, /^deps-watch-tetris-loss-.*\.png$/);
    assert.equal(lossUrl.searchParams.get('score'), loss.score.replace(/,/g, ''));
    assert.equal(lossUrl.searchParams.get('lines'), loss.lines.replace(/,/g, ''));
    assert.equal(lossUrl.searchParams.get('level'), loss.level.replace(/,/g, ''));

    // Stub clipboard write and cancel the anchor's navigation; the actual click
    // still runs the production handler and the note's success state.
    const stubbed = await ev(`(() => { window.__clipInfo = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: function (items) { return (async function () { const t = Array.from(items[0].types || []); const b = await items[0].getType('image/png'); window.__clipInfo = { count: items.length, types: t, size: b.size }; })(); } } }); document.getElementById('tetLoseIssue').addEventListener('click', function (ev) { ev.preventDefault(); }, { capture: true, once: true }); return true; })()`);
    assert.equal(stubbed, true);
    await ev('document.getElementById("tetLoseIssue").click()');
    await sleep(150);
    const clip = JSON.parse(await ev('JSON.stringify(window.__clipInfo)'));
    assert.equal(clip.count, 1);
    assert.ok(clip.types.includes('image/png'));
    assert.ok(clip.size > 5000);
    assert.match(await ev('document.getElementById("tetLoseNote").textContent'), /Screenshot copied/);

    await click('#tetLoseRestart');
    await sleep(80);
    assert.equal(await ev('document.getElementById("tetLose").classList.contains("open")'), false, 'RESTART closes the loss dialog');
    const s = await tstate();
    assert.ok(s, 'a fresh save exists after RESTART');
    assert.equal(s.score, 0);
    assert.equal(s.lines, 0);
    assert.equal(s.board.flat().filter(Boolean).length, 0);
    assert.equal(s.y, -1);
    await sleep(1100);
    const after = await tstate();
    assert.ok(after.y > s.y || after.score > 0, 'the game keeps falling after RESTART');
  });

  /* ------------------------------------------------------------------ */
  section('MOBILE — 390×844 touch emulation, zoom/pan, D-pad drop');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await sleep(300);
  await openPage('world.html');
  await ev('localStorage.removeItem("depsWatchWorld.tetris.v1")');

  const tapPoint = async (pt) => {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y, id: 1 }] });
    await sleep(30);
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const centerOf = async (sel) => JSON.parse(await ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()`));

  await test('phone layout: 390px viewport, mobile viewBox, no horizontal page overflow', async () => {
    assert.equal(await ev('window.innerWidth'), 390);
    assert.equal(await ev('window.matchMedia("(max-width:760px)").matches'), true);
    assert.equal(await ev('document.getElementById("world").getAttribute("viewBox")'), '60 0 1280 900');
    const fits = await ev(`(() => { const vb = document.getElementById('world').viewBox.baseVal; return [...document.querySelectorAll('#planets .planet')].every(g => { const m = g.transform.baseVal.consolidate().matrix; const hit = +g.querySelector('circle').getAttribute('r') * m.a; return m.e - hit >= vb.x && m.e + hit <= vb.x + vb.width && m.f - hit >= vb.y && m.f + hit <= vb.y + vb.height; }); })()`);
    assert.equal(fits, true, 'every spread planet hit circle fits inside the mobile viewBox');
    assert.ok(await ev('document.documentElement.scrollWidth <= 390'));
    assert.equal(await ev('getComputedStyle(document.getElementById("world")).touchAction'), 'pan-y');
    assert.equal(await ev('getComputedStyle(document.querySelector(".tet-touch")).display'), 'grid');
    assert.equal(await ev('getComputedStyle(document.getElementById("camreadout")).display'), 'none');
  });

  await test('zoom button switches touch-action to none and a touch swipe pans the map', async () => {
    await click('#btn-zoom-in');
    assert.match(await text('#camreadout'), /CAM 1\.30×/);
    assert.equal(await ev('getComputedStyle(document.getElementById("world")).touchAction'), 'none');
    const pt = JSON.parse(await ev(`(() => {
      const r = document.getElementById('world').getBoundingClientRect();
      for (let y = r.top + 40; y < r.bottom - 50; y += 12) for (let x = r.left + 25; x < r.right - 25; x += 12) {
        const e = document.elementFromPoint(x, y);
        if (e && (e.id === 'world' || e.id === 'bg')) return JSON.stringify({ x, y });
      }
      return JSON.stringify({ x: r.left + 80, y: r.top + r.height / 2 });
    })()`));
    const before = await ev('document.getElementById("solar").getAttribute("transform")');
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y, id: 1 }] });
    for (let i = 1; i <= 4; i++) await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pt.x, y: pt.y + i * 20, id: 1 }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(150);
    const after = await ev('document.getElementById("solar").getAttribute("transform")');
    assert.notEqual(after, before);
    assert.notEqual(after.split(' ')[1], before.split(' ')[1], 'Y translation changes after touch pan');
    await click('#btn-reset');
    assert.equal(await ev('getComputedStyle(document.getElementById("world")).touchAction'), 'pan-y');
    assert.match(await text('#camreadout'), /CAM 1\.00×/);
  });

  await test('a real touch tap on the npm planet opens its ecosystem dossier', async () => {
    await sleep(500); // RESET VIEW sets state.t=0; let the orbit redraw and the touch gesture settle (the post-pan click suppression is 350ms)
    const c = await centerOf('#planets .planet[data-eco="npm"]');
    await tapPoint(c);
    await waitFor('touch tap npm', async () => (await text('#dos-kicker')).startsWith('ECOSYSTEM DOSSIER'), 3000);
    assert.equal(await ev('document.body.classList.contains("deep")'), true);
    assert.equal(await ev('history.state.depth'), 1);
    await sleep(250);
    assert.equal(await ev('document.getElementById("tetrisModal").classList.contains("open")'), false, 'planet tap must not phantom-open TETRIS after the screen swaps');
  });

  await test('phone TETRIS: D-pad is gridded and visible; three real touch drops score', async () => {
    await click('#tetrisBtn');
    await sleep(200);
    assert.equal(await ev('document.getElementById("tetrisModal").classList.contains("open")'), true);
    assert.equal(await ev('getComputedStyle(document.querySelector(".tet-touch")).display'), 'grid');
    assert.ok(await ev('document.documentElement.scrollWidth <= 390'));
    const drop = JSON.parse(await ev(`(() => { const r = document.querySelector('[data-tet="drop"]').getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2, h: innerHeight, visible: r.top >= 0 && r.bottom <= innerHeight }); })()`));
    assert.equal(drop.visible, true, 'DROP button is inside the viewport without scrolling');
    for (let i = 0; i < 3; i++) { await tapPoint({ x: drop.x, y: drop.y }); await sleep(120); }
    await sleep(150);
    const s = await tstate();
    assert.ok(s.score > 0, 'three touch hard drops produce score');
    await click('#tetrisClose');
  });

  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });

  /* ------------------------------------------------------------------ */
  section('WORLD — keyboard planets, background click, dep tooltip');

  await openPage('world.html');
  await test('a planet is keyboard-activatable with Enter and Space', async () => {
    await ev('(() => { const g = document.querySelector("#planets .planet[data-eco=\\"npm\\"]"); g.focus(); g.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); })()');
    await waitFor('Enter opens npm', async () => (await text('#dos-kicker')) === 'ECOSYSTEM DOSSIER // NPM', 3000);
    await ev('history.back()');
    await waitFor('back to solar', isSolarView, 5000);
    await sleep(100);
    await ev('(() => { const g = document.querySelector("#planets .planet[data-eco=\\"go\\"]"); g.focus(); g.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true })); })()');
    await waitFor('Space opens go', async () => (await text('#dos-kicker')) === 'ECOSYSTEM DOSSIER // GO', 3000);
  });

  await test('clicking the solar background restores the standby dossier', async () => {
    await openPage('world.html');
    await ev('document.getElementById("dos-kicker").textContent = "tampered"; document.getElementById("bg").dispatchEvent(new MouseEvent("click", { bubbles: true }))');
    assert.equal(await text('#dos-kicker'), 'WORLD DOSSIER');
    assert.match(await text('#dos-body'), /\[ SELECT A PLANET \]/);
  });

  await test('hovering a dependency dot shows its full aria-label tooltip', async () => {
    await openPage('world.html');
    await clickPlanet('npm');
    await openReact();
    const aria = await ev('document.querySelector("#dep .dnode").getAttribute("aria-label")');
    assert.ok(aria && aria.length > 0);
    await ev('document.querySelector("#dep .dnode").dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 500, clientY: 500 }))');
    assert.equal(await ev('document.getElementById("tip").style.display'), 'block');
    assert.equal(await ev('document.getElementById("tip").textContent'), aria);
    await ev('document.getElementById("dep").dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))');
    assert.equal(await ev('document.getElementById("tip").style.display'), 'none');
  });

  /* ------------------------------------------------------------------ */
  section('TETRIS — named package pieces and build progress');

  await openPage('world.html');
  await ev('localStorage.removeItem("depsWatchWorld.tetris.v1")');
  await clickPlanet('npm');
  await openReact();

  await test('pieces are named after real direct dependencies; NEXT becomes the falling piece', async () => {
    const pool = await ev(`(() => { const w = JSON.parse(document.getElementById("world-data").textContent); const u = (w.units || []).find(x => x.slug === "react/react"); return ((u && u.direct) || []).map(d => d.n); })()`);
    assert.ok(pool.length > 5, 'react/react has a direct-dependency pool');
    await click('#tetrisBtn');
    await sleep(200);
    let s = await tstate();
    assert.ok(pool.includes(s.cur.name), 'falling piece name is from react/react deps: ' + s.cur.name);
    assert.ok(pool.includes(s.next.name), 'next piece name is from react/react deps: ' + s.next.name);
    assert.notEqual(s.cur.name, s.next.name, 'a fresh shuffle does not hand out the same name twice');
    assert.equal(await text('#tetCurName'), s.cur.name);
    assert.equal(await text('#tetNextName'), s.next.name);
    assert.equal(await text('#tetBuildPct'), '0%', 'a non-clearing drop leaves build at 0%');

    const oldNext = s.next.name;
    await key(' ');
    s = await tstate();
    assert.equal(s.lines, 0);
    assert.equal(s.cur.name, oldNext, 'the NEXT piece takes the board with its package name');
    assert.ok(pool.includes(s.cur.name));
    assert.ok(pool.includes(s.next.name));
    assert.notEqual(s.cur.name, s.next.name);
    assert.equal(await text('#tetCurName'), s.cur.name);
    assert.equal(await text('#tetNextName'), s.next.name);
    assert.equal(await text('#tetBuildPct'), '0%');

    const kept = s.cur.name;
    await click('#tetrisClose');
    await reload();
    await waitFor('history-restored project zoom animation', async () => (await text('#backbar')).startsWith('← PROJECTS ') && await ev('document.getElementById("dep").style.opacity === "1" && !window.__dwAnimating()'), 5000);
    await click('#tetrisBtn');
    await sleep(350);
    assert.equal((await tstate()).cur.name, kept, 'package name survives autosave/reload');
    assert.equal(await text('#tetCurName'), kept);

    // Saves written before named pieces existed must be upgraded on restore.
    await click('#tetrisClose');
    const legacy = await tstate();
    delete legacy.cur.name; delete legacy.next.name;
    await ev(`localStorage.setItem("depsWatchWorld.tetris.v1", ${JSON.stringify(JSON.stringify(legacy))})`);
    await reload();
    await waitFor('reloaded project zoom animation', async () => (await text('#backbar')).startsWith('← PROJECTS ') && await ev('document.getElementById("dep").style.opacity === "1" && !window.__dwAnimating()'), 5000);
    await click('#tetrisBtn');
    await sleep(300);
    const shownCur = await text('#tetCurName');
    const shownNext = await text('#tetNextName');
    assert.ok(pool.includes(shownCur), 'legacy save gets a real package name for cur: ' + shownCur);
    assert.ok(pool.includes(shownNext), 'legacy save gets a real package name for next: ' + shownNext);
    await click('#tetrisClose'); // tetrisSave writes the backfilled names into localStorage
    const upgraded = await tstate();
    assert.equal(upgraded.cur.name, shownCur);
    assert.equal(upgraded.next.name, shownNext);
  });

  await test('one cleared line moves BUILD PROGRESS 0% → 10%; it persists and RESTART zeroes it', async () => {
    await openPage('world.html');
    await ev('localStorage.removeItem("depsWatchWorld.tetris.v1")');
    await clickPlanet('npm');
    await openReact();
    await click('#tetrisBtn');
    await sleep(160);
    await click('#tetrisRestart');
    await sleep(60);
    await click('#tetrisClose');

    // Deterministic near-line: six cells of the bottom row + an I piece over
    // the remaining four columns means one hard drop clears exactly one line.
    let s = await tstate();
    const board = Array.from({ length: 20 }, () => Array(10).fill(null));
    for (let c = 0; c < 6; c++) board[19][c] = '#ff8b9c';
    s.board = board;
    s.cur = { shape: [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], colors: ['#ff8b9c','#ff607a','#ff4765','#e24a66'], name: s.cur.name };
    s.x = 6; s.y = -1; s.score = 0; s.lines = 0; s.level = 1;
    s.dropEvery = 800; s.dropIn = 0; s.paused = false; s.auto = false;
    await ev(`localStorage.setItem("depsWatchWorld.tetris.v1", ${JSON.stringify(JSON.stringify(s))})`);
    await reload();
    await click('#tetrisBtn');
    await sleep(250);

    assert.equal(await text('#tetLines'), '0');
    assert.equal(await text('#tetBuildPct'), '0%');
    assert.equal(await ev('document.getElementById("tetBuildBar").style.width'), '0%');
    assert.equal(await ev('document.getElementById("tetBuild").getAttribute("aria-valuenow")'), '0');

    await key(' ');
    assert.equal(await text('#tetLines'), '1');
    assert.equal((await tstate()).lines, 1);
    assert.equal(await text('#tetBuildPct'), '10%');
    assert.equal(await ev('document.getElementById("tetBuildBar").style.width'), '10%');
    assert.equal(await ev('document.getElementById("tetBuild").getAttribute("aria-valuenow")'), '10');
    assert.equal(await ev('document.getElementById("tetBuild").classList.contains("done")'), false);

    await click('#tetrisClose');
    await reload();
    await click('#tetrisBtn');
    await sleep(300);
    assert.equal(await text('#tetLines'), '1');
    assert.equal(await text('#tetBuildPct'), '10%');
    assert.equal(await ev('document.getElementById("tetBuildBar").style.width'), '10%');

    await click('#tetrisRestart');
    await sleep(60);
    assert.equal(await text('#tetLines'), '0');
    assert.equal(await text('#tetBuildPct'), '0%');
    assert.equal(await ev('document.getElementById("tetBuildBar").style.width'), '0%');
    assert.equal(await ev('document.getElementById("tetBuild").classList.contains("done")'), false);
    await click('#tetrisClose');
  });

  await test('BUILD PROGRESS caps at 100% and gets its done state', async () => {
    await click('#tetrisBtn');
    await sleep(200);
    let s = await tstate();
    await click('#tetrisClose');
    s.lines = 10;
    await ev(`localStorage.setItem("depsWatchWorld.tetris.v1", ${JSON.stringify(JSON.stringify(s))})`);
    await reload();
    await click('#tetrisBtn');
    await sleep(300);
    assert.equal(await text('#tetLines'), '10');
    assert.equal(await text('#tetBuildPct'), '100%');
    assert.equal(await ev('document.getElementById("tetBuildBar").style.width'), '100%');
    assert.equal(await ev('document.getElementById("tetBuild").getAttribute("aria-valuenow")'), '100');
    assert.equal(await ev('document.getElementById("tetBuild").classList.contains("done")'), true);
    await click('#tetrisClose');
  });

  /* ------------------------------------------------------------------ */
  section('TETRIS — repository switch recolors the next game');

  const TET_BLUES = ['#8eeaff', '#62d4ff', '#4bb7ff', '#6aa5ff', '#a6d8ff'];
  await openPage('world.html');
  await ev('localStorage.removeItem("depsWatchWorld.tetris.v1")');
  await clickPlanet('npm');
  await openReact();

  await test('a react/react save does not leak into prettier/prettier: theme, criticality, names and fresh-blue blocks reset', async () => {
    const reactRow = ROWS.find((r) => r.slug === 'react/react');
    await click('#tetrisBtn');
    await sleep(200);
    const first = await tstate();
    assert.equal(first.theme.key, 'project:react/react');
    assert.equal(first.theme.label, 'react/react');
    assert.equal(first.theme.holey, true);
    assert.equal(first.theme.vulnerable, reactRow.vulnerable);
    assert.equal(first.theme.critical, reactRow.critical);
    assert.equal(first.theme.high, reactRow.high);
    assert.equal(first.theme.good, reactRow.deps - reactRow.outdated);
    assert.equal(first.theme.bad, reactRow.outdated);
    assert.ok(first.theme.critical > 0 && first.theme.high > 0);
    assert.ok((await text('#tetMix')).replace(/\s+/g, ' ').includes('critical: ' + reactRow.critical));
    await key(' ');
    assert.ok((await tstate()).score > 0, 'react game has progress to lose on the switch');
    await click('#tetrisClose');

    await click('#backbar');
    await waitFor('back to npm after react', async () => (await text('#dos-kicker')) === 'ECOSYSTEM DOSSIER // NPM', 5000);
    await sleep(250);
    await setValue('#projfilter', 'prettier/prettier');
    const clicked = await ev('(() => { const r = [...document.querySelectorAll("#projlist .projrow")].find(x => x.querySelector("span").textContent === "prettier/prettier"); if (!r) return false; r.dispatchEvent(new MouseEvent("click", { bubbles: true })); return true; })()');
    assert.equal(clicked, true);
    await waitFor('prettier dossier', async () => (await text('#dos-body h2')) === 'prettier/prettier', 5000);
    await waitFor('prettier zoom animation', async () => (await text('#backbar')).startsWith('← PROJECTS ') && await ev('document.getElementById("dep").style.opacity === "1" && !window.__dwAnimating()'), 5000);
    const cleanPool = await ev('[...document.querySelectorAll("#dep .dnode")].map(n => n.getAttribute("aria-label").replace(/ — first-level dependency$/, ""))');
    const cleanRow = ROWS.find((r) => r.slug === 'prettier/prettier');
    assert.ok(cleanPool.length > 5);
    await click('#tetrisBtn');
    await sleep(300);

    const clean = await tstate();
    assert.equal(clean.theme.key, 'project:prettier/prettier');
    assert.equal(clean.theme.label, 'prettier/prettier');
    assert.equal(clean.theme.holey, false);
    assert.equal(clean.theme.vulnerable, cleanRow.vulnerable);
    assert.equal(clean.theme.critical, cleanRow.critical);
    assert.equal(clean.theme.high, cleanRow.high);
    assert.equal(clean.theme.good, cleanRow.deps - cleanRow.outdated);
    assert.equal(clean.theme.bad, cleanRow.outdated);
    assert.notEqual(clean.theme.key, first.theme.key);
    assert.equal(clean.score, 0, 'old react score is not carried into the new repository');
    assert.equal(clean.lines, 0);
    assert.equal(clean.board.flat().filter(Boolean).length, 0);
    assert.ok(cleanPool.includes(clean.cur.name), 'new repository pieces use its own package pool: ' + clean.cur.name);
    assert.ok(cleanPool.includes(clean.next.name));
    assert.match((await text('#tetMix')).replace(/\s+/g, ' '), /critical: 0 .* high: 0/);

    // A clean slice (no advisories) uses the fresh/stale share instead of holey-red.
    await key(' ');
    await key(' ');
    await key(' ');
    const after = await tstate();
    const painted = [...new Set(after.board.flat().filter(Boolean))];
    assert.ok(painted.length > 0);
    assert.ok(painted.some((c) => TET_BLUES.includes(c)), 'clean project produces fresh blue blocks: ' + painted.join(','));
    assert.ok(painted.every((c) => TET_BLUES.includes(c) || TET_REDS.includes(c)));
    assert.equal(after.theme.key, 'project:prettier/prettier');
    await click('#tetrisClose');
  });

  await test('planet level resumes the latest save even when it belongs to a project; RESTART then uses the planet theme', async () => {
    await openPage('world.html');
    await ev('localStorage.removeItem("depsWatchWorld.tetris.v1")');
    await clickPlanet('npm');
    await openReact();
    const reactPool = await ev('(() => { const w = JSON.parse(document.getElementById("world-data").textContent); const u = (w.units || []).find(x => x.slug === "react/react"); return (u.direct || []).map(d => d.n); })()');
    assert.ok(reactPool.length > 5);
    await click('#tetrisBtn');
    await sleep(200);
    await click('#tetrisRestart');
    await sleep(60);
    await key(' ');
    const saved = await tstate();
    assert.ok(saved.score > 0);
    assert.equal(saved.theme.key, 'project:react/react');
    await click('#tetrisClose');

    // Return from the project to its ecosystem (the planet section), then reload
    // to make sure the resume path and package-name pool are built from scratch.
    await click('#backbar');
    await waitFor('back to npm planet', async () => (await text('#dos-kicker')) === 'ECOSYSTEM DOSSIER // NPM', 5000);
    await sleep(250);
    await reload();
    await sleep(350);
    assert.equal(await ev('history.state.depth'), 1);
    await click('#tetrisBtn');
    await sleep(120);

    const resumed = await tstate();
    assert.equal(resumed.theme.key, 'project:react/react', 'planet-level open uses the theme saved with the latest game');
    assert.equal(resumed.theme.label, 'react/react');
    assert.equal(resumed.score, saved.score);
    assert.equal(resumed.lines, saved.lines);
    assert.deepEqual(resumed.board, saved.board);
    assert.equal(await text('#tetSubject'), 'subject: react/react');
    assert.match(await text('#tetSaveNote'), /resumed from save/);
    assert.match(await ev('document.getElementById("tetBuildPct").textContent'), /^\d+%$/);

    await key(' ');
    const continued = await tstate();
    assert.ok(reactPool.includes(continued.cur.name), 'new pieces after planet-level resume still use the saved project pool: ' + continued.cur.name);

    await click('#tetrisRestart');
    await sleep(80);
    const planetFresh = await tstate();
    assert.equal(planetFresh.theme.key, 'eco:npm');
    assert.equal(planetFresh.theme.label, 'planet npm · ' + ROWS.filter((r) => r.eco === 'npm').length + ' projects');
    assert.equal(planetFresh.score, 0);
    assert.equal(planetFresh.lines, 0);
    await click('#tetrisClose');
  });

  /* ------------------------------------------------------------------ */
  section('TETRIS — winner screen and CHECK IT ! issue');

  await openPage('world.html');
  await ev('localStorage.removeItem("depsWatchWorld.tetris.v1")');
  await clickPlanet('npm');
  await click('#tetrisBtn');
  await sleep(180);
  await click('#tetrisRestart');
  await sleep(60);
  await click('#tetrisClose');

  // lines=9 + a nearly full bottom row means one hard drop makes 10 lines / 100%.
  let winSetup = await tstate();
  const winBoard = Array.from({ length: 20 }, () => Array(10).fill(null));
  for (let c = 0; c < 6; c++) winBoard[19][c] = '#ff8b9c';
  winSetup.board = winBoard;
  winSetup.cur = { shape: [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], colors: ['#ff8b9c','#ff607a','#ff4765','#e24a66'], name: winSetup.cur.name };
  winSetup.x = 6; winSetup.y = -1; winSetup.score = 0; winSetup.lines = 9; winSetup.level = 1;
  winSetup.dropEvery = 800; winSetup.dropIn = 0; winSetup.paused = false; winSetup.auto = false; winSetup.winSeen = false;
  await ev(`localStorage.setItem("depsWatchWorld.tetris.v1", ${JSON.stringify(JSON.stringify(winSetup))})`);
  await reload();
  await sleep(300);
  await click('#tetrisBtn');
  await sleep(180);

  await test('winner screen opens on the 10th line with run stats and a prefilled CHECK IT ! issue link', async () => {
    assert.equal(await ev('document.getElementById("tetWin").classList.contains("open")'), false);
    assert.equal(await text('#tetBuildPct'), '90%');
    assert.equal(await text('#tetLines'), '9');

    await key(' ');
    const won = await tstate();
    assert.equal(won.lines, 10);
    assert.equal(won.level, 2);
    assert.equal(await text('#tetBuildPct'), '100%');
    assert.equal(await ev('document.getElementById("tetWin").classList.contains("open")'), true);
    assert.equal(await ev('document.getElementById("tetWin").getAttribute("aria-hidden")'), 'false');
    assert.equal(await text('#tetWinTitle'), 'PACKAGE BUILT!');
    assert.equal(await text('#tetWinRepo'), won.theme.label);
    assert.equal(await text('#tetWinScore'), String(won.score));
    assert.equal(await text('#tetWinLines'), '10');
    assert.equal(await text('#tetWinLevel'), '2');
    assert.equal(await ev('document.activeElement && document.activeElement.id'), 'tetWinContinue', 'CONTINUE is the default winner-screen action');
    assert.equal(await ev('document.getElementById("tetWinCheck").getAttribute("target")'), '_blank');
    assert.equal(await ev('document.getElementById("tetWinContinue").textContent'), 'CONTINUE');

    const href = await ev('document.getElementById("tetWinCheck").getAttribute("href")');
    const u = new URL(href);
    assert.equal(u.origin, 'https://github.com');
    assert.equal(u.pathname, '/webxed/deps-watch/issues/new');
    assert.equal(u.searchParams.get('template'), 'tetris-run.yml');
    assert.equal(u.searchParams.get('repository'), won.theme.label);
    assert.equal(u.searchParams.get('score'), String(won.score));
    assert.equal(u.searchParams.get('lines'), '10');
    assert.equal(u.searchParams.get('level'), '2');
    assert.match(u.searchParams.get('title'), /^TETRIS build: /);

    const form = readFileSync(path.join(ROOT, '.github', 'ISSUE_TEMPLATE', 'tetris-run.yml'), 'utf8');
    for (const id of ['repository', 'score', 'lines', 'level']) assert.match(form, new RegExp('\\bid: ' + id + '\\b'));
    assert.match(form, /Self-reported result/i);
    const scanWorkflow = readFileSync(path.join(ROOT, '.github', 'workflows', 'scan-request.yml'), 'utf8').replace(/\r\n/g, '\n');
    assert.match(scanWorkflow, /types: \[labeled, edited\]/);
    assert.doesNotMatch(scanWorkflow, /types: \[[^\]]*opened/);
    assert.match(form, /^labels: \["scan-request"\]$/m, 'winner issue template also requests the dependency scan via scan-request label');
    const scanCommand = readFileSync(path.join(ROOT, '.github', 'workflows', 'scan-command.yml'), 'utf8').replace(/\r\n/g, '\n');
    const scanBot = readFileSync(path.join(ROOT, '.github', 'workflows', 'scan-bot.yml'), 'utf8').replace(/\r\n/g, '\n');
    const botTemplate = readFileSync(path.join(ROOT, 'templates', 'deps-watch-bot.yml'), 'utf8').replace(/\r\n/g, '\n');
    assert.doesNotMatch(scanWorkflow, /author_association/, 'issue-form scans are open to any GitHub author');
    assert.match(scanCommand, /github\.event\.comment\.author_association/);
    assert.match(scanBot, /github\.event\.comment\.author_association/);
    assert.match(botTemplate, /github\.event\.comment\.author_association/);
    assert.doesNotMatch(scanWorkflow, /^concurrency:/m, 'workflow-level concurrency would cancel scans on skipped edits');
    assert.equal((scanWorkflow.match(/^    concurrency:$/gm) || []).length, 2, 'scan-request and scan jobs each gate concurrency');
    assert.equal((scanWorkflow.match(/group: scan-request-\$\{\{ github\.event\.issue\.number \}\}/g) || []).length, 2);
    assert.doesNotMatch(scanCommand, /^concurrency:/m);
    assert.match(scanCommand, /\n  command:\n[\s\S]*?\n    concurrency:\n      group: scan-command-\$\{\{ github\.event\.issue\.number \}\}\n      cancel-in-progress: true/);
    assert.doesNotMatch(botTemplate, /^concurrency:/m);
    assert.match(botTemplate, /\n  deps-watch:\n[\s\S]*?\n    concurrency:\n      group: deps-watch-bot-\$\{\{ github\.event\.issue\.number \}\}\n      cancel-in-progress: true/);
  });

  await test('winner screen freezes input; Enter (CONTINUE) starts the next package build with fresh progress and the same total score', async () => {
    const frozen = await tstate();
    await key('ArrowLeft');
    await key(' ');
    await sleep(550);
    const still = await tstate();
    assert.equal(still.x, frozen.x);
    assert.equal(still.y, frozen.y);
    assert.equal(still.score, frozen.score);
    assert.equal(still.dropIn, frozen.dropIn);
    assert.equal(await ev('document.getElementById("tetWin").classList.contains("open")'), true);

    await key('Enter');
    await sleep(80);
    assert.equal(await ev('document.getElementById("tetWin").classList.contains("open")'), false);
    assert.equal(await ev('document.getElementById("tetWin").getAttribute("aria-hidden")'), 'true');
    const next = await tstate();
    assert.ok(next.theme.key.startsWith('project:'), 'CONTINUE opens another package, not the old planet-level slice');
    assert.notEqual(next.theme.key, frozen.theme.key);
    assert.equal(next.originKey, frozen.theme.key, 'the chain remembers the slice it was started from');
    assert.equal(next.score, frozen.score, 'the total score continues into the next package build');
    assert.equal(next.lines, 0, 'BUILD PROGRESS restarts for the new package');
    assert.equal(next.totalLines, 10, 'cumulative lines keep the run level');
    assert.equal(next.level, frozen.level, 'LEVEL does not reset on CONTINUE');
    assert.equal(next.dropEvery, frozen.dropEvery, 'fall cadence follows the carried level');
    assert.equal(await text('#tetLevel'), String(frozen.level), 'the level shown above the board is preserved');
    assert.equal(next.winSeen, false);
    assert.equal(next.board.flat().filter(Boolean).length, 0);
    assert.equal(await text('#tetBuildPct'), '0%');
    assert.equal(await ev('document.getElementById("tetWin").classList.contains("open")'), false);

    const nextRow = ROWS.find((r) => r.slug === next.theme.label);
    assert.ok(nextRow && nextRow.eco === 'npm', 'the next package is another repository from the same ecosystem: ' + next.theme.label);
    assert.equal(next.theme.critical, nextRow.critical);
    assert.equal(next.theme.high, nextRow.high);
    assert.equal(next.theme.vulnerable, nextRow.vulnerable);
    assert.equal(next.theme.holey, nextRow.vulnerable > 0);
    assert.equal(await text('#tetSubject'), 'subject: ' + next.theme.label);
    assert.equal(await text('#tetCurName'), next.cur.name);
    const nextPool = await ev(`(() => { const w = JSON.parse(document.getElementById("world-data").textContent); const slug = ${JSON.stringify(next.theme.label)}; const u = (w.units || []).find(x => x.slug === slug); return u && u.direct ? u.direct.map(d => d.n) : ((w.deps || {})[slug] || []); })()`);
    assert.ok(nextPool.length > 0);
    assert.ok(nextPool.includes(next.cur.name), 'new package uses its own dependency-name pool: ' + next.cur.name);
    await waitFor('gravity resumes after CONTINUE', async () => (await tstate()).y > frozen.y, 2500);
    const beforeDrop = (await tstate()).score;
    await key(' ');
    await sleep(150);
    const afterDrop = (await tstate()).score;
    assert.ok(afterDrop > beforeDrop, `a hard drop in the next package adds to the carried total (${beforeDrop} → ${afterDrop})`);
    assert.ok(afterDrop > frozen.score, 'points keep accumulating across package builds');

    await click('#tetrisClose');
    await reload();
    await sleep(300);
    await click('#tetrisBtn');
    await sleep(180);
    const reopened = await tstate();
    assert.equal(reopened.theme.key, next.theme.key, 'the next package build survives reload from the planet view');
    assert.equal(reopened.originKey, frozen.theme.key);
    assert.equal(reopened.score, afterDrop, 'the accumulated score survives reload and resume');
    assert.equal(reopened.lines, 0);
    assert.equal(reopened.totalLines, 10, 'cumulative lines survive reload');
    assert.equal(reopened.level, frozen.level, 'LEVEL survives reload after CONTINUE');
    assert.equal(reopened.winSeen, false);
    assert.equal(await text('#tetBuildPct'), '0%');
    assert.equal(await ev('document.getElementById("tetWin").classList.contains("open")'), false);

    await click('#tetrisRestart');
    await sleep(80);
    const restarted = await tstate();
    assert.equal(restarted.theme.key, frozen.theme.key, 'RESTART returns to the theme of the world slice');
    assert.equal(restarted.score, 0, 'RESTART explicitly starts a new score');
    assert.equal(restarted.lines, 0);
    assert.equal(restarted.totalLines, 0, 'RESTART resets cumulative level progress');
    assert.equal(restarted.level, 1, 'RESTART returns to level 1');
    assert.equal(restarted.winSeen, false);
    assert.equal(await ev('document.getElementById("tetWin").classList.contains("open")'), false);
    assert.equal(await text('#tetBuildPct'), '0%');
    await click('#tetrisClose');
  });

  await test('CONTINUE from a project win opens the following package, and the chain still restores on that project', async () => {
    await openPage('world.html');
    await ev('localStorage.removeItem("depsWatchWorld.tetris.v1")');
    await clickPlanet('npm');
    await openReact();
    await click('#tetrisBtn');
    await sleep(180);
    assert.equal((await tstate()).theme.key, 'project:react/react');
    await click('#tetrisClose'); // stop the open game loop before staging the nearly-winning save

    const winSetup = await tstate();
    const winBoard = Array.from({ length: 20 }, () => Array(10).fill(null));
    for (let c = 0; c < 6; c++) winBoard[19][c] = '#ff8b9c';
    winSetup.board = winBoard;
    winSetup.cur = { shape: [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], colors: ['#ff8b9c','#ff607a','#ff4765','#e24a66'], name: winSetup.cur.name };
    winSetup.x = 6; winSetup.y = -1; winSetup.score = 0; winSetup.lines = 9; winSetup.level = 1;
    winSetup.dropEvery = 800; winSetup.dropIn = 0; winSetup.paused = false; winSetup.auto = false; winSetup.winSeen = false;
    await ev(`localStorage.setItem("depsWatchWorld.tetris.v1", ${JSON.stringify(JSON.stringify(winSetup))})`);
    await reload();
    await waitFor('reloaded react dossier', async () => (await text('#dos-body h2')) === 'react/react', 5000);
    await waitFor('reloaded react zoom', async () => (await text('#backbar')).startsWith('← PROJECTS ') && await ev('document.getElementById("dep").style.opacity === "1" && !window.__dwAnimating()'), 5000);
    await click('#tetrisBtn');
    await sleep(180);
    await key(' ');
    assert.equal(await ev('document.getElementById("tetWin").classList.contains("open")'), true);
    assert.equal(await text('#tetWinRepo'), 'react/react');

    const npmOrder = ROWS.filter((r) => r.eco === 'npm')
      .map((r) => ({ slug: r.slug, deps: r.deps, q: r.deps > 0 ? Math.max(0, Math.round(100 * (r.deps - r.outdated) / r.deps)) : 0 }))
      .sort((a, b) => b.q - a.q || b.deps - a.deps)
      .map((r) => r.slug);
    const expectedNext = npmOrder[(npmOrder.indexOf('react/react') + 1) % npmOrder.length];

    await click('#tetWinContinue');
    await sleep(80);
    const next = await tstate();
    assert.equal(next.theme.key, 'project:' + expectedNext);
    assert.equal(next.originKey, 'project:react/react', 'a project-start chain keeps react/react as its origin');
    assert.equal(next.lines, 0);
    assert.equal(next.winSeen, false);
    assert.equal(await text('#tetSubject'), 'subject: ' + expectedNext);

    await click('#tetrisClose');
    await reload();
    await waitFor('react dossier after continue reload', async () => (await text('#dos-body h2')) === 'react/react', 5000);
    await waitFor('react zoom after continue reload', async () => (await text('#backbar')).startsWith('← PROJECTS ') && await ev('document.getElementById("dep").style.opacity === "1" && !window.__dwAnimating()'), 5000);
    await click('#tetrisBtn');
    await sleep(180);
    const reopened = await tstate();
    assert.equal(reopened.theme.key, 'project:' + expectedNext, 'reload at the origin repository restores the continued package');
    assert.equal(reopened.originKey, 'project:react/react');
    assert.equal(reopened.lines, 0);
    assert.equal(await text('#tetBuildPct'), '0%');
    await click('#tetrisClose');
  });

  await test('AUTO keeps dropping after CONTINUE starts the next package', async () => {
    await openPage('world.html');
    await ev('localStorage.removeItem("depsWatchWorld.tetris.v1")');
    await clickPlanet('npm');
    await click('#tetrisBtn');
    await sleep(200);
    await click('#tetrisClose');

    const autoWin = await tstate();
    const autoBoard = Array.from({ length: 20 }, () => Array(10).fill(null));
    for (let c = 0; c < 6; c++) autoBoard[19][c] = '#ff8b9c';
    autoWin.board = autoBoard;
    autoWin.cur = { shape: [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], colors: ['#ff8b9c','#ff607a','#ff4765','#e24a66'], name: autoWin.cur.name };
    autoWin.x = 6; autoWin.y = -1; autoWin.score = 0; autoWin.lines = 9; autoWin.level = 1;
    autoWin.dropEvery = 800; autoWin.dropIn = 0; autoWin.paused = false; autoWin.auto = false; autoWin.winSeen = false;
    await ev(`localStorage.setItem("depsWatchWorld.tetris.v1", ${JSON.stringify(JSON.stringify(autoWin))})`);
    await reload();
    await sleep(300);
    await click('#tetrisBtn');
    await sleep(160);
    await key(' ');
    await waitFor('staged win for AUTO', async () => await ev('document.getElementById("tetWin").classList.contains("open")'), 2000);
    const atWin = await tstate();
    assert.equal(atWin.lines, 10);

    // Arm AUTO on the winner screen; the block is fresh, so staging the win
    // above does not depend on how long the autopilot needs to clear a row.
    await click('#tetrisAuto');
    assert.equal((await tstate()).auto, true, 'AUTO can be armed on the winner screen');
    const startY = atWin.y;
    await click('#tetWinContinue');
    await sleep(100);
    const next = await tstate();
    assert.equal(next.theme.key.startsWith('project:'), true, 'CONTINUE moved to the next package');
    assert.equal(next.lines, 0);
    assert.equal(next.auto, true, 'AUTO remains armed after CONTINUE');

    let falling = null;
    for (let az = 0; az < 15; az++) { await sleep(100); const s = await tstate(); if (s.y > startY) { falling = s; break; } }
    assert.ok(falling, 'AUTO visibly lowers the new piece after CONTINUE');
    assert.equal(falling.board.flat().filter(Boolean).length, 0, 'the piece is still falling before it locks');
    const before = next.score;
    for (let az = 0; az < 30 && (await tstate()).score <= before; az++) await sleep(200);
    const after = await tstate();
    assert.ok(after.score > before, 'AUTO scores after CONTINUE starts the next package');
    assert.ok(after.board.flat().filter(Boolean).length > 0, 'AUTO placed a piece in the next package');
    await click('#tetrisAuto');
    await click('#tetrisClose');
  });

  await test('a red project colors its dependency star, center and chips by the project tier when per-package freshness is unknown', async () => {
    await openPage('world.html');
    await clickPlanet('npm');
    const target = 'better-auth/better-auth';
    const row = ROWS.find((r) => r.slug === target);
    assert.ok(row);
    const targetQ = Math.max(0, Math.round(100 * (row.deps - row.outdated) / row.deps));
    assert.ok(targetQ < 25, 'fixture project must be red');
    const clicked = await ev(`(() => { const n = [...document.querySelectorAll('#eco .pnode')].find(x => (x.getAttribute('aria-label') || '').startsWith(${JSON.stringify(target + ' —')})); if (!n) return false; n.dispatchEvent(new MouseEvent('click', { bubbles: true })); return true; })()`);
    assert.equal(clicked, true);
    await waitFor('red project dossier', async () => (await text('#dos-kicker')).startsWith('PROJECT DOSSIER'), 5000);
    await waitFor('red project zoom animation', async () => (await text('#backbar')).startsWith('← PROJECTS ') && await ev('document.getElementById("dep").style.opacity === "1" && !window.__dwAnimating()'), 5000);
    const view = JSON.parse(await ev(`JSON.stringify({
      fills: [...new Set([...document.querySelectorAll('#dep .dnode .ddot')].map(n => n.getAttribute('fill')))],
      lines: [...new Set([...document.querySelectorAll('#dep .qthread')].map(n => n.getAttribute('stroke')))],
      chips: [...new Set([...document.querySelectorAll('#dos-body .dep-list .chip')].map(n => n.className))],
      centerStroke: (document.querySelector('#dep-home circle:nth-of-type(2)') || {}).getAttribute ? document.querySelector('#dep-home circle:nth-of-type(2)').getAttribute('stroke') : null,
      meta: (document.querySelector('#dos-body .dep-meta') || {}).textContent || '',
      nodes: document.querySelectorAll('#dep .dnode').length,
      legend: document.querySelector('.legend').textContent
    })`));
    assert.ok(view.nodes > 10, 'red project has a dependency star');
    assert.deepEqual(view.fills, ['#ff5d55'], 'every unknown per-package node inherits the red project tier');
    assert.deepEqual(view.lines, ['#ff5d55'], 'threads follow the same project-tier color');
    assert.ok(view.chips.length === 1 && /chip major/.test(view.chips[0]), 'dependency chips are red too');
    assert.equal(view.centerStroke, '#ff5d55', 'the project ring also reflects its freshness tier');
    assert.match(view.meta, /per-package freshness not reported; colours take this project's freshness tier/);
    assert.match(view.legend, /unknown packages inherit the project tier/);

    await openPage('world.html');
    await clickPlanet('npm');
    await openReact();
    const demoFills = JSON.parse(await ev('JSON.stringify([...new Set([...document.querySelectorAll("#dep .dnode .ddot")].map(n => n.getAttribute("fill")))])'));
    assert.ok(demoFills.length > 1, 'demo projects with per-package data keep their individual freshness colors');
  });

  await test('holiday planets have a restrained static snow cap and star that do not affect hit targets', async () => {
    await openPage('world.html');
    assert.equal(await count('#planets .planet'), 10);
    assert.equal(await count('#planets .planet .planet-holiday'), 10);
    assert.equal(await count('#planets .planet .holiday-snow'), 10);
    assert.equal(await count('#planets .planet .holiday-star'), 10);
    assert.equal(await ev('[...document.querySelectorAll("#planets .planet .planet-holiday")].every(g => g.getAttribute("aria-hidden") === "true" && g.getAttribute("pointer-events") === "none")'), true);
    assert.equal(await ev('[...document.querySelectorAll("#planets .planet .planet-holiday")].every(g => !g.querySelector("animate, animateTransform, animateMotion, filter, image, use"))'), true);
    assert.equal(await ev('getComputedStyle(document.querySelector("#planets .holiday-snow")).animationName === "none" && getComputedStyle(document.querySelector("#planets .holiday-star")).animationName === "none"'), true);
    assert.equal(await ev('[...document.querySelectorAll("#planets .planet")].every(g => g.firstElementChild && g.firstElementChild.tagName.toLowerCase() === "circle" && g.firstElementChild.getAttribute("fill") === "transparent")'), true, 'the transparent hit circle stays the first child');
    assert.equal(await ev('[...document.querySelectorAll("#planets .planet .holiday-star")].every(s => (s.getAttribute("fill") || "").toLowerCase() === "#ffe6a0")'), true);
  });

  console.log(`\nSummary: ${stats.passed} passed, ${stats.failed} failed`);
  if (stats.failures.length) console.log(stats.failures.join('\n'));
}

try {
  await run();
} catch (e) {
  stats.failed++;
  console.error('\nFATAL:', e && e.stack || e);
} finally {
  try { if (cdp) cdp.close(); } catch {}
  try { if (chrome) chrome.kill(); } catch {}
  await sleep(100);
  try { if (profileDir) rmSync(profileDir, { recursive: true, force: true }); } catch {}
}
if (stats.failed) { console.error(`FAILED: ${stats.failed} check(s)`); process.exitCode = 1; }
