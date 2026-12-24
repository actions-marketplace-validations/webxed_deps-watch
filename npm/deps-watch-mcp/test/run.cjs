'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { targetFor, assetName, extractTarGz, extractZip } = require('../lib/install.js');

const pkg = require('../package.json');

assert.equal(pkg.name, 'deps-watch-mcp');
assert.equal(pkg.mcpName, 'io.github.webxed/deps-watch');
assert.ok(pkg.bin && pkg.bin['deps-watch-mcp']);
assert.ok(fs.existsSync(path.join(__dirname, '..', pkg.bin['deps-watch-mcp'])));

assert.equal(targetFor('win32', 'x64', false).target, 'x86_64-pc-windows-msvc');
assert.equal(targetFor('darwin', 'arm64', false).target, 'aarch64-apple-darwin');
assert.equal(targetFor('darwin', 'x64', false).target, 'x86_64-apple-darwin');
assert.equal(targetFor('linux', 'x64', true).target, 'x86_64-unknown-linux-gnu');
assert.equal(targetFor('linux', 'x64', false).target, 'x86_64-unknown-linux-musl');
assert.equal(targetFor('linux', 'arm64', true).target, 'aarch64-unknown-linux-gnu');
assert.equal(targetFor('linux', 'arm64', false), null);
assert.equal(targetFor('win32', 'arm64', false), null);
assert.equal(
  assetName('1.131.0', targetFor('win32', 'x64', false)),
  'deps-watch-v1.131.0-x86_64-pc-windows-msvc.zip',
);

function tarEntry(name, data) {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf8');
  header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header[156] = 48; // '0' = regular file
  const padded = Buffer.alloc(Math.ceil(data.length / 512) * 512);
  data.copy(padded);
  return Buffer.concat([header, padded]);
}

const tarball = zlib.gzipSync(
  Buffer.concat([
    tarEntry('deps-watch-v9.9.9-x86_64-unknown-linux-gnu/README.md', Buffer.from('readme')),
    tarEntry('deps-watch-v9.9.9-x86_64-unknown-linux-gnu/deps-watch', Buffer.from('binary-from-tar')),
    Buffer.alloc(1024),
  ]),
);
assert.equal(extractTarGz(tarball, 'deps-watch').toString(), 'binary-from-tar');

function storedZip(name, data) {
  const nameBuf = Buffer.from(name, 'utf8');
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6);
  local.writeUInt16LE(0, 8);
  local.writeUInt32LE(0, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0, 10);
  central.writeUInt32LE(0, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(0, 42);
  const body = Buffer.concat([local, nameBuf, data]);
  const centralBody = Buffer.concat([central, nameBuf]);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralBody.length, 12);
  eocd.writeUInt32LE(body.length, 16);
  return Buffer.concat([body, centralBody, eocd]);
}

assert.equal(
  extractZip(
    storedZip('deps-watch-v9.9.9-x86_64-pc-windows-msvc/deps-watch.exe', Buffer.from('binary-from-zip')),
    'deps-watch.exe',
  ).toString(),
  'binary-from-zip',
);

console.log('deps-watch-mcp: package/lib checks passed');
