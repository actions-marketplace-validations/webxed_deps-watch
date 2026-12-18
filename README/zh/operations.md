# 增量运行、代理与镜像、schema 与缓存

属于 [deps-watch README 中文版](../../README.zh.md)。

## 增量运行

`--state FILE` 会按项目记住上一次的报告，连同扫描器实际读到的输入的 fingerprint 和扫描选项。没变的项目复用已存报告，所以在大项目组合上重复运行几乎瞬时完成：


```console
$ deps-watch --portfolio ~/work --state ~/.cache/deps-watch/state.json
$ deps-watch --portfolio ~/work --state ~/.cache/deps-watch/state.json
incremental: 12 reused, 0 scanned
```

- 同一项目上，冷跑 2.83 s，热跑 0.01 s。
- fingerprint 覆盖树里任意位置的每个 manifest、lockfile 和 props 文件（`Directory.Packages.props`、`requirements*.txt`、……），以及每个源文件 — 全部按内容哈希，所以任何地方的编辑都会让条目失效。`--security`/`--transitive`/`--usage`/`--changelogs` 也是 key 的一部分，所以切换 flag 永远不会复用一个缺少那些章节的报告。
- **陈旧有上限。** registry 的 “latest” 版本和 OSV advisory 会自己变，所以条目在 `--state-ttl` 秒后过期（默认 1 小时）。`--state-ttl 0` 完全禁用复用。
- **只存干净的报告。** 带 registry 错误、OSV 错误或截断（`timed_out`）的扫描报告永不被缓存：一次抖动不能变成永久的答案。
- `--no-cache` 同时绕过 state 和 registry/changelog 缓存（会有提示）：「问网络」和「复用存下的答案」是矛盾的。
- 缺失或损坏的 state 文件会被忽略（只是跑一次完整扫描）；文件原子替换，保存失败会被报告而不是悄悄丢掉。
- `--incremental` 是同一件事，state 放在默认缓存目录。

## 代理与 registry 镜像

- `--proxy URL` 把所有 HTTPS 请求走 SOCKS5 / SOCKS4a / HTTP / HTTPS (CONNECT) 出口代理；凭据写在 URL 里（`socks5://user:pass@host:1080`）。没有 `--proxy` 时，用 `HTTPS_PROXY`、`ALL_PROXY`、`HTTP_PROXY`。
- 本地资源**不走**代理。零配置探测会把单标签主机（`nexus`、`goproxy`）、`.local`/`.internal`/`.intranet`/`.lan`/`.corp`/`.home` 名字、以及 loopback/私有/链路本地地址保留在直连路径上。`--cargo-registry` 的 base、所有从 `--nexus` 采用的镜像、以及 `--metrics-push` 的接收端会自动登记。
- `--no-proxy LIST` 添加显式直连规则（`nexus.corp`、`10.0.0.0/8`、`.local`、`*.example.com`、`registry.local:8443`，或 `*` 表示所有）。没有 `--no-proxy` 时用 `NO_PROXY`/`no_proxy`，然后 `.deps-watch.toml` 里的 `no_proxy`；CLI 列表优先于两者。
- `--proxy-all` 代理所有主机，禁用自动 LAN 探测；显式 `--no-proxy` 规则仍然生效。
- `--resolve HOST:PORT:IP` 给直连路径把一个名字映射到固定地址（像 `curl --resolve`），例如 `--resolve nexus.corp:443:10.0.0.5`；可重复。IP 字面量目标会忽略它。代理端点本身用名字时也适用。IPv6 字面量可以加方括号（`[fd00::1]:443:…`）。
- `--dns-server IP[:PORT]`（可重复或用逗号分隔，IPv6 用方括号，默认端口 53）把**直连**目标的解析发给自定义 resolver；`--dns-search DOMAIN` 给短名追加后缀（`goproxy` → `goproxy.corp.local`，然后裸名）。没有这些 flag 时 `DEPS_WATCH_DNS` 和 `DEPS_WATCH_DNS_SEARCH` 填同样的槽位，再然后 `.deps-watch.toml` 的 `dns_servers`/`dns_search`；CLI 优先。
  - 自定义 resolver 只作用于直连路径。走代理的目标由代理解析（SOCKS5 domain / CONNECT），代理端点本身永远用系统 resolver，所以坏掉的 DNS 服务器永远不会掐断出口。
  - `NXDOMAIN` 是终局 — 不回落系统 resolver。如果所有配置的服务器都不应答（传输失败/超时），最后才用系统 resolver。
  - resolver 说纯 UDP DNS（每台服务器两次尝试，然后下一台），响应截断时用 TCP 重试，跟随 CNAME 并按 TTL 缓存答案。
- 直连路径在 `--resolve` 和自定义 resolver **之间**查系统 `hosts` 文件：IP 字面量 → `--resolve` → hosts → 自定义 DNS → 系统。所以 `hosts` 里的本地名字（Nexus、goproxy、Pushgateway）即使配置了自定义 DNS 也照样能用。`--hosts-file PATH`、`DEPS_WATCH_HOSTS` 或 `.deps-watch.toml` 里的 `hosts_file` 指向别处；CLI 优先。
- `--dns-tls`（或 `tls://` 服务器前缀，如 `tls://1.1.1.1:853`）在 853 端口说 DNS-over-TLS。服务器按 IP 验证，所以证书必须带 IP SAN（公共 resolver 都有）；`DEPS_WATCH_DNS_TLS=1` 或 `dns_tls = true` 为 CI 和配置启用。DNS-over-HTTPS 有意不实现 — 它需要二进制 HTTP 响应，手写客户端不支持。
- 每台服务器保持自己的传输，所以 plain 和 TLS 服务器可以混用：`--dns-server 10.0.0.53,tls://1.1.1.1`。`--no-dns-tls` 强制 plain DNS，即使 `dns_tls = true`；`DEPS_WATCH_DNS_TLS` 接受 `1/true/yes/on` 和 `0/false/no/off`，CLI 优先于两者。
- `--cargo-registry URL` 查询 cargo **sparse registry**（例如 Sonatype Nexus Cargo proxy，`sparse+https://…/repository/cargo-proxy/`），而不是 crates.io API。
- `--nexus URL` 读 Nexus 的 repositories API（`GET /service/rest/v1/repositories`），把 proxy 仓库采用为各格式的镜像（npm、PyPI、NuGet、RubyGems、Cargo、Go）；PyPI 用 simple index，Cargo 用 sparse index，其余用它们原生的 API 路径。
- 镜像只在*传输*失败（connect/DNS/TLS/读写）时停用 5 分钟。HTTP 应答 — 404（它不托管那个包）、401、503 — 说明镜像活着，会继续用。

## JSON schema 与缓存

- `deps-watch schema` 打印 `--json` 报告的 JSON Schema（也内嵌在 `src/report.schema.json`）。
- Registry 响应缓存到磁盘（默认：Windows 上 `LOCALAPPDATA`，其他 `XDG_CACHE_HOME`/`~/.cache`，可用 `--cache-dir DIR` 覆盖），TTL 1 小时（`--cache-ttl SECS`）；`--no-cache` 禁用它。缓存命中会在进度里显示 `[cached]`。同一目录和 TTL 也存 changelog 缓存（`changelog-cache.json`）。

什么被缓存、什么不：

| 数据 | 缓存 | 新鲜度 |
|---|---|---|
| 项目 manifest 和 lockfile | 否 | **每次**运行都从磁盘重读 |
| Registry “latest version” 响应 | 是 — key `eco:source:name`，默认 TTL 1 h | 最多滞后一个 TTL；要绝对新鲜用 `--no-cache` / `--cache-ttl 0` |
| OSV 公告（`--security`） | 否 | 总是实时 |
| Changelog（`--changelogs`） | 是 — `changelog-cache.json`，同样的 TTL；miss 也会缓存 | 最多复用一个 TTL；每个窗口每个仓库最多探测一次 |
| 报告本身 | 否 | 每次运行重新构建 |

本地文件永不缓存，所以即使缓存是热的，在项目里改一个依赖会立刻生效 — 缓存只影响比较里 `latest` 那一侧的新鲜度。缓存 key 包含数据源（`public` / `mirror:<url>` / `cargo-registry:<url>`），所以切换 registry 永远不会有旧版本。
