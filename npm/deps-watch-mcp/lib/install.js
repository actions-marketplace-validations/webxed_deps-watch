'use strict';

/**
 * Download and unpack the deps-watch binary for this platform.
 *
 * The npm package carries no binary itself: it fetches the archive attached to
 * the matching GitHub release, checks its SHA-256 against checksums.json
 * (generated at publish time from the release assets), extracts the
 * executable, and places it in ./vendor.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const RELEASES = 'https://github.com/webxed/deps-watch/releases/download';

const TARGETS = {
  'win32-x64': { target: 'x86_64-pc-windows-msvc', archive: 'zip', binary: 'deps-watch.exe' },
  'darwin-x64': { target: 'x86_64-apple-darwin', archive: 'tar.gz', binary: 'deps-watch' },
  'darwin-arm64': { target: 'aarch64-apple-darwin', archive: 'tar.gz', binary: 'deps-watch' },
  'linux-x64-gnu': { target: 'x86_64-unknown-linux-gnu', archive: 'tar.gz', binary: 'deps-watch' },
  'linux-x64-musl': { target: 'x86_64-unknown-linux-musl', archive: 'tar.gz', binary: 'deps-watch' },
  'linux-arm64-gnu': { target: 'aarch64-unknown-linux-gnu', archive: 'tar.gz', binary: 'deps-watch' },
};

const ALL_TARGETS = Object.values(TARGETS);

/** @returns {{target: string, archive: 'tar.gz'|'zip', binary: string}|null} */
function targetFor(platform = process.platform, arch = process.arch, glibc = detectGlibc()) {
  if (platform === 'linux') {
    return TARGETS[`linux-${arch}-${glibc ? 'gnu' : 'musl'}`] || null;
  }
  return TARGETS[`${platform}-${arch}`] || null;
}

function detectGlibc() {
  try {
    if (process.platform !== 'linux') return true;
    const report = typeof process.report?.getReport === 'function' ? process.report.getReport() : null;
    return Boolean(report?.header?.glibcVersionRuntime);
  } catch {
    return false;
  }
}

function assetName(version, info) {
  return `deps-watch-v${version}-${info.target}.${info.archive}`;
}

function basename(name) {
  return name.split(/[\\/]/).pop();
}

/** Extract the member called `wanted` from a .tar.gz buffer. */
function extractTarGz(archive, wanted) {
  const tar = zlib.gunzipSync(archive);
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const name = header.subarray(0, 100).toString('utf8').split('\0')[0];
    const prefix = header.subarray(345, 500).toString('utf8').split('\0')[0];
    const fullName = prefix ? `${prefix}/${name}` : name;
    const sizeText = header.subarray(124, 136).toString('latin1').replace(/\0/g, '').trim();
    const size = sizeText ? parseInt(sizeText, 8) : 0;
    if (!Number.isFinite(size) || size < 0) throw new Error(`invalid tar entry size for ${fullName}`);
    const type = String.fromCharCode(header[156] || 48);
    const dataStart = offset + 512;
    if ((type === '0' || type === '\0') && basename(fullName) === wanted) {
      return Buffer.from(tar.subarray(dataStart, dataStart + size));
    }
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  throw new Error(`tar archive does not contain ${wanted}`);
}

/** Extract the member called `wanted` from a .zip buffer (stored or deflated). */
function extractZip(archive, wanted) {
  let eocd = -1;
  const floor = Math.max(0, archive.length - 22 - 0xffff);
  for (let i = archive.length - 22; i >= floor; i -= 1) {
    if (archive.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip archive (no end-of-central-directory record)');
  const entries = archive.readUInt16LE(eocd + 10);
  let pointer = archive.readUInt32LE(eocd + 16);
  for (let n = 0; n < entries; n += 1) {
    if (archive.readUInt32LE(pointer) !== 0x02014b50) throw new Error('invalid zip central directory');
    const method = archive.readUInt16LE(pointer + 10);
    const compressedSize = archive.readUInt32LE(pointer + 20);
    const nameLength = archive.readUInt16LE(pointer + 28);
    const extraLength = archive.readUInt16LE(pointer + 30);
    const commentLength = archive.readUInt16LE(pointer + 32);
    const name = archive.subarray(pointer + 46, pointer + 46 + nameLength).toString('utf8');
    const entryEnd = pointer + 46 + nameLength + extraLength + commentLength;
    if (basename(name) === wanted) {
      const localOffset = archive.readUInt32LE(pointer + 42);
      if (archive.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('invalid zip local header');
      const localNameLength = archive.readUInt16LE(localOffset + 26);
      const localExtraLength = archive.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = archive.subarray(dataStart, dataStart + compressedSize);
      if (method === 0) return Buffer.from(compressed);
      if (method === 8) return zlib.inflateRawSync(compressed);
      throw new Error(`unsupported zip compression method ${method} for ${wanted}`);
    }
    pointer = entryEnd;
  }
  throw new Error(`zip archive does not contain ${wanted}`);
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Download and install the binary for the current platform.
 *
 * @param {{packageDir: string, version: string, log?: (message: string) => void}} options
 */
async function install({ packageDir, version, log = (message) => console.log(message) }) {
  const info = targetFor();
  if (!info) {
    throw new Error(
      `no prebuilt deps-watch binary for ${process.platform}/${process.arch}` +
        (process.platform === 'linux' ? ' (musl arm64 is not published)' : '') +
        '. Install it with "cargo install deps-watch --locked" and run "deps-watch mcp".',
    );
  }

  const checksumsPath = path.join(packageDir, 'checksums.json');
  let checksums;
  try {
    checksums = JSON.parse(fs.readFileSync(checksumsPath, 'utf8'));
  } catch (error) {
    throw new Error(`cannot read checksums.json: ${error.message}`);
  }
  if (checksums.version !== version) {
    throw new Error(`checksums.json is for ${checksums.version}, not ${version}`);
  }
  const asset = assetName(version, info);
  const expected = checksums.files?.[asset];
  if (!expected) throw new Error(`checksums.json has no entry for ${asset}`);

  const url = `${RELEASES}/v${version}/${asset}`;
  log(`deps-watch-mcp: downloading ${asset}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`download failed: ${response.status} ${response.statusText} (${url})`);
  const archive = Buffer.from(await response.arrayBuffer());
  const actual = sha256(archive);
  if (actual !== expected) {
    throw new Error(`SHA-256 mismatch for ${asset}: expected ${expected}, got ${actual}`);
  }

  const binary = info.archive === 'zip' ? extractZip(archive, info.binary) : extractTarGz(archive, info.binary);
  const vendor = path.join(packageDir, 'vendor');
  fs.rmSync(vendor, { recursive: true, force: true });
  fs.mkdirSync(vendor, { recursive: true });
  const destination = path.join(vendor, info.binary);
  fs.writeFileSync(destination, binary);
  if (process.platform !== 'win32') fs.chmodSync(destination, 0o755);
  log(`deps-watch-mcp: installed deps-watch ${version} (${info.target})`);
  return destination;
}

module.exports = {
  RELEASES,
  ALL_TARGETS,
  targetFor,
  detectGlibc,
  assetName,
  extractTarGz,
  extractZip,
  sha256,
  install,
};
