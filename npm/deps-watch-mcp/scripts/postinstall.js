'use strict';

const path = require('node:path');
const { install } = require('../lib/install.js');
const { version } = require('../package.json');

const packageDir = path.resolve(__dirname, '..');

install({ packageDir, version }).catch((error) => {
  console.error(`deps-watch-mcp: ${error && error.message ? error.message : error}`);
  console.error(
    'deps-watch-mcp: the binary was not installed. You can still install it with ' +
      '"cargo install deps-watch --locked" and run "deps-watch mcp".',
  );
  process.exitCode = 1;
});
