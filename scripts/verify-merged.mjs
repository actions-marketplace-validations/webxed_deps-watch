#!/usr/bin/env node
/**
 * Confirms that a merged fix actually removed the advisory it targeted.
 *
 *   node scripts/verify-merged.mjs [--force]
 *
 * For every entry in portfolio-links.json with status "merged" and a `verify`
 * spec ({packages, advisories}), it downloads the repository HEAD, scans it and
 * checks that none of those advisories still appear for those packages.
 * On success it records `verifiedAt` and `verifiedNote` in the links file.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LINKS = join(ROOT, 'portfolio-links.json');
const BIN = process.env.DEPS_WATCH_BIN ?? 'deps-watch';
const FORCE = process.argv.includes('--force');

const links = JSON.parse(readFileSync(LINKS, 'utf8'));
const work = mkdtempSync(join(tmpdir(), 'deps-watch-verify-'));

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });

const scan = (slug) => {
  const dir = join(work, slug.replace('/', '__'));
  mkdirSync(dir, { recursive: true });
  run('curl', ['-sSL', '--max-time', '900', '-o', `${dir}.tgz`, `https://codeload.github.com/${slug}/tar.gz/HEAD`], { stdio: 'ignore' });
  run('tar', ['-xzf', `${dir}.tgz`, '-C', dir, '--strip-components=1'], { stdio: 'ignore' });
  const raw = run(BIN, [dir, '--json', '--security', '--timeout', '20', '--max-time', '900'], { stdio: ['ignore', 'pipe', 'ignore'] });
  return JSON.parse(raw);
};

let checked = 0;
let verified = 0;
for (const [slug, link] of Object.entries(links)) {
  if (link.status !== 'merged' || !link.verify) continue;
  if (link.verifiedAt && !FORCE) continue;
  checked += 1;
  const { packages = [], advisories = [] } = link.verify;
  let report;
  try {
    report = scan(slug);
  } catch (error) {
    link.verifiedNote = `scan failed: ${String(error.message).slice(0, 120)}`;
    console.log(`${slug}: scan failed`);
    continue;
  }
  const remaining = [];
  for (const finding of report.security ?? []) {
    if (!packages.includes(finding.name)) continue;
    for (const vuln of finding.vulns ?? []) {
      if (advisories.includes(vuln.id)) remaining.push(`${finding.name} ${vuln.id}`);
    }
  }
  link.verifiedAt = new Date().toISOString().slice(0, 16) + 'Z';
  if (remaining.length) {
    link.verifiedNote = `still present: ${remaining.join(', ')}`;
    console.log(`${slug}: still vulnerable — ${link.verifiedNote}`);
  } else {
    verified += 1;
    link.verifiedNote = `rescan at HEAD: no ${advisories.join(', ')} on ${packages.join(', ')}`;
    console.log(`${slug}: verified — ${link.verifiedNote}`);
  }
}

writeFileSync(LINKS, JSON.stringify(links, null, 2) + '\n');
rmSync(work, { recursive: true, force: true });
console.log(`verify-merged: checked ${checked}, verified ${verified}`);
