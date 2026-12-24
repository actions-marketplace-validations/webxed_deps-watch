# 扫描：生态系统、安全、usage map、项目组合

属于 [deps-watch README 中文版](../../README.zh.md)。

## 生态系统

| 生态系统 | Manifest | Registry |
|---|---|---|
| Rust | `Cargo.toml` (+ `Cargo.lock`) | crates.io |
| Python | `requirements*.txt`, `pyproject.toml` (+ `uv.lock`) | PyPI |
| Dart | `pubspec.yaml` | pub.dev |
| Node | `package.json` (+ `package-lock.json`) | npm |
| Go | `go.mod` | proxy.golang.org |
| PHP | `composer.json` (+ `composer.lock`) | Packagist |
| C# / .NET | `*.csproj` (+ `Directory.Packages.props`, `packages.lock.json`) | NuGet |
| Ruby | `Gemfile` (+ `Gemfile.lock`) | RubyGems |
| Java / Kotlin | `pom.xml`, `build.gradle` / `build.gradle.kts`, `gradle/*.versions.toml` (names from `settings.gradle(.kts)`) | Maven Central, Google Maven, Gradle Plugin Portal |

## 安全

`--security` 向 [OSV.dev](https://osv.dev) API 查询每个依赖当前版本的信息。OSV 聚合了 RustSec（`RUSTSEC-*`）、GitHub advisories（`GHSA-*`）、CVE 和其他生态的原生 feed，所以一个 endpoint 就能覆盖全部九个 registry。finding 出现在 JSON 的 `security` 下面（`id`、`summary`、`aliases`、`severity`、`severity_normalized`、`cvss`），跨来源去重。被撤回的公告（OSV `withdrawn`）会被丢掉。`severity_normalized` 是规范分桶（`critical`/`high`/`moderate`/`low`/`none`）：能从公告文本识别就用文本，否则用 CVSS v3.1 band。每条 advisory 还带 `fingerprint` — 稳定的 finding id（`cargo:lodash:CVE-2020-8203`）：ecosystem + package + 规范公告（feed 里有 CVE 就用 CVE），与包版本无关。`--baseline`、waiver 和 SARIF 的 `partialFingerprints` 都用它，所以 finding 在多次运行和升级之间保持同一身份。加 `--transitive` 会检查整个 lockfile 图；这类 finding 带 `"indirect": true`，文本报告里标 `(transitive)`。失败的 OSV 查询计入 `security_errors` — OSV 挂掉永远不会看起来像「零漏洞」。`security_summary` 按角色（`production`、`development`、`role_unknown`）拆分目标，并带 `advisories_per_100_runtime`：每 100 个 runtime 安全目标中 runtime 目标（production + unknown role）上的公告数；该阶段没跑或没查到 runtime 目标时为 `null`。

## 使用地图

`--usage` 回答「这个升级到底会不会碰到我的代码？」。每个依赖都会和源码树匹配（import / `use` / `require` / 带引号的模块说明符 — 词法扫描，没有 parser，没有 regex crate）：

```console
$ deps-watch . --usage
      usage: 6 referenced, 1 not referenced (0.01s)
  [cargo] rand: 0.9 -> 0.10.4 [major] (unused)
  [cargo] serde: 1 -> 1.0.229 [patch] (used in 1 file(s))
  NOT REFERENCED [cargo] rand 0.9
```

- JSON：每个 `outdated` 条目多一个 `usage: {references, files, unused}`，另有一个顶层 `unused[]` 列出没有找到引用的依赖。不加 `--usage` 时两者为 `null`/空。
- **`unused` 只是提示，不是判决。** 匹配是词法的：alias、再导出，或者 import 名字和包名不同的包，都不会被找到。扫描没能读完整个树时（文件预算、不可读或超大文件）报告会说明 — JSON 里 `usage_complete: false`，文本里一行 `WARNING` — 这时不能信 `unused`。
- `impact: {files, modules, risk}` 给升级的涟漪排序：`risk` 为 `high`（破坏性升级且触碰 3+ 个文件）、`medium`（破坏性升级，或 5+ 个文件）、否则 `low`。文本报告只内联标 `high`。
- crate 名两种形式都匹配（`webpki-roots` → `webpki_roots`），生成的目录（`target/`、`node_modules/`、`vendor/`、……）会跳过，所以构建产物永远不算 usage。
- Java/Maven **不**检查（没有可靠的 import 语法匹配），报告为 `null`，永远不是 `unused`。
- 上限让巨大仓库也有界：20 000 个文件、单文件 1 MiB、总共 64 MiB。

## 项目组合

`--portfolio DIR` 扫描 `DIR` 下找到的每个项目（最多 5 层深、最多 200 个项目，跳过构建/VCS 目录），并汇总结果 — 回答「还有谁在用旧版本？」：

```console
$ deps-watch --portfolio ~/work
portfolio: 12 project(s) | deps 61 | outdated 54 | errors 1
  ~/work/api — deps 7 | outdated 2 | security 0 | errors 0
  ~/work/web — deps 31 | outdated 12 | security 1 | errors 0 | HAS-UNUSED

outdated across the portfolio:
  [cargo] toml: 3 project(s) behind, latest 1.2.3+spec-1.1.0
  [npm] lodash: 2 project(s) behind, latest 4.18.1

shared dependencies (same dep in 2+ projects):
  [cargo] serde: 1.0.229 ×2, 1.0.210 ×1
```

`--json` 返回 `{projects[], shared[], outdated[]}`：每个项目的计数、依赖版本及使用它的项目、以及带逐项目明细的 outdated 并集。退出码与单项目模式一致（任何项目出错 `1`，到 deadline `3`，根不是可读目录 `2`）。被发现的项目是一个边界 — `manifest::scan` 已经会递归进它，所以嵌套项目不会被重复计数。带自己 `.git` 的嵌套目录也是边界，即使顶层没有 manifest（solution wrapper、monorepo checkout）：没有它的话，一个大 clone 的嵌套 manifest 会吃掉整个预算，它的兄弟项目就永远不会出现在报告里。`shared` 覆盖**所有**直接依赖，包括已是最新的。
