# 历史、演示与安全公告快照

属于 [deps-watch README 中文版](../../README.zh.md)。

## 自 0.x 以来的新内容

> **🆕 v1.x 系列** — 下面的一切都是相对最后一个 `0.x` release（`v0.31.0`）新增的。`0.x` 已经提供：CLI + MCP `scan_dependencies`、九个生态的 manifest/registry 扫描、`--security` / `--transitive`、`--changelogs`、出口代理、Nexus 镜像、磁盘缓存、usage map、portfolio 模式、影响分析和增量运行。

- 🆕 **Finding 身份与 CI 门** — 每条安全 finding 带一个稳定的、与版本无关的 `fingerprint`；`--baseline` 把当前报告 diff 成 `new` / `fixed` / `still_open`；`--fail-on-new`、`--fail-on-severity` 和 `--fail-on-audit` 给 CI 设门（退出 `4`）并尊重 `--waivers`。
- 🆕 **Advisory 上下文** — 用 `--security --usage` 时，每个*直接*的有漏洞依赖都标注有多少源文件引用它（`unused` advisory 可以安全删除）；传递性 advisory 仍标 `(transitive)`，并显示到达它的 Cargo 依赖链（`via reqwest → h2`）。
- 🆕 **可解释的风险分数** — 每条安全 finding 带一个 0–100 的 `risk`（`score`、`level`、`factors`），由 severity、直接/传递暴露、生产 vs 测试 usage、是否有修复和 advisory 年龄加总而来；每一分都有名号，所以高分从不是黑箱。
- 🆕 **包来源（provenance）** — Cargo finding 带 `provenance`（source 和 lockfile checksum），`--baseline` 会标出同一版本的来源变化（`(source changed)`），抓出被移动的镜像或 git 源。
- 🆕 **合并审计** — `--audit` 把 OSV advisory、unmaintained / yanked / deprecated 包和许可证检查合并成一遍（隐含 `--security`；`--transitive` 把它延伸到 lockfile 图），它的 finding 也会进 SARIF / HTML / JUnit 导出。
- 🆕 **更多报告格式** — `--format` 新增 `html`（内联 SVG 图表）、`markdown`（PR 评论）、`github`（Actions 注解）、`junit`（CI 仪表盘）和 `cyclonedx`（SBOM），以及版本感知的 SBOM diff。
- 🆕 **指标与 aging** — 用 `--metrics-file` 写 Prometheus exposition，用 `--metrics-push` 推到 Pushgateway / VictoriaMetrics；按严重级别自适应的 aging（`--adaptive-aging`），带学到的 time-to-fix 节奏和按生态的 major-update 预算。
- 🆕 **升级知识包** — `deps-watch upgrade` 从中性 spec 渲染出 agent 可读的包（按 release 的步骤、破坏性变更、链接），适配器覆盖 Rust、Python、Node、Go、OpenJDK、.NET、PHP 和 Ruby；它会自动 pin 到项目自己的 manifest，检查包完整性/drift，并作为 MCP resource 提供给 agent。
- 🆕 **网络模型** — 本地资源（Nexus、Go proxy、Pushgateway、loopback / private / `.local` 风格主机）通过零配置探测**不走**出口代理（`--proxy-all` 强制全走）；直连路径加了 `--resolve` 主机覆盖、自定义 `--dns-server` resolver、`--hosts-file`、DNS-over-TLS 和按服务器传输；`deps-watch mcp` 现在尊重这一切（`HTTPS_PROXY` / `NO_PROXY` / `DEPS_WATCH_*` / 最近的 `.deps-watch.toml`）。[`demo/stand/`](../../demo/stand/) 里的 Docker Compose 演练了整套模型。
- 🆕 **选项依赖提示** — 只有配合另一个 flag 才生效的 flag 现在会在扫描前说明（`--changelogs` 需要 JSON，`--transitive`/`--baseline`/`--waivers`/`--fail-on-*` 需要 `--security` 或 `--audit`，aging 需要 `--state`，等等）；命令缺少参数会打印针对性的用法说明。
- 🆕 **自更新检查** — `deps-watch --update` 向 crates.io 和 GitHub 询问最新 release，并打印 Cargo 和 Git 的升级步骤（`--json` 供脚本用，`--offline` 跳过网络）。
- 🆕 **MCP 覆盖面** — 七个工具（`scan_dependencies`、`portfolio_scan`、`dependency_impact`、`compare_baseline`、`explain_finding`、`upgrade_package`、`upgrade_plan`）加上 package/spec/scan resources 和 `deps_digest` prompt，策略、导出和 aging 与 CLI 对齐。

## 演示

[`demo/`](../../demo/) 让这个工具跑十二个覆盖全部九个生态的流行开源项目，浅克隆（`--depth 1`，无历史） — 大多数来自[按星星数的 Top-100](https://github.com/EvanLi/Github-Ranking/blob/master/Top100/Top-100-stars.md) 列表 — 并把每种模式的输出存在 [`demo/reports/`](../../demo/reports/)：openai/codex (Rust)、yt-dlp/yt-dlp (Python)、react/react 和 cheaper-inference/OmniRoute (JavaScript)、excalidraw/excalidraw (TypeScript)、ollama/ollama (Go)、flutter/flutter (Dart)、microsoft/PowerToys (C#)、krahets/hello-algo (Java)、signalapp/Signal-Android (Kotlin)、composer/composer (PHP) 和 sinatra/sinatra (Ruby)。


```bash
./demo/demo.sh              # Linux / macOS
./demo/demo.sh --no-clone   # reuse the clones
pwsh -File demo\demo.ps1       # Windows
pwsh -File demo\demo.ps1 -NoClone
pwsh -File demo\demo.ps1 -Only rust-codex   # one project
```

每个项目跑 `--json` + `--security`、同样报告的文本版、单独一次 `--usage`、有 lockfile 时的 `--transitive`，以及 `--state` 的冷/热一对。OmniRoute 还跑 `full` profile：带 `--metrics-file` 的 `--audit`、`openvex`、`cyclonedx`、`junit`、`markdown` 和 `github` 导出，以及 `--changelogs`。额外的还会对所有 clone 跑一次 portfolio、`schema`、`--help`、`--version`、`mcp-config` 样例和 `--update --json`。报告经过消毒：每份把项目写成 `owner/repo@<commit>` 而不是本地路径，旁边的 `timings.txt` 给出每一步的秒数。`summary.txt` 每个项目一行（commit、deps、outdated、vulnerabilities、unused、errors、truncated、总秒数）。每种模式花多少、为什么把运行拆开，见 [`demo/README.md`](../../demo/README.md)。

要一个可复现、SHA 固定的回归语料（覆盖全部九个生态，包括离线解析检查），见 [`testbed/`](../../testbed/)。

## 演示组合的安全快照（2026-12-11）

对七个演示项目各跑一次，都在它当时的 commit 上浅克隆，用 `--security --transitive` 扫描（整个 lockfile 图，不只是直接依赖）。同一个二进制（`1.99.0`）、同一份 OSV.dev 数据、同一天：

| 项目 | deps | outdated | 有安全公告的包 | critical | high | moderate | low | 直接 crit/high |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| react/react | 364 | 279 | 73 | 16 | 79 | 60 | 30 | 23 |
| ollama/ollama | 138 | 84 | 38 | 11 | 69 | 55 | 15 | 6 |
| excalidraw/excalidraw | 116 | 91 | 6 | 5 | 17 | 25 | 5 | 4 |
| openai/codex | 270 | 194 | 33 | 0 | 8 | 13 | 0 | 2 |
| sinatra/sinatra | 11 | 11 | 1 | 4 | 23 | 14 | 12 | 1 |
| yt-dlp/yt-dlp | 5 | 4 | 2 | 0 | 7 | 5 | 0 | 1 |
| composer/composer | 36 | 13 | 1 | 0 | 1 | 0 | 0 | 1 |
| *cheaper-inference/OmniRoute* | 176 | 109 | **1** | 0 | 0 | 1 | 0 | 0 |

其中少数 finding 从依赖列表一路走到真正的发布代码：

- `excalidraw/excalidraw` — `next@14.1`，**critical**：[GHSA-2464-fhr4-w9xw](https://github.com/advisories/GHSA-2464-fhr4-w9xw)，Image Optimization API 的未认证 RCE。
- `yt-dlp/yt-dlp` — `urllib3@2.0.2`，**high**：[GHSA-2xpw-w6gg-jr37](https://github.com/advisories/GHSA-2xpw-w6gg-jr37)，重定向时绕过 decompression-bomb 防护（同一版本还有五条 advisory，包括通过 `requests` 的 `.netrc` 泄露）。
- `sinatra/sinatra` — `nokogiri@1.5.0`，**critical**：vendored 的 `libxml2` 带一批 CVE，加上 XXE 和 use-after-free；11 个依赖上共 53 条 advisory。
- `openai/codex` — `@modelcontextprotocol/sdk@1.24.0`，**high**：通过共享 transport 的跨客户端数据泄露，另有一些 MCP advisory。

`cheaper-inference/OmniRoute` 是对照组：176 个直接依赖，没有 critical 或 high advisory，唯一一条 moderate finding（`glob@7.2.3`，`GHSA-c6wh-w8c3-cv3g`）在 `electron/package-lock.json` 里，也就是在桌面构建工具链而不是 router 运行时。

**数字要小心看。** 报告区分直接和传递依赖（`indirect`），但不区分生产与开发依赖，所以 react 和 ollama 的数字里很大一部分来自 fixture、Babel 工具和测试 runner（Storybook、Vitest browser、Playwright）。上面三个例子是运行时依赖，所以被单独点名。

### 产生 pull request 的扫描

扫描只有在 finding 可核查时才有价值。我们开过 pull request 的每个项目都列在 [`portfolio/README.md`](../../portfolio/README.md) 里，带它的扫描数字和 PR 链接，所以这个主张可以端到端验证 — 报告、advisory、修复：

| 项目 | Finding | Pull request |
|---|---|---|
| [colbymchenry/codegraph](https://github.com/colbymchenry/codegraph) | 没有依赖自动化，而 53 个直接依赖里有 39 个落后（一个 critical：`astro@6.3.7`） | [#3759](https://github.com/colbymchenry/codegraph/pull/3759) |

`portfolio/README.md` 是从扫描报告生成的，不是手写的：带 PR 链接和不带 PR 链接的项目在同一张表里，所以这份列表没法悄悄长出没有 PR 背书的主张。
