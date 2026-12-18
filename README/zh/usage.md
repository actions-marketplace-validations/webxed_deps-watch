# 用法与 PR 就绪度

属于 [deps-watch README 中文版](../../README.zh.md)。

## 用法

```bash
# human summary
deps-watch /path/to/project

# machine-readable JSON
deps-watch /path/to/project --json

# + changelogs for outdated deps (JSON output only)
deps-watch /path/to/project --json --changelogs

# + security advisories (OSV.dev / RustSec)
deps-watch /path/to/project --security

# + security for the whole lockfile graph (transitive deps too)
deps-watch /path/to/project --security --transitive

# consolidated audit: advisories, yanked/deprecated, licenses (implies --security)
# metadata checks are network-bound: one lookup per dependency (--transitive is heavier)
deps-watch /path/to/project --audit
deps-watch /path/to/project --audit --transitive
deps-watch /path/to/project --audit --deny-license GPL-3.0,AGPL-3.0 --fail-on-audit

# egress proxy (SOCKS5/SOCKS4a/HTTP/HTTPS) — or set HTTPS_PROXY / ALL_PROXY
deps-watch /path/to/project --proxy socks5://user:pass@host:1080

# corporate CA for TLS (e.g. a Nexus mirror behind an internal CA)
deps-watch /path/to/project --ca-cert /etc/ssl/corp-ca.pem

# cargo sparse mirror (e.g. a Nexus Cargo proxy)
deps-watch /path/to/project --cargo-registry https://nexus.example.com/repository/cargo-proxy/

# discover per-format mirrors from a Nexus instance
deps-watch /path/to/project --nexus https://nexus.example.com

# cache control (on by default, 1h TTL)
deps-watch /path/to/project --cache-ttl 600 --cache-dir /tmp/dw
deps-watch /path/to/project --no-cache

# waivers with expiry (excluded from the delta and fail gates)
deps-watch /path/to/project --security --baseline last.json --waivers waivers.toml

# confirm expected advisories are closed (exit 0/1/2)
deps-watch verify . --against prev.json --expect-closed GHSA-xxxx

# exports: SARIF for code scanning, CycloneDX SBOM, static HTML
deps-watch /path/to/project --format sarif > deps-watch.sarif
deps-watch /path/to/project --format cyclonedx > sbom.json
deps-watch /path/to/project --format html > report.html
# the HTML report embeds inline SVG charts (bump, severity, audit, licenses)

# audit findings also land in the SARIF/HTML exports
deps-watch /path/to/project --audit --format sarif > audit.sarif

# metrics: Prometheus exposition file, or push to a Pushgateway / VictoriaMetrics
deps-watch /path/to/project --metrics-file /var/lib/node_exporter/deps.prom
deps-watch /path/to/project --metrics-push http://pushgateway:9091/metrics/job/deps-watch

# aging: needs --state; lists findings open longer than 30 days
deps-watch /path/to/project --security --state state.json --max-age-days 30

# polite networking and mirror control
deps-watch /path/to/project --host-gap-ms 50 --no-discover-mirrors

# print the report JSON Schema
deps-watch schema

# render an upgrade-knowledge package from a neutral JSON spec
deps-watch upgrade upgrade-spec.json --out ./upgrade-skill

# full help / version
deps-watch --help
deps-watch --version

# check for a newer release and print update steps
deps-watch --update

# MCP server over stdio (tool: scan_dependencies)
deps-watch mcp

# print a ready-to-paste MCP client config (absolute binary path)
deps-watch mcp-config                 # Zed (context_servers)
deps-watch mcp-config --target claude # Claude-style clients (mcpServers)
```

`deps-watch verify [<project>] --against prev.json --expect-closed ID...` 确认预期的 advisory 已关闭：它带 security 扫描，加载之前的 `--json` 报告，当每个预期 ID（按 id 或 alias 匹配）都在 baseline 里且现在已经消失时退出 `0`；有还开着的、baseline 里没有的、或扫描不完整时退出 `1`；用法错误或报告出错 `2`。`--current FILE` 验证一份已有报告（或 `-` 读 stdin），`--json` 打印 verdict。

### 命令与选项依赖关系

命令可以嵌套，有些选项只有和另一个选项或某种报告格式一起用才生效。这种选项单独使用时，`deps-watch` 会打印提示而不是忽略它；缺少必需参数时打印相关用法。同一列表也在 `deps-watch --help` 的 `OPTION DEPENDENCIES` 下。

```text
deps-watch
├── [scan] <project>
│   ├── --json ───────────────── required for --changelogs
│   ├── --security ─────────────┬─ --transitive
│   │                           ├─ --baseline, --waivers
│   │                           └─ --fail-on-severity, --fail-on-unknown
│   ├── --audit (implies --security)
│   │   ├────────────────────── ─ --transitive
│   │   ├────────────────────── ─ --deny-license, --fail-on-audit
│   │   └────────────────────── ─ --baseline, --waivers
│   ├── --state / --incremental ── --max-age-days, --adaptive-aging
│   ├── --baseline ────────────── --fail-on-new
│   ├── --metrics-file / --metrics-push ── --metrics-label, --metrics-format
│   ├── --record ───────────────── --metadata-only
│   └── --format json|markdown|github ── --changed-files
├── mcp
├── mcp-config [--target T]
├── schema
├── skill
├── cache
│   ├── export [--cache-dir DIR] [--out FILE]
│   └── import FILE [--cache-dir DIR]
├── config
│   └── explain [--config FILE] [--project DIR] [--json]
├── plan REPORT.json [--json]
├── verify [<project>] --against FILE --expect-closed ID… [--current FILE]
├── watch <project> [--interval S] [--once] [--max-runs N] …
├── upgrade
│   ├── <spec.json> [--out DIR] [--json]
│   ├── rust|python|node|go|jdk|dotnet|php|ruby …
│   └── check [--dir DIR] [--local] [--offline] [--json]
├── pr-check <path|owner/repo> [--json] [--offline]
└── --update [--json]
```

| 选项 | 需要 | 原因 |
|---|---|---|
| `--changelogs` | `--json`（或 `--format json`） | Changelog 文本是 JSON 报告的字段 |
| `--transitive` | `--security` 或 `--audit` | 它扩展 advisory 图的遍历 |
| `--baseline`、`--waivers` | `--security` 或 `--audit` | 它们过滤安全 finding |
| `--fail-on-severity`、`--fail-on-unknown`、`--min-cvss`、`--min-epss`、`--policy` | `--security` 或 `--audit` | 它们给安全 finding 设门 |
| `--fail-on-new` | `--baseline` | 它给 delta 里的新 finding 设门 |
| `--max-age-days`、`--adaptive-aging`、`--trend` | `--state` 或 `--incremental` | aging 和 trend 需要存下的 finding 历史 |
| `--sla`、`--fail-on-sla` | `--state`（以及 `--security`/`--audit`） | 期限从 `first_seen` 起算 |
| `--deny-license`、`--allow-license`、`--fail-on-audit` | `--audit` | 许可证 finding 来自 audit |
| `--changed-files` | `--json`、`--format markdown` 或 `--format github` | 其他格式不显示它 |
| `--metrics-label`、`--metrics-format` | `--metrics-file` 或 `--metrics-push` | 它们配置 metrics 接收端 |
| `--metadata-only` | `--record` | 它改变录制存什么 |

## PR 就绪度

扫描告诉你该改什么；`pr-check` 告诉你这个项目到底想不想要这个改动。只读：不写，不发 registry 请求。

```bash
deps-watch pr-check /path/to/project
deps-watch pr-check open-webui/open-webui --json
deps-watch pr-check hardhat --offline --json
```

它读取 `.github/PULL_REQUEST_TEMPLATE*`、`CONTRIBUTING*`（包括 `docs/contributing*`）、`CODE_OF_CONDUCT*`、`CLA*`、`.github/APPROVED_CONTRIBUTORS` 和 workflow 文件，然后给出三种 verdict 之一：

| Verdict | 含义 |
|---|---|
| `open` | 没找到门；列出 PR 模板的要求 |
| `gated` | 需要邀请、approved-contributors 白名单、CLA、固定的 base branch 或关联 issue |
| `unknown` | 文件没说 — 绝不猜 |

```text
$ deps-watch pr-check open-webui/open-webui
gated: the policy adds requirements before a pull request is accepted
  - .github/pull_request_template.md: the project accepts invited contributions only
  - .github/pull_request_template.md: a CLA (Contributor License Agreement) is required
  - .github/pull_request_template.md: pull requests must target `dev`
  - .github/pull_request_template.md: a pull request must link an issue or discussion
requirements:
  - CLA text in the pull request description
  - base branch dev
  - link to an issue or discussion
verdict: do not open a pull request without meeting the requirements
```

`--json` 输出 `target`、`source`、`verdict`、`reasons[]`、`requirements[]` 和 `files[]`；`deps-watch pr-check --schema` 打印 schema。对 `owner/repo` 使用公开的 GitHub API；`--offline` 跳过它并报告 `unknown`。

存在的路径永远本地读取，哪怕写成 `owner/repo` 的样子。存在 `CLA*` 文件本身就构成门；对 `owner/repo`，除了 `.github/` 之外，根和 `docs/` 模板也会读。
