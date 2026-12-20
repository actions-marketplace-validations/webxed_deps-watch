# deps-watch-mcp

MCP server for [deps-watch](https://github.com/webxed/deps-watch): dependency
audit for 9 ecosystems — outdated versions, advisories, licenses and upgrade
plans.

Installing this package downloads the `deps-watch` binary for the current
platform from the matching [GitHub release](https://github.com/webxed/deps-watch/releases).
The only executable is a thin stdio wrapper; running it without arguments
starts `deps-watch mcp`.

```json
{
  "context_servers": {
    "deps-watch": {
      "command": "npx",
      "args": ["-y", "deps-watch-mcp"]
    }
  }
}
```

Or, in Zed: **Settings → AI → MCP Servers → Add Server → Browse MCP Registry**,
search for `deps-watch`.

License: MIT. Source and docs: <https://github.com/webxed/deps-watch>.
