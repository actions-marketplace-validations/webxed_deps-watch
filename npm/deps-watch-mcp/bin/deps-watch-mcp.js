#!/usr/bin/env node
'use strict';

/**
 * stdio launcher for the deps-watch MCP server.
 *
 * With no arguments it runs `deps-watch mcp`; other arguments are passed to
 * deps-watch unchanged (handy for `deps-watch-mcp --version`).
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const binary = path.join(
  path.resolve(__dirname, '..'),
  'vendor',
  process.platform === 'win32' ? 'deps-watch.exe' : 'deps-watch',
);

if (!fs.existsSync(binary)) {
  console.error(
    'deps-watch-mcp: the deps-watch binary is missing from vendor/.\n' +
      'Reinstall the package (its postinstall step downloads the binary), or run:\n' +
      '  cargo install deps-watch --locked\n' +
      '  deps-watch mcp',
  );
  process.exit(1);
}

const args = process.argv.length > 2 ? process.argv.slice(2) : ['mcp'];
const child = spawn(binary, args, { stdio: 'inherit' });

child.on('error', (error) => {
  console.error(`deps-watch-mcp: cannot start ${binary}: ${error.message}`);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) {
    // Re-raise so the parent's exit status matches the child's termination.
    process.kill(process.pid, signal);
    return;
  }
  process.exitCode = code === null ? 1 : code;
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    if (!child.killed) child.kill(signal);
  });
}
