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

const json = JSON.stringify(world).replace(/</g, '\\u003c');
if (!template.includes('__WORLD_DATA__')) {
  throw new Error('world-template.html is missing the __WORLD_DATA__ placeholder');
}
const html = template.replace('__WORLD_DATA__', () => json);

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'world.html'), html, 'utf8');
console.log(`world: ${world.stats.ecosystems || world.ecosystems.length} planets, ${world.stats.units} units, ${world.stats.links} shared links, ${world.stats.greenUnits} fresh / ${world.stats.redUnits} stale -> ${join(OUT, 'world.html')} (${html.length} bytes)`);
