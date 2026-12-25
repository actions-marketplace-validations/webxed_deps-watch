#!/usr/bin/env node
/**
 * Confirms that a merged fix actually removed the advisory it targeted.
 *
 *   node scripts/verify-merged.mjs [--force] [--slug owner/repo]
 *
 * For every entry in portfolio-links.json with status "merged" and a `verify`
 * spec ({packages, advisories}), it downloads the repository HEAD and the
 * commit the PR started from, scans the baseline into prev.json and asks
 * `deps-watch verify <HEAD> --against prev.json --expect-closed ID...`. Every
 * expected advisory must be present in the baseline and gone at HEAD.
 * On success it records `verifiedAt` and `verifiedNote` in the links file, plus
 * `beforeFix` counts from the baseline scan (when absent) for the was/now display.
 *
 * Set GH_TOKEN (or GITHUB_TOKEN) to lift the GitHub API rate limit.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LINKS = join(ROOT, 'portfolio-links.json');
const BIN = process.env.DEPS_WATCH_BIN ?? 'deps-watch';
const FORCE = process.argv.includes('--force');
const ONLY_SLUG = (() => {
  const i = process.argv.indexOf('--slug');
  return i >= 0 ? process.argv[i + 1] : null;
})();
const TOKEN = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? '';
const now = () => new Date().toISOString().slice(0, 16) + 'Z';

const links = JSON.parse(readFileSync(LINKS, 'utf8'));
const work = mkdtempSync(join(tmpdir(), 'deps-watch-verify-'));

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
// External tools (curl, tar, deps-watch) prefer forward slashes on Windows too.
const forward = (p) => p.split('\\').join('/');

const apiGet = async (path) => {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'deps-watch-verify-merged',
      ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
    },
  });
  if (!response.ok) throw new Error(`GitHub API ${path}: HTTP ${response.status}`);
  return response.json();
};

// The commit the PR started from: the parent of its first commit. If GitHub
// no longer lists the PR commits, fall back to the first parent of the merge
// commit (right for merge and squash merges).
const baselineCandidates = async (slug, pr) => {
  const shas = [];
  const add = (sha) => {
    if (sha && !shas.includes(sha)) shas.push(sha);
  };
  if (!pr) return shas;
  try {
    const commits = await apiGet(`/repos/${slug}/pulls/${pr}/commits?per_page=100`);
    if (Array.isArray(commits) && commits.length) add(commits[0]?.parents?.[0]?.sha);
  } catch {
    // fall through to the merge commit
  }
  if (!shas.length) {
    try {
      const pull = await apiGet(`/repos/${slug}/pulls/${pr}`);
      if (pull?.merge_commit_sha) {
        const commit = await apiGet(`/repos/${slug}/commits/${pull.merge_commit_sha}`);
        add(commit?.parents?.[0]?.sha);
      }
    } catch {
      // reported as an empty candidate list
    }
  }
  return shas;
};

const fetchTarball = (slug, ref, dir) => {
  const parent = dirname(dir);
  const name = basename(dir);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const archive = `${dir}.tgz`;
  run('curl', ['-sSL', '--fail', '--max-time', '900', '-o', `${name}.tgz`, `https://codeload.github.com/${slug}/tar.gz/${ref}`], { stdio: 'ignore', cwd: parent });
  run('tar', ['-xzf', `${name}.tgz`, '-C', name, '--strip-components=1'], { stdio: 'ignore', cwd: parent });
  rmSync(archive, { force: true });
};

const scanTo = (dir, reportFile) => {
  const raw = run(
    BIN,
    [forward(dir), '--json', '--security', '--transitive', '--scope', 'all', '--timeout', '20', '--max-time', '900'],
    { stdio: ['ignore', 'pipe', 'ignore'] }
  );
  const report = JSON.parse(raw);
  writeFileSync(reportFile, raw, 'utf8');
  return report;
};

// Same counting rules as portfolio-scan.mjs so the board's before value is comparable.
const countsFromReport = (report) => ({
  deps: report.total ?? 0,
  outdated: (report.outdated ?? []).filter((o) => o.dev !== true).length,
  vulnerable: report.security_summary?.vulnerable ?? 0,
  critical: (report.security ?? []).flatMap((e) => e.vulns ?? []).filter((v) => /crit/i.test(String(v.severity))).length,
  high: (report.security ?? []).flatMap((e) => e.vulns ?? []).filter((v) => /high/i.test(String(v.severity))).length,
});

const verifyAt = (dir, baselineFile, advisories) => {
  const result = spawnSync(
    BIN,
    ['verify', forward(dir), '--against', forward(baselineFile), '--expect-closed', advisories.join(','), '--transitive', '--json', '--timeout', '20', '--max-time', '900'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], timeout: 1500000 }
  );
  let outcome = null;
  try {
    outcome = JSON.parse(result.stdout);
  } catch {
    // verify exited before printing JSON (usage or report error)
  }
  return { status: result.status, outcome, error: result.error, stderr: (result.stderr ?? '').trim() };
};

const prettify = (slug) => slug.replace(/[^a-zA-Z0-9._-]+/g, '__');

let checked = 0;
let verified = 0;

for (const [slug, link] of Object.entries(links)) {
  if (link.status !== 'merged' || !link.verify) continue;
  if (ONLY_SLUG && slug !== ONLY_SLUG) continue;
  if (link.verifiedAt && !FORCE) continue;
  const { advisories = [] } = link.verify;
  if (!advisories.length) continue;
  checked += 1;

  const key = prettify(slug);
  const baselineShas = await baselineCandidates(slug, link.pr);
  if (!baselineShas.length) {
    link.verifiedNote = `baseline commit not found for PR #${link.pr ?? '?'}`;
    console.log(`${slug}: ${link.verifiedNote}`);
    continue;
  }

  const headDir = join(work, `${key}-head`);
  try {
    fetchTarball(slug, 'HEAD', headDir);
  } catch (error) {
    link.verifiedNote = `scan failed: ${String(error.message).slice(0, 120)}`;
    console.log(`${slug}: ${link.verifiedNote}`);
    continue;
  }

  let verdict = null;
  let lastFailure = null;
  let baselineStats = null;
  for (const sha of baselineShas) {
    const baseDir = join(work, `${key}-base-${sha.slice(0, 8)}`);
    const baselineFile = join(work, `${key}-${sha.slice(0, 8)}.prev.json`);
    try {
      fetchTarball(slug, sha, baseDir);
      baselineStats = countsFromReport(scanTo(baseDir, baselineFile));
    } catch (error) {
      lastFailure = `baseline scan failed: ${String(error.message).slice(0, 120)}`;
      continue;
    } finally {
      rmSync(baseDir, { recursive: true, force: true });
    }
    const result = verifyAt(headDir, baselineFile, advisories);
    rmSync(baselineFile, { force: true });
    if (!result.outcome) {
      lastFailure = `verify failed (exit ${result.status}): ${(result.stderr || String(result.error?.message ?? '')).slice(0, 140)}`;
      verdict = result;
      break;
    }
    if (result.outcome.missing_from_baseline?.length && sha !== baselineShas[baselineShas.length - 1]) {
      lastFailure = `not in baseline ${sha.slice(0, 8)}: ${result.outcome.missing_from_baseline.join(', ')}`;
      continue;
    }
    verdict = result;
    break;
  }
  rmSync(headDir, { recursive: true, force: true });

  if (!verdict || !verdict.outcome) {
    link.verifiedNote = lastFailure ?? 'verify failed';
    console.log(`${slug}: ${link.verifiedNote}`);
    continue;
  }

  const outcome = verdict.outcome;
  if (outcome.ok) {
    const closed = outcome.closed.map((c) => c.id).join(', ');
    const origins = [...new Set(outcome.closed.flatMap((c) => c.baseline_packages ?? []))].join(', ');
    link.verifiedAt = now();
    if (!link.beforeFix && baselineStats) link.beforeFix = { ...baselineStats, scannedAt: now() };
    link.verifiedNote = `deps-watch verify at HEAD: ${closed} closed${origins ? ` (was ${origins})` : ''}`;
    verified += 1;
    console.log(`${slug}: verified — ${link.verifiedNote}`);
  } else {
    delete link.verifiedAt;
    const parts = [];
    if (outcome.still_open?.length) {
      parts.push(`still open: ${outcome.still_open.map((o) => `${o.id} (${(o.packages ?? []).join(', ')})`).join(', ')}`);
    }
    if (outcome.missing_from_baseline?.length) {
      parts.push(`not in baseline: ${outcome.missing_from_baseline.join(', ')}`);
    }
    if (outcome.scan_complete === false) {
      parts.push(`incomplete scan (errors=${outcome.security_errors ?? '?'}, timed_out=${outcome.timed_out === true})`);
    }
    link.verifiedNote = parts.join('; ') || `verify failed (exit ${verdict.status})`;
    console.log(`${slug}: not verified — ${link.verifiedNote}`);
  }
}

writeFileSync(LINKS, JSON.stringify(links, null, 2) + '\n');
rmSync(work, { recursive: true, force: true });
console.log(`verify-merged: checked ${checked}, verified ${verified}`);
