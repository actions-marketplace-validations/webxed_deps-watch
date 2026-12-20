# MCP server and agent skill

Part of the [deps-watch README](../README.md).

## MCP

`deps-watch mcp` speaks JSON-RPC 2.0 over stdio.

### Zed, and any MCP client that takes a command

Install the binary once, then point the client at it — no server process to keep running:

```bash
cargo install deps-watch --locked
deps-watch mcp-config --target zed   # prints the JSON below with the absolute path
```

```json
{
  "context_servers": {
    "deps-watch": { "command": "deps-watch", "args": ["mcp"] }
  }
}
```

In Zed: **Settings → AI → MCP Servers → Add Local Server**, paste the block, and the indicator
dot turns green. The server is registered with the MCP Registry as
`io.github.webxed/deps-watch`.

The same server is on npm as [`deps-watch-mcp`](https://www.npmjs.com/package/deps-watch-mcp) — `npx -y deps-watch-mcp` downloads the
release binary for the current platform (SHA-256 checked) and starts `deps-watch mcp`.
The official MCP Registry lists `io.github.webxed/deps-watch` with both cargo and npm packages;
Zed's MCP Registry browser (feature-flagged as of December 2026) installs the npm distribution.

It exposes seven tools:

- `scan_dependencies` with arguments `project`, `include_changelogs`,
  `include_security`, `include_transitive`, `include_usage`, `include_audit`,
  `deny_license`, `allow_license`, `epss`, `respect_gitignore`, `exclude`,
  `scope`, `timeout_secs`, `max_time_secs`, `waivers`, `baseline`,
  `max_age_days`, `adaptive_aging`, `state` and `format`.
- `upgrade_package` with arguments `dir`, `document`, `plan`, `verify`, `drift`
  and `offline`: returns the manifest of a rendered upgrade package, optionally
  one document's text (`SKILL.md`, `references/availability.md`, …), the ordered
  upgrade plan (`plan: true`) and a local integrity check, so an agent can read
  the notes, walk the plan and verify the package without shell access. The
  plan is the full one when the package keeps `<dir>/spec.json`, else a
  manifest-only skeleton — the same shape `upgrade_plan` returns.
- `upgrade_plan` with arguments `spec` (a neutral spec JSON), `dir` (a package
  directory) and optional `project`: turns the upgrade into an ordered,
  machine-readable plan — one step per release with its `actions` (highlights),
  `breaking` changes, newly `available` items and links to `references/*`. `dir`
  reads `<dir>/spec.json` when present, otherwise it degrades to a
  manifest-only skeleton. `project` reports where the project pins the version —
  the toolchain/language for those plans, or the matching manifest dependency
  for a `library` plan. Local, no network.

  The plan JSON is a **stable contract**: `schema` (currently `1`) versions the
  shape, and the top-level keys are `schema`, `detail` (`spec` or `manifest`),
  `package`, `range`, `latest`, `generated_at`, `steps`, `references`, `sources`
  and optionally `note`. Each step carries `order`, `version`, `date`,
  `channel`, `actions`, `breaking`, `available` and `notes`. Optional fields are
  omitted rather than sent as `null`, enums are lowercase, and consumers should
  ignore keys they do not know.

- `portfolio_scan` with arguments `root`, `include_changelogs`,
  `include_security`, `include_transitive`, `include_usage`, `timeout_secs` and
  `max_time_secs`: scans every project under a directory (up to five levels
  deep) and aggregates per-project counts, dependencies shared across projects
  and the union of outdated versions. Returns JSON.
- `dependency_impact` with arguments `project`, `package` and optional
  `ecosystem`, `bump` and `breaking`: estimates how upgrading one direct
  dependency ripples through the code — top-level modules that reference it,
  files touched and a coarse low/medium/high risk (bump × fan-in).
- `compare_baseline` with arguments `current` and `baseline` (paths to two saved
  JSON reports): returns the `new`/`fixed`/`still_open` security delta, the same
  shape `--baseline` produces. Local, no network.
- `explain_finding` with arguments `report` (a saved JSON report path), `package`
  and optional `version`: returns that package's `risk` score and `factors`, its
  advisories (severity, `fixed`, published), usage, dependency `path`,
  `provenance` and its `outdated` upgrade entry. Local, no network.

JSON tool results (`scan_dependencies`, `compare_baseline`,
`explain_finding`) also carry a `structuredContent` object — the same JSON the
text block prints — so a client can read the result without parsing text. The
text block stays, so clients that ignore the new field are unaffected.

Long scans stay interactive: pass `params._meta.progressToken` to
`tools/call` and the server emits `notifications/progress` (`progressToken`,
`progress`, `total`, `message` = stage) while `scan_dependencies` runs. Send
`notifications/cancelled` with the request's `id` as `params.requestId` to stop
it early; the tool then returns its partial report with `cancelled: true` so a
client can tell it apart from a complete or timed-out scan. The same hooks are
available to library callers via `scan::Options::{cancel, progress}`.

Each `scan_dependencies` result carries a `scan_id` and stays addressable: the
server keeps the last eight reports in memory and exposes
`deps-watch://scan/{id}/report`, `.../findings` and one
`.../dependency/{index}` per security finding through `resources/list` and
`resources/read`. An agent can therefore re-read the report or a single finding
without scanning again; unknown or evicted ids return a `-32002` error.

Rendered upgrade packages are also served as **MCP resources**: each document
becomes `deps-watch://upgrade/<package>/<path>` and is read with
`resources/read`, so a client can list `SKILL.md` and `references/*` natively.
When a package keeps its `spec.json` next to `manifest.json`, that spec is
listed too (`deps-watch://upgrade/<package>/spec.json`, `application/json`), so
an agent can read it and feed it straight back to `upgrade_plan` with `dir`.
Package directories are read from `DEPS_WATCH_UPGRADE_DIRS` (an OS path list)
and, when unset, from `./upgrade-skill` if it exists.

A **`deps_digest` prompt** is advertised via `prompts/list` and rendered with
`prompts/get` (`name: "deps_digest"`, required `project`, optional `focus` of
`all`/`security`/`updates`). It hands the agent a ready-to-run scenario: call
`scan_dependencies` with security, transitive, usage and changelogs enabled, then
summarize updates by bump and findings by `risk`, and propose an upgrade order.
Requests are served on a bounded worker pool; `ping`, `initialize`,
`tools/list`, `prompts/list` and `prompts/get` are answered on the reader thread,
so they stay responsive even while every worker is busy scanning. The queue holds
64 pending requests, after which the server answers `-32000` ("server busy")
instead of growing memory. Unknown methods get a proper `-32601` error.

The MCP server uses the same on-disk registry cache as the CLI — **on by
default, 1-hour TTL**. Since `deps-watch mcp` takes no scan flags, the cache is
controlled by environment variables: `DEPS_WATCH_CACHE_TTL` (seconds, `0`
disables), `DEPS_WATCH_CACHE_DIR` (default: OS cache dir), `DEPS_WATCH_NO_CACHE=1`
(disables).

A response body is capped at 32 MiB. `DEPS_WATCH_MAX_BODY_BYTES` raises (or
lowers) that cap for one run, clamped to 1 MiB–512 MiB; a failed registry
lookup is named in the report's `lookup_errors` instead of being dropped
silently.

The MCP server applies the same network settings as a CLI scan. It reads
`HTTPS_PROXY`/`ALL_PROXY`/`HTTP_PROXY`, the bypass list from `NO_PROXY`
(`DEPS_WATCH_PROXY_ALL=1` turns the bypass off), `DEPS_WATCH_DNS`,
`DEPS_WATCH_DNS_SEARCH`, `DEPS_WATCH_DNS_TLS` and `DEPS_WATCH_HOSTS`, and it also
discovers the nearest `.deps-watch.toml` from the working directory for
`no_proxy`, `resolve`, `dns_servers`, `dns_search`, `dns_tls` and `hosts_file`.
Precedence is the same as on the command line: flags, then environment, then
config (MCP has no flags, so environment wins over the config).

Quick install — `deps-watch mcp-config --target T` prints a ready-to-paste config
with the absolute path of the running binary:

| Target | Docs |
|---|---|
| `zed` (default) | [zed.dev/docs/ai/mcp](https://zed.dev/docs/ai/mcp) |
| `claude` | [modelcontextprotocol.io/quickstart/user](https://modelcontextprotocol.io/quickstart/user) |
| `opencode` | [opencode.ai/docs/mcp-servers](https://opencode.ai/docs/mcp-servers) |
| `vscode` | [code.visualstudio.com/docs/agent-customization/mcp-servers](https://code.visualstudio.com/docs/agent-customization/mcp-servers) |
| `codex` | [developers.openai.com/codex/mcp](https://developers.openai.com/codex/mcp) |
| `dsh` | [github.com/deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) |

Zed (`settings.json`):

```json
{
  "context_servers": {
    "deps-watch": { "command": "/abs/path/to/deps-watch", "args": ["mcp"] }
  }
}
```

Claude-style clients (`mcpServers`):

```json
{
  "mcpServers": {
    "deps-watch": { "command": "/abs/path/to/deps-watch", "args": ["mcp"] }
  }
}
```

OpenCode V2 (`opencode.jsonc`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "deps-watch": { "type": "local", "command": ["/abs/path/to/deps-watch", "mcp"] }
    }
  }
}
```

VS Code (`.vscode/mcp.json`):

```json
{
  "servers": {
    "deps-watch": { "type": "stdio", "command": "/abs/path/to/deps-watch", "args": ["mcp"] }
  }
}
```

Codex (`~/.codex/config.toml`, or `.codex/config.toml` in a trusted project):

```toml
[mcp_servers.deps-watch]
command = "/abs/path/to/deps-watch"
args = ["mcp"]
```

or one-liner: `codex mcp add deps-watch -- /abs/path/to/deps-watch mcp`

DSH takes a Cordis patch (YAML), not JSON — `--target dsh` prints it:

```yaml
- insert:
    - id: deps-watch-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: deps-watch
        transport: stdio
        command: '/abs/path/to/deps-watch'
        args: ['mcp']
        failOnStartupError: true
```

Apply it with `dsh web --patch FILE` or merge it into `$DSH_HOME/cordis.patch.yml`.

### Agent skill

`deps-watch skill` prints an embedded `SKILL.md`: when to use the tool, the
recipe commands, the JSON contract and the exit codes. Point an agent at that
output to use the CLI without an MCP client — the document is compiled into the
binary, so it always matches the version that printed it.
