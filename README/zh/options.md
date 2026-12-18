# 选项、策略矩阵与退出码

属于 [deps-watch README 中文版](../../README.zh.md)。

## 选项

`--waivers` 读取：

```toml
[[waiver]]
fingerprint = "cargo:lodash:GHSA-xxxx"
reason = "not reachable in our build"
owner = "platform"
expires = "2026-12-31"  # ISO date, UTC; omit for no expiry
```

waiver 可以不针对某个 fingerprint，而是针对一条命名的策略规则：`rule = "no-gpl"`（该规则在 `--policy` 里带 `id = "no-gpl"`）。`fingerprint` 和 `rule` 只能设一个，不能同时；针对规则需要 `--policy`。

`.deps-watch.toml`（在项目根或工作目录里，或 `--config FILE`）提供默认值；CLI flag 永远优先：

```toml
waivers = "security-waivers.toml"
format = "sarif"
max_age_days = 30
adaptive_aging = false
max_major = 10
deny_license = "GPL-3.0, AGPL-3.0"
host_gap_ms = 50
no_discover_mirrors = true
no_proxy = "nexus.corp,10.0.0.0/8,.local"
resolve = ["nexus.corp:443:10.0.0.5"]
dns_servers = ["10.0.0.53", "[fd00::53]:5353"]
dns_search = ["corp.local"]

[ecosystem_max_major]
cargo = 2
npm = 5
```

| 选项 | 说明 |
|---|---|
| `<project>` | 要扫描的项目根（必需） |
| `--json` | stdout 上的机器可读报告；进度仍走 stderr |
| `--changelogs` | 为过时依赖抓 changelog（只限 JSON 输出） |
| `--security` | 按当前版本查 OSV.dev advisory |
| `--audit` | 合并审计：advisory、unmaintained/yanked/deprecated 依赖、按表达式分组的许可证（`licenses_by_id` / `LICENSES` 段；隐含 `--security`；加 `--transitive` 看 lockfile 图） |
| `--deny-license LIST` | 与 `--audit` 同用：标出匹配逗号分隔 SPDX id 的许可证（`OR` 任一分支命中即拒绝） |
| `--allow-license LIST` | 与 `--audit` 同用：标出*不*匹配列表的许可证（SPDX id 或分组 `permissive`、`weak-copyleft`、`copyleft`）。会求值 SPDX 表达式（`AND` 要求全部算符，`OR` 任一分支），设了 allow-list 时未知或未发布的许可证也算命中 |
| `--fail-on-audit` | `--audit` 有任何 finding 时退出 4 |
| `--metrics-file FILE` | 写 Prometheus 文本 exposition 文件（node_exporter textfile collector） |
| `--metrics-push URL` | 把 exposition POST 到 Pushgateway / VictoriaMetrics URL |
| `--metrics-label NAME` | `project` metric label 的值（默认：项目目录名） |
| `--baseline FILE` | 和之前的 `--json` 报告对比 finding |
| `--write-baseline FILE` | 把当前报告写成 `--json` baseline，供以后 `--baseline FILE` 用 |
| `--waivers FILE` | 从 delta 和 `--fail-on-*` 门里压掉被 waiver 的 fingerprint 或命名策略规则；报告过期条目 |
| `--format FMT` | `text`（默认）、`json`、`sarif`、`cyclonedx`、`html`、`markdown`、`github`、`junit`、`openvex` |
| `--badge FILE` | 写一个自包含的 shields 风格 SVG 概括本次扫描（advisory 数、审计发现、按最严重级别上色；扫描不完整时灰色） |
| `--badge-json FILE` | 为同样的摘要写 shields.io endpoint JSON（`schemaVersion`、`label`、`message`、`color`） |
| `--max-age-days N` | 报告开启超过 N 天的 finding（需要 `--state`） |
| `--trend` | 从 `--state` 历史报告 open-finding 趋势：open 数、超过 30/90 天、中位开启时长、解决数和中位修复时长（需要 `--state` 和 `--security`/`--audit`）；输出为 `trend{}` |
| `--sla SPEC` | 按严重级别的 SLA（天），例如 `critical=7,high=30,moderate=90,low=180`（需要 `--state`）；报告为 `sla{}` |
| `--sbom-diff FILE` | 拿当前依赖和之前的 CycloneDX 文档对比 |
| `--sbom FILE` | 从 CycloneDX 或 SPDX 2.x JSON SBOM 读依赖：每个带受支持 `purl` 的 component/package 都当作依赖来扫描（purl 没带版本时 SPDX 回落到 `versionInfo`），所以没有 manifest 的项目也能查 |
| `--changed-files FILE` | 本 PR 改到的 manifest（换行或 NUL 分隔，例如来自 `git diff --name-only`）；在 `markdown`、`github`、`json` 里标明。`-` 读 stdin |
| `--fail-on-new` | `--baseline` 报告新 finding 时退出 4 |
| `--fail-on-severity L` | finding 处于/高于 `low`/`moderate`/`high`/`critical` 时退出 4 |
| `--fail-on-unknown` | `--security` 留下任何 unknown/skipped 检查（故障、超时、截断）时退出 4 |
| `--fail-on-sla` | finding 超过它的严重级别 SLA 时退出 4（需要 `--sla`） |
| `--min-cvss N` | finding 的 CVSS v3.1 base score `>= N` 时退出 4（0–10；需要 `--security`/`--audit`） |
| `--epss` | 给 advisory 附上 FIRST.org EPSS 估计：`security[].vulns[].epss`，含 30 天利用概率和百分位；需要 `--security`/`--audit` |
| `--min-epss N` | finding 的 EPSS 概率 `>= N` 时退出 4（0–1；隐含 `--epss`） |
| `--policy FILE` | 策略矩阵：针对严重级别、CVSS 和包/advisory glob 的 INFO/WARN/FAIL 规则，可选的命名规则 `id`，ANY/ALL 聚合，按状态设退出码（需要 `--security`/`--audit`；见[策略矩阵](#策略矩阵)） |
| `--max-major N` | 待升级 major 超过 N 个时退出 4（可按生态用 `[ecosystem_max_major]`） |
| `--config FILE` | 从 `.deps-watch.toml` 读默认值 |
| `--host-gap-ms N` | 对同一主机的请求最小间隔（默认 20；0 禁用） |
| `--no-discover-mirrors` | 忽略 `.cargo/config.toml` 的 registry 重定向 |
| `--transitive` | 检查整个 lockfile 图（需要 `--security` 或 `--audit`；更慢） |
| `--scope SCOPE` | 报告哪种角色的依赖：`runtime`（默认；保留 production 和 role-unknown 的包，去掉确认 `dev: true` 的）、`dev`（只留 development-only 的包）或 `all`（每个声明） |
| `--production-only` | `--scope runtime` 的别名（别名 `--exclude-dev`） |
| `--respect-gitignore` | 跳过被项目根 `.gitignore` 忽略的 manifest（简单的子集：名字、锚定路径、`dir/`、`*`/`?` glob）；默认关闭，好让历史扫描不变 |
| `--exclude PATTERN` | 跳过匹配 PATTERN 的 manifest，gitignore 风格（可重复或逗号分隔），独立于 `--respect-gitignore`；用它排除 vendored clone 和 fixture |
| `--usage` | 画出每个依赖在哪里被 import/用；零引用的依赖标 `unused` |
| `--portfolio DIR` | 扫描 DIR 下每个项目并汇总（共享依赖、outdated 并集） |
| `--state FILE` | 增量模式：跳过输入没变的项目（受 `--state-ttl` 限制） |
| `--incremental` | 同上，state 文件放在默认缓存目录 |
| `--state-ttl SECS` | 已存报告的复用窗口（默认 3600；`0` = 永不复用） |
| `--timeout SECS` | 每个请求的超时，connect+read+write（默认 20） |
| `--max-time SECS` | 软性总期限，在工作项之间检查；剩余工作被截断（退出 3） |
| `--proxy URL` | 出口代理：`socks5://`、`socks4a://`、`http://`、`https://`；凭据内联 |
| `--no-proxy LIST` | 直连的主机/CIDR，绕过代理（`nexus.corp,10.0.0.0/8,.local`） |
| `--proxy-all` | 代理所有主机；禁用自动 LAN 探测 |
| `--resolve HOST:PORT:IP` | 直连的静态 IP（像 `curl --resolve`）；可重复 |
| `--dns-server IP[:PORT]` | 直连的自定义 DNS；可重复或逗号分隔；`tls://` 前缀给每台服务器启 DoT（IPv6 用方括号，默认端口 53） |
| `--dns-search DOMAIN` | 直连路径上给短名追加的搜索后缀；逗号分隔 |
| `--dns-tls` | 在 853 端口用 DNS-over-TLS 解析；服务器也可以写 `tls://1.1.1.1` |
| `--no-dns-tls` | 即使配置里 `dns_tls = true` 也强制 plain DNS |
| `--hosts-file PATH` | 直连路径查询的 hosts 文件（默认：系统 hosts） |
| `--ca-cert PEM` | TLS 的额外 CA bundle（企业 CA） |
| `--cargo-registry URL` | Cargo sparse registry（例如 Nexus Cargo proxy） |
| `--nexus URL` | 从 Sonatype Nexus 实例发现镜像 |
| `--no-cache` | 禁用磁盘上的 registry 和 changelog 缓存 |
| `--cache-ttl SECS` | 缓存的 TTL（秒），0 禁用（默认 3600） |
| `--cache-dir DIR` | 缓存目录（默认：OS 缓存目录） |
| `--quiet`、`-q` | 抑制进度输出 |
| `--help`、`-h` | 显示完整帮助 |
| `--version`、`-V` | 显示版本 |
| `--update [--json]` | 检查 crates.io 和 GitHub 上有没有新 release 并打印 Cargo/Git 升级步骤；`--offline` 跳过网络 |

只有 `deps-watch` 会打印帮助。未知选项打印提示并退出 2；缺少选项值会打印提示并保留默认值，所以命令的其余部分照样运行。

### 策略矩阵

`--policy FILE` 用一个小小的规则文件替换单层严重级别门。每条规则把一个条件映射到一个**状态**（`info`、`warn` 或 `fail`），状态带退出码（`fail` 默认 = 4，`info`/`warn` = 0）：

```toml
# deps-watch.policy.toml
mode = "any"            # any (worst matching state) or all (rules that match every finding)

[exit]
info = 0
warn = 0
fail = 4

[[rule]]
state = "fail"
severity = "critical"   # severity is a floor: matches critical and above

[[rule]]
state = "fail"
cvss = 9.0              # CVSS v3.1 base score floor

[[rule]]
id = "no-gpl"
state = "warn"
package = "openssl*"    # case-insensitive glob on the package name

[[rule]]
state = "info"
severity = "moderate"
```

规则内的每个条件都必须成立（`severity`/`cvss` 下界，`ecosystem`/`package`/`advisory` 是带 `*` 和 `?` 的大小写无关 glob）。规则可以带唯一 `id`；waiver 可以针对它（`rule = "no-gpl"`），`policy:` 摘要会列出匹配的 rule id。`mode = "any"` 报告任意匹配 finding 的最差状态；`all` 报告匹配*每个* finding 的规则中最差状态。被 waiver 的 finding 会被排除，和其他门一样。坏文件或坏规则算用法错误（退出 2）。

## 退出码

| 代码 | 含义 |
|---|---|
| 0 | 成功 |
| 1 | 有些查询失败（registry 或 OSV） |
| 2 | 用法无效 / 参数错误 |
| 3 | `--max-time` 期限截断了扫描 |
| 4 | 策略违规（`--fail-on-new` / `--fail-on-severity` / `--fail-on-audit` / `--max-major` / `--min-cvss`），或 `upgrade check` 发现 drift/tampering。`--policy` 用它自己的 `[exit]` 映射（`fail` 默认 = 4） |
