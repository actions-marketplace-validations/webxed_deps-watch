#!/usr/bin/env node
/**
 * Prepare npm/deps-watch-mcp for publishing: checks that its version and
 * mcpName match the crate / server.json and writes checksums.json from the
 * GitHub release assets for that version.
 *
 * Used by .github/workflows/npm.yml after the release workflow finishes.
 * Set GITHUB_TOKEN to avoid GitHub API rate limits.
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG_DIR = path.join(ROOT, 'npm', 'deps-watch-mcp');
const { ALL_TARGETS } = require(path.join(PKG_DIR, 'lib', 'install.js'));
const pkg = JSON.parse(readFileSync(path.join(PKG_DIR, 'package.json'), 'utf8'));
const server = JSON.parse(readFileSync(path.join(ROOT, 'server.json'), 'utf8'));

const cargo = readFileSync(path.join(ROOT, 'Cargo.toml'), 'utf8');
const version = /^version\s*=\s*"([^"]+)"/m.exec(cargo)?.[1];
if (!version) throw new Error('Cargo.toml: no version found');
if (pkg.version !== version) throw new Error(`package.json version ${pkg.version} != Cargo.toml ${version}`);
if (pkg.mcpName !== server.name) throw new Error(`package.json mcpName ${pkg.mcpName} != server.json name ${server.name}`);
if (!Array.isArray(server.packages) || !server.packages.some((p) => p.registryType === 'npm' && p.identifier === pkg.name && p.version === version)) {
  throw new Error(`server.json has no npm package ${pkg.name}@${version}`);
}

const tag = `v${version}`;
const headers = { 'User-Agent': 'deps-watch-npm-prepare', Accept: 'application/vnd.github+json' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

const releaseResponse = await fetch(`https://api.github.com/repos/webxed/deps-watch/releases/tags/${encodeURIComponent(tag)}`, { headers });
if (!releaseResponse.ok) throw new Error(`cannot read release ${tag}: HTTP ${releaseResponse.status}`);
const release = await releaseResponse.json();
const assets = new Map((release.assets || []).map((asset) => [asset.name, asset]));

const files = {};
for (const info of ALL_TARGETS) {
  const assetName = `deps-watch-v${version}-${info.target}.${info.archive}`;
  const asset = assets.get(assetName);
  if (!asset) throw new Error(`release ${tag} has no asset ${assetName}`);
  const response = await fetch(asset.browser_download_url, { headers: { 'User-Agent': 'deps-watch-npm-prepare' } });
  if (!response.ok) throw new Error(`cannot download ${assetName}: HTTP ${response.status}`);
  const body = Buffer.from(await response.arrayBuffer());
  if (asset.size && body.length !== asset.size) throw new Error(`${assetName}: expected ${asset.size} bytes, got ${body.length}`);
  files[assetName] = createHash('sha256').update(body).digest('hex');
  console.log(`${assetName}  ${files[assetName]}`);
}

writeFileSync(path.join(PKG_DIR, 'checksums.json'), JSON.stringify({ version, files }, null, 2) + '\n', 'utf8');
console.log(`wrote ${path.relative(ROOT, path.join(PKG_DIR, 'checksums.json'))} for ${version}`);
