# MCP 服务器与 agent skill

属于 [deps-watch README 中文版](../../README.zh.md)。

## MCP

`deps-watch mcp` 通过 stdio 说 JSON-RPC 2.0。

### Zed，以及任何接受命令的 MCP 客户端

装一次二进制，然后让客户端指向它 — 不需要常驻服务器进程：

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

在 Zed 里：**Settings → AI → MCP Servers → Add Local Server**，粘贴这段块，指示点变绿。服务器已在 MCP Registry 注册为 `io.github.webxed/deps-watch`。

同一个服务器也以 [`deps-watch-mcp`](https://www.npmjs.com/package/deps-watch-mcp) 发布在 npm 上——`npx -y deps-watch-mcp` 会为当前平台下载发布版二进制（校验 SHA-256）并启动 `deps-watch mcp`。官方 MCP Registry 中的 `io.github.webxed/deps-watch` 同时包含 cargo 与 npm 包；Zed 的 MCP Registry 浏览器（截至 2026 年 12 月仍为功能开关）会安装 npm 分发版本。

它暴露七个工具：

- `scan_dependencies` 参数：`project`、`include_changelogs`、`include_security`、`include_transitive`、`include_usage`、`include_audit`、`deny_license`、`allow_license`、`epss`、`respect_gitignore`、`exclude`、`scope`、`timeout_secs`、`max_time_secs`、`waivers`、`baseline`、`max_age_days`、`adaptive_aging`、`state` 和 `format`。
- `upgrade_package` 参数：`dir`、`document`、`plan`、`verify`、`drift` 和 `offline`：返回渲染好的 upgrade package 的 manifest，可选某篇文档的正文（`SKILL.md`、`references/availability.md`、……）、有序的 upgrade plan（`plan: true`）和本地完整性检查，这样 agent 不用 shell 也能读笔记、按计划走、验证包。包里有 `<dir>/spec.json` 时 plan 是完整的，否则只是 manifest-only 的骨架 — 和 `upgrade_plan` 返回的形状一样。
- `upgrade_plan` 参数：`spec`（一份中性 spec JSON）、`dir`（包目录）和可选的 `project`：把升级变成有序的机器可读计划 — 每个 release 一步，带它的 `actions`（highlights）、`breaking` 变更、新 `available` 的条目以及 `references/*` 的链接。`dir` 在 `<dir>/spec.json` 存在时读它，否则退化成 manifest-only 的骨架。`project` 报告项目在哪里钉了版本 — 这类 plan 的 toolchain/language，或对 `library` plan 是匹配的 manifest 依赖。本地，无网络。

  plan JSON 是**稳定契约**：`schema`（现在是 `1`）给形状做版本；顶层 key 是 `schema`、`detail`（`spec` 或 `manifest`）、`package`、`range`、`latest`、`generated_at`、`steps`、`references`、`sources`，可选 `note`。每一步带 `order`、`version`、`date`、`channel`、`actions`、`breaking`、`available` 和 `notes`。可选字段省略而不是发 `null`，枚举是小写，消费方应忽略不认识的 key。

- `portfolio_scan` 参数 `root`、`include_changelogs`、`include_security`、`include_transitive`、`include_usage`、`timeout_secs` 和 `max_time_secs`：扫描一个目录下每个项目（最多五层深），汇总逐项目计数、跨项目共享的依赖和 outdated 并集。返回 JSON。
- `dependency_impact` 参数 `project`、`package` 和可选的 `ecosystem`、`bump`、`breaking`：估计升级一个直接依赖怎样在代码里扩散 — 引用它的顶层模块、触碰的文件和粗粒度的 low/medium/high 风险（bump × fan-in）。
- `compare_baseline` 参数 `current` 和 `baseline`（两份已存 JSON 报告的路径）：返回 `new`/`fixed`/`still_open` 安全 delta，形状与 `--baseline` 一致。本地，无网络。
- `explain_finding` 参数 `report`（已存 JSON 报告路径）、`package` 和可选 `version`：返回该包的 `risk` 分数和 `factors`、它的 advisory（severity、`fixed`、published）、usage、依赖 `path`、`provenance` 和它的 `outdated` 升级条目。本地，无网络。

JSON 工具结果（`scan_dependencies`、`compare_baseline`、`explain_finding`）还带一个 `structuredContent` 对象 — 和文本块打印的是同一份 JSON — 这样客户端不解析文本也能读结果。文本块保留，所以忽略新字段的客户端不受影响。

长扫描保持可交互：给 `tools/call` 传 `params._meta.progressToken`，`scan_dependencies` 跑的时候服务器会发 `notifications/progress`（`progressToken`、`progress`、`total`、`message` = 当前阶段）。发 `notifications/cancelled`，把请求 `id` 作为 `params.requestId`，可以提前停掉；这时工具返回它的部分报告并带 `cancelled: true`，客户端能把它和完整或超时的扫描区分开。同样的钩子通过 `scan::Options::{cancel, progress}` 对库调用者也开放。

每个 `scan_dependencies` 结果都带 `scan_id` 且一直可寻址：服务器在内存里留最近八份报告，通过 `resources/list` 和 `resources/read` 暴露 `deps-watch://scan/{id}/report`、`.../findings`，以及每条安全 finding 一个 `.../dependency/{index}`。所以 agent 不用重新扫描就能重读报告或单条 finding；未知或已被淘汰的 id 返回 `-32002` 错误。

渲染好的 upgrade package 也作为 **MCP resources** 提供：每篇文档变成 `deps-watch://upgrade/<package>/<path>`，用 `resources/read` 读，所以客户端能原生列 `SKILL.md` 和 `references/*`。当包在 `manifest.json` 旁边保留 `spec.json` 时，那个 spec 也会被列出（`deps-watch://upgrade/<package>/spec.json`，`application/json`），agent 可以读了直接回喂 `upgrade_plan`（带 `dir`）。包目录从 `DEPS_WATCH_UPGRADE_DIRS`（OS 路径列表）读取，未设时看 `./upgrade-skill` 是否存在。

一个 **`deps_digest` prompt** 通过 `prompts/list` 宣告并用 `prompts/get` 渲染（`name: "deps_digest"`，必需 `project`，可选 `focus` 取 `all`/`security`/`updates`）。它交给 agent 一个现成的剧本：带 security、transitive、usage 和 changelogs 调用 `scan_dependencies`，然后按 bump 总结更新、按 `risk` 总结 finding，并给出升级顺序。请求由有界 worker 池处理；`ping`、`initialize`、`tools/list`、`prompts/list` 和 `prompts/get` 在 reader 线程上应答，所以即使所有 worker 都在忙着扫描也保持响应。队列最多 64 个待处理请求，之后服务器用 `-32000`（「server busy」）应答而不是让内存一直涨。未知方法得到正经的 `-32601` 错误。

MCP 服务器和 CLI 用同一份磁盘 registry 缓存 — **默认开启，1 小时 TTL**。因为 `deps-watch mcp` 不带扫描 flag，缓存由环境变量控制：`DEPS_WATCH_CACHE_TTL`（秒，`0` 禁用）、`DEPS_WATCH_CACHE_DIR`（默认：OS 缓存目录）、`DEPS_WATCH_NO_CACHE=1`（禁用）。

响应体上限 32 MiB。`DEPS_WATCH_MAX_BODY_BYTES` 为一次运行上调（或下调）该上限，限制在 1 MiB–512 MiB；失败的 registry 查询会在报告的 `lookup_errors` 里点名，而不是被悄悄丢掉。

MCP 服务器采用与 CLI 扫描相同的网络设置。它读 `HTTPS_PROXY`/`ALL_PROXY`/`HTTP_PROXY`、`NO_PROXY` 里的 bypass 列表（`DEPS_WATCH_PROXY_ALL=1` 关掉 bypass）、`DEPS_WATCH_DNS`、`DEPS_WATCH_DNS_SEARCH`、`DEPS_WATCH_DNS_TLS` 和 `DEPS_WATCH_HOSTS`，也会从工作目录向上找最近的 `.deps-watch.toml`，用于 `no_proxy`、`resolve`、`dns_servers`、`dns_search`、`dns_tls` 和 `hosts_file`。优先级和命令行一致：flag，然后环境，然后配置（MCP 没有 flag，所以环境胜于配置）。

快速安装 — `deps-watch mcp-config --target T` 打印一份可直接粘贴的配置，带当前二进制的绝对路径：

| Target | 文档 |
|---|---|
| `zed`（默认） | [zed.dev/docs/ai/mcp](https://zed.dev/docs/ai/mcp) |
| `claude` | [modelcontextprotocol.io/quickstart/user](https://modelcontextprotocol.io/quickstart/user) |
| `opencode` | [opencode.ai/docs/mcp-servers](https://opencode.ai/docs/mcp-servers) |
| `vscode` | [code.visualstudio.com/docs/agent-customization/mcp-servers](https://code.visualstudio.com/docs/agent-customization/mcp-servers) |
| `codex` | [developers.openai.com/codex/mcp](https://developers.openai.com/codex/mcp) |
| `dsh` | [github.com/deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) |

Zed（`settings.json`）：

```json
{
  "context_servers": {
    "deps-watch": { "command": "/abs/path/to/deps-watch", "args": ["mcp"] }
  }
}
```

Claude 风格客户端（`mcpServers`）：

```json
{
  "mcpServers": {
    "deps-watch": { "command": "/abs/path/to/deps-watch", "args": ["mcp"] }
  }
}
```

OpenCode V2（`opencode.jsonc`）：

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

VS Code（`.vscode/mcp.json`）：

```json
{
  "servers": {
    "deps-watch": { "type": "stdio", "command": "/abs/path/to/deps-watch", "args": ["mcp"] }
  }
}
```

Codex（`~/.codex/config.toml`，或受信项目里的 `.codex/config.toml`）：

```toml
[mcp_servers.deps-watch]
command = "/abs/path/to/deps-watch"
args = ["mcp"]
```

或一行：`codex mcp add deps-watch -- /abs/path/to/deps-watch mcp`

DSH 接受 Cordis patch（YAML），不是 JSON — `--target dsh` 打印它：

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

用 `dsh web --patch FILE` 应用，或合并进 `$DSH_HOME/cordis.patch.yml`。

### Agent skill

`deps-watch skill` 打印内嵌的 `SKILL.md`：何时用这个工具、配方命令、JSON 契约和退出码。让 agent 读那份输出就能在没有 MCP 客户端的情况下用 CLI — 文档编译进二进制，所以永远和打印它的版本一致。
