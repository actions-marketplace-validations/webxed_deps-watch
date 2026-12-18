# 升级知识包

属于 [deps-watch README 中文版](../../README.zh.md)。

## 升级知识

`deps-watch upgrade <spec.json>` 把 release notes 变成一份离线包，agent 可以照着它一次移动一个版本区间。spec 与生态系统无关：适配器为 Rust、Python、Node、Go、JDK、.NET、PHP、Ruby 或内部平台填充它，同一个渲染器输出：

| 路径 | 内容 |
|---|---|
| `SKILL.md` | 入口：release 摘要、升级动作、checklist |
| `references/versions/<version>.md` | 单个 release 的完整笔记 |
| `references/availability.md` | 每个条目从哪个版本开始存在 |
| `references/compatibility.md` | 可能破坏现有构建的变更 |
| `manifest.json` | 来源、source URL、每个文件的 SHA-256 |

`--out DIR` 默认 `./upgrade-skill`；`--json` 打印 manifest 而不是一行摘要。重跑会清掉不再在 range 里的 per-version 文件。

中性 spec 就是普通 JSON；`kind` 是 `language`、`runtime`、`toolchain` 或 `library`，`channel` 是 `stable`（默认）、`beta` 或 `nightly`。未知 key 会被拒绝，所以适配器里的拼写错误会大声失败。可运行的例子是 `tests/fixtures/upgrade-spec.json`。

```json
{
  "schema": 1,
  "ecosystem": "rust",
  "name": "rust",
  "kind": "language",
  "from": "1.99.0",
  "to": "1.100.0",
  "sources": [{ "label": "releases.rs", "url": "https://releases.rs/" }],
  "releases": [
    {
      "version": "1.100.0",
      "date": "2026-11-12",
      "channel": "stable",
      "notes": "## Language\n\n- ...\n",
      "highlights": ["Raise the toolchain pin"]
    }
  ],
  "availability": [{ "item": "std::example", "since": "1.100.0" }],
  "compatibility": [{ "version": "1.100.0", "note": "..." }]
}
```

### Rust 适配器

```bash
# build the package for the toolchain the project currently pins
deps-watch upgrade rust --cargo-toml Cargo.toml --out ./upgrade-skill

# or let --project read any pin the project carries (rust-toolchain*,
# rust-version) and stop at the current stable
deps-watch upgrade rust --project . --out ./upgrade-skill

# or name the range explicitly; --to defaults to the current stable
deps-watch upgrade rust --from 1.99 --to 1.100.0 --out ./upgrade-skill

# air-gapped: reuse pages captured earlier
deps-watch upgrade rust --from 1.99 --offline --out ./upgrade-skill
```

| Flag | 含义 |
|---|---|
| `--from V` | 第一个**不**包含的版本（当前 pin） |
| `--to V\|latest` | 最后一个包含的版本；`latest`（默认）是 stable release |
| `--cargo-toml FILE` | 没有 `--from` 时从 `rust-version` 读 |
| `--project DIR` | 从项目自己的 pin（`rust-toolchain*`、`rust-version`）解析 `--from` |
| `--cache-dir DIR` | 页面缓存在哪里（默认：OS 缓存目录 + `upgrade-notes`） |
| `--offline` | 只用缓存渲染；miss 是报出 URL 的错误 |
| `--refresh` | 忽略 30 天缓存重新抓 |
| `--spec-out FILE` | 另外写出中间的中性 spec |

适配器读 `releases.rs`，保留发布日期、按节的笔记、最多四条 highlights、每个新稳定的 API 条目（作为 availability 索引）和每一条 compatibility note。Stabilized APIs、Compiler 和 Platform Support 三节不进正文：稳定条目在 availability 索引里已经能搜到。

每个适配器也接受 `--project DIR`：这时 `--from` 取自项目自己的 pin — Rust 的 `rust-toolchain*`/`rust-version`、Python 的 `.python-version`、Node.js 的 `.nvmrc`、Go 的 `go.mod` 里的 `go` 指令、JDK 的 `pom.xml` — 所以包覆盖的是*当前 pin → 最新*，不用手动写版本。`--to` 仍默认当前 stable。

### Python 适配器

```bash
# CPython minors: 3.12 is the pin the project leaves
deps-watch upgrade python --from 3.12 --to 3.13 --out ./py-upgrade

# or track the current stable minor
deps-watch upgrade python --from 3.12 --to latest --out ./py-upgrade
```

版本是 minor（`3.13`），这是 Python 文档的粒度。release 列表和日期来自 python.org 的 release API；笔记来自 `docs.python.org/3/whatsnew/<minor>.html`：

| 章节 | 变成 |
|---|---|
| Summary – Release Highlights | 每个 release 的 highlights |
| New Modules | availability 索引 |
| Porting to Python 3.X | compatibility 列表 |
| 其余全部 | notes |

同样的 `--offline`、`--refresh`、`--cache-dir` 和 `--spec-out` flag 都适用。

### Node.js 适配器

```bash
# Node.js majors: 20 is the line the project leaves
deps-watch upgrade node --from 20 --to 22 --out ./node-upgrade

# or track the current stable major
deps-watch upgrade node --from 20 --to latest --out ./node-upgrade
```

版本是 major（`22`）。版本列表、日期和 LTS 名字来自 `nodejs.org/dist/index.json`；笔记来自 Markdown changelog `CHANGELOG_V<major>.md`：

| Changelog 的一部分 | 变成 |
|---|---|
| 带 “Notable Changes” 的 release | notes |
| `x.0.0` 的 notable changes | 每个 release 的 highlights |
| `x.0.0` 的 “Semver-Major Commits” | compatibility 列表 |

commit 链接和 `(SEMVER-MAJOR)` 标记会被去掉，Markdown 转义会还原，pre-release 行永不提供。Node 的 changelog 没有逐条的 “since” 索引，所以 availability 文件保持为空，而不是编造一份。

### Go 适配器

```bash
# Go minors: 1.22 is the release the project builds with
deps-watch upgrade go --from 1.22 --to 1.23 --out ./go-upgrade

# or track the current stable minor
deps-watch upgrade go --from 1.22 --to latest --out ./go-upgrade
```

版本是 minor（`1.23`）。版本和日期来自 `go.dev/doc/devel/release`；笔记来自 `go.dev/doc/go1.NN`：

| 笔记的一部分 | 变成 |
|---|---|
| “Changes to the language” 段落 | 每个 release 的 highlights |
| “New … package” 节 | availability 索引 |
| 其余每一节 | notes（intro 和 ports 丢掉） |

compatibility 列表保持为空：Go 保持兼容性承诺，release notes 也不标破坏性变更，所以生成的列表会是编造的。代码块永不漏进 highlights。

### OpenJDK 适配器

```bash
# JDK feature releases: 21 is the JDK the project builds with
deps-watch upgrade jdk --from 21 --to 25 --out ./jdk-upgrade

# or track the current released JDK
deps-watch upgrade jdk --from 21 --to latest --out ./jdk-upgrade
```

版本是 JDK feature release（`25`）。已发布的 major 来自 `jdk.java.net/archive/` 上的参考实现链接；每个 major 在 `openjdk.org/projects/jdk/<major>/` 的页面带 JEP 表和 GA 日期。

| 页面的一部分 | 变成 |
|---|---|
| JEP 列表 | notes |
| 开头的 JEP | 每个 release 的 highlights |
| 移除或废弃的 JEP | compatibility 列表 |

availability 保持为空：JEP 不是「API 自某版本起」的记录。JDK 8–10 被拒绝 — 它们的项目页早于这套布局。

### .NET 适配器

```bash
# .NET channels: move from 8.0 to 10.0
deps-watch upgrade dotnet --from 8.0 --to 10.0 --out ./dotnet-upgrade

# or start from the channel the project already pins
# (global.json sdk.version or a .csproj TargetFramework)
deps-watch upgrade dotnet --project . --to latest --out ./dotnet-upgrade
```

.NET 按*频道*升级（`8.0` → `10.0`），所以 range 里每个频道变成一个 release。一切来自结构化的 `releases-index.json` — 不抓 HTML：

| 索引的一部分 | 变成 |
|---|---|
| `channel-version`、`latest-release-date` | release 版本和日期 |
| `release-type`、`support-phase`、`eol-date` | notes（LTS/STS、支持窗口） |
| `latest-sdk`、`latest-runtime` | notes 和 checklist 条目 |
| `security`、`support-phase: eol` | checklist 警告 |

release 元数据不带 changelog 文本，所以 notes 从这些字段合成，`--to` 默认仍是 active support 中的最高频道。带 `--project` 时 `--from` 可以来自 `global.json` 或 `.csproj` 的 `TargetFramework`。页面会缓存；`--offline` 从缓存重建。

### PHP 适配器

```bash
# PHP minors: move from 8.2 to 8.4
deps-watch upgrade php --from 8.2 --to 8.4 --out ./php-upgrade

# or start from the minor the project pins
# (.php-version or composer.json require.php)
deps-watch upgrade php --project . --to latest --out ./php-upgrade
```

PHP 按 *minor* 升级（`8.2` → `8.4`），所以 range 里每个 minor 变成一个 release，带上该 minor 最新的 patch。由两份结构化 JSON 驱动 — 什么都抓：

| JSON 的一部分 | 变成 |
|---|---|
| `index.php?json`（每个 major 的最新版、`supported_versions`） | stable minor 和支持状态 |
| `index.php?json&version=8&max=1000`（每个 8.x release） | 版本、日期和 `security` 标记 |
| 每个 minor 最新的 patch | notes 和 checklist 条目 |

release JSON 不带 changelog 文本，所以 notes 从 patch 合成（版本、日期、security 标记、支持状态）并链接每个 release 的页面。带 `--project` 时 `--from` 可以来自 `.php-version` 或 `composer.json`（`config.platform.php`，然后 `require.php`）。页面会缓存；`--offline` 从缓存重建。

### Ruby 适配器

```bash
# Ruby minors: move from 3.3 to 4.0
deps-watch upgrade ruby --from 3.3 --to 4.0 --out ./ruby-upgrade

# or start from the minor the project pins
# (.ruby-version, Gemfile ruby line or .tool-versions)
deps-watch upgrade ruby --project . --to latest --out ./ruby-upgrade
```

Ruby 按 *minor* 升级（`3.3` → `4.0`），所以 range 里每个 minor 变成一个 release，带上该 minor 最新的 patch 日期。两个来源驱动它：

| 来源 | 变成 |
|---|---|
| `ruby-lang.org/en/downloads/releases/` 表格 | 每个 minor 最新的 patch、日期和 stable minor |
| `ruby/ruby` 的 `ruby_<major>_<minor>` 分支 `NEWS.md` — “Language changes” | 每个 release 的 highlights |
| 同一份 `NEWS.md` — “Compatibility issues” | compatibility 列表 |
| 整份 `NEWS.md` | notes |

preview release（`4.1.0-preview1`）会被跳过。带 `--project` 时 `--from` 可以来自 `.ruby-version`、`Gemfile` 的 `ruby` 行或 `.tool-versions`；`--to` 默认当前 stable minor。页面会缓存；`--offline` 从缓存重建。

### 检查一个包

```bash
# integrity only: re-hash every document against manifest.json
deps-watch upgrade check --dir ./upgrade-skill --local

# also look for drift against the current stable release
deps-watch upgrade check --dir ./upgrade-skill
```

`check` 重新哈希 `SKILL.md` 和每个 `references/...` 文件，报告缺失或不再匹配 manifest 的文件。除非给 `--local`，它还会向包自己的 registry（Rust 用 releases.rs，Python 用 python.org）询问当前 stable release，和 `range.to` 比较 — 也就是笔记实际覆盖到的最新 release — 所以针对旧目标构建的包会被报为 stale。退出码 4 同时表示 drift 和篡改，这让它成为一行 CI 门；`--json` 打印机器可读报告，带 `known`、`current`、`drift` 和逐文档的结果。
