#!/usr/bin/env node
/**
 * Builds dashboard/site/world.html from dashboard/world-data.json and
 * scripts/world-template.html — the rotating "deps-watch world" star chart.
 *
 *   node scripts/build-world.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const OUT = join(ROOT, 'dashboard', 'site');

const world = JSON.parse(readFileSync(join(ROOT, 'dashboard', 'world-data.json'), 'utf8'));
const template = readFileSync(join(HERE, 'world-template.html'), 'utf8');

// The full board list (953 rows) is embedded as compact arrays:
// [slug, eco, deps, outdated, vulnerable, critical, high, risk, stars, scannedAt]
const site = JSON.parse(readFileSync(join(OUT, 'data.json'), 'utf8'));
const FIELDS = ['slug', 'eco', 'deps', 'outdated', 'vulnerable', 'critical', 'high', 'risk', 'stars', 'scannedAt'];
const projects = site.rows.map((r) => FIELDS.map((k) => (r[k] === null || r[k] === undefined ? '' : r[k])));
// first-level dependency names harvested once from GitHub Dependency Graph SBOMs
let depMap = {};
try { depMap = JSON.parse(readFileSync(join(ROOT, 'dashboard', 'world-deps.json'), 'utf8')).deps || {}; } catch (e) { console.warn('world-deps.json not present: dependency stars will be empty'); }
const payload = Object.assign({}, world, { generated: site.generated || new Date().toISOString(), projects, deps: depMap });

const json = JSON.stringify(payload).replace(/</g, '\\u003c');
if (!template.includes('__WORLD_DATA__')) {
  throw new Error('world-template.html is missing the __WORLD_DATA__ placeholder');
}
const html = template.replace('__WORLD_DATA__', () => json);

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'world.html'), html, 'utf8');
console.log(`world: ${projects.length} projects from the board data + ${world.units.length} demo details -> ${join(OUT, 'world.html')} (${html.length} bytes)`);
