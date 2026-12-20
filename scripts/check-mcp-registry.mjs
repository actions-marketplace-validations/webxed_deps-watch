#!/usr/bin/env node
/**
 * Checks that the MCP Registry metadata still matches the crate:
 * the version in server.json equals Cargo.toml, both the cargo and npm
 * packages are described, the npm wrapper's manifest is consistent, and
 * README carries a visible `mcp-name` marker (crates.io strips HTML comments).
 *
 * Runs in CI; it is a one-line edit on release.
 */
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const errors = [];

const cargo = readFileSync(`${root}/Cargo.toml`, 'utf8');
const version = /^version\s*=\s*"([^"]+)"/m.exec(cargo)?.[1];
if (!version) errors.push('Cargo.toml: no version found');

let server;
try {
  server = JSON.parse(readFileSync(`${root}/server.json`, 'utf8'));
} catch (error) {
  errors.push(`server.json: ${error.message}`);
}

if (server) {
  if (server.name !== 'io.github.webxed/deps-watch') errors.push(`server.json: name = ${server.name}`);
  if (typeof server.description !== 'string' || server.description.length === 0) errors.push('server.json: no description');
  else if (server.description.length > 100) errors.push(`server.json: description is ${server.description.length} chars, the registry accepts <= 100`);
  if (typeof server.title === 'string' && server.title.length > 100) errors.push(`server.json: title is ${server.title.length} chars, <= 100`);
  if (server.version !== version) errors.push(`server.json: version ${server.version} != Cargo.toml ${version}`);
  const packages = Array.isArray(server.packages) ? server.packages : [];
  for (const pkg of packages) {
    if (pkg.version !== version) errors.push(`server.json: ${pkg.registryType} package version ${pkg.version} != ${version}`);
    if (pkg.transport?.type !== 'stdio') errors.push(`server.json: ${pkg.registryType} transport must be stdio`);
  }

  const cargoPkg = packages.find((pkg) => pkg.registryType === 'cargo');
  if (!cargoPkg) errors.push('server.json: no cargo package');
  else {
    if (cargoPkg.identifier !== 'deps-watch') errors.push(`server.json: cargo identifier = ${cargoPkg.identifier}`);
  }

  // Zed's MCP registry browser currently installs only stdio npm packages
  // with a pinned semver version and no runtime/package arguments or env.
  const npmPkg = packages.find((pkg) => pkg.registryType === 'npm');
  if (!npmPkg) errors.push('server.json: no npm package');
  else {
    if (npmPkg.identifier !== 'deps-watch-mcp') errors.push(`server.json: npm identifier = ${npmPkg.identifier}`);
    if (!/^\d+\.\d+\.\d+$/.test(npmPkg.version || '')) errors.push(`server.json: npm version ${npmPkg.version} is not semver`);
    for (const field of ['runtimeArguments', 'packageArguments', 'environmentVariables', 'fileSha256']) {
      if (npmPkg[field] !== undefined) errors.push(`server.json: npm package has ${field}, which Zed's registry install rejects`);
    }
    if (npmPkg.runtimeHint !== undefined && npmPkg.runtimeHint !== 'npx') errors.push(`server.json: npm runtimeHint must be absent or npx`);
    if (npmPkg.registryBaseUrl !== undefined && !['https://registry.npmjs.org', 'https://registry.npmjs.org/'].includes(npmPkg.registryBaseUrl)) {
      errors.push(`server.json: npm registryBaseUrl = ${npmPkg.registryBaseUrl}`);
    }
  }

  if (server.repository?.url !== 'https://github.com/webxed/deps-watch') errors.push('server.json: repository.url');

  let npmManifest;
  try {
    npmManifest = JSON.parse(readFileSync(`${root}/npm/deps-watch-mcp/package.json`, 'utf8'));
  } catch (error) {
    errors.push(`npm/deps-watch-mcp/package.json: ${error.message}`);
  }
  if (npmManifest) {
    if (npmManifest.name !== 'deps-watch-mcp') errors.push(`npm package name = ${npmManifest.name}`);
    if (npmManifest.version !== version) errors.push(`npm package version ${npmManifest.version} != ${version}`);
    if (npmManifest.mcpName !== server.name) errors.push(`npm package mcpName ${npmManifest.mcpName} != ${server.name}`);
    if (!npmManifest.bin || Object.keys(npmManifest.bin).length !== 1) errors.push('npm package must expose exactly one bin');
    if (!(npmManifest.files || []).includes('checksums.json')) errors.push('npm package files must include checksums.json');
  }
}

const readme = readFileSync(`${root}/README.md`, 'utf8');
const visible = readme
  .split('\n')
  .some((line) => /mcp-name:\s*io\.github\.webxed\/deps-watch/.test(line) && !line.trimStart().startsWith('<!--'));
if (!visible) {
  errors.push('README.md: no visible "mcp-name: io.github.webxed/deps-watch" line (crates.io strips hidden HTML comments)');
}

if (errors.length) {
  console.error('MCP Registry metadata is out of sync:');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(`MCP Registry metadata ok: io.github.webxed/deps-watch ${version} (cargo + npm, stdio)`);
