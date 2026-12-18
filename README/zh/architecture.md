# 架构与设计

属于 [deps-watch README 中文版](../../README.zh.md)。

## 架构

```mermaid
flowchart TD
    CLI["CLI<br/>deps-watch &lt;project&gt; [flags]"] --> SCAN
    MCP["MCP server<br/>deps-watch mcp · JSON-RPC over stdio"] --> SCAN

    SCAN["<b>scan.rs</b> — orchestrator<br/>progress → stderr · --timeout / --max-time · parallel workers"]

    SCAN --> M["<b>1 · manifest.rs</b><br/>parse manifests of 9 ecosystems<br/>lockfiles → transitive graph<br/><b>usage.rs</b> (--usage) → source refs"]
    M --> R["<b>2 · registry.rs</b><br/>latest version per dependency"]
    R --> S["<b>3 · security.rs</b> (--security)<br/>OSV.dev advisories · --transitive"]
    S --> C["<b>4 · changelog.rs</b> (--changelogs)<br/>CHANGELOG from the dep's GitHub repo"]

    CACHE[("cache.rs<br/>on-disk TTL cache")] <-.-> R
    NEX["nexus.rs<br/>--nexus / --cargo-registry<br/>mirror discovery"] -.-> R

    R ==> H
    S ==> H
    C ==> H
    H["<b>http.rs</b><br/>rustls · HTTP/1.1 keep-alive pool<br/>proxy: socks5 / socks4a / http / https<br/>--ca-cert · redirects · 32 MiB body cap"]
    H ==> NET[("crates.io · PyPI · npm · pub.dev · Go proxy<br/>Packagist · NuGet · RubyGems · Maven Central<br/>OSV.dev · GitHub · Nexus mirrors")]

    C --> OUT["<b>Report</b><br/>stdout: text / --json (JSON Schema)<br/>stderr: progress<br/>exit: 0 ok · 1 errors · 2 usage · 3 timed out"]
```

同一张图用 ASCII 表示（在哪里都能渲染）：

```text
 ENTRY      CLI  deps-watch <project> [flags]
            MCP  deps-watch mcp          (JSON-RPC 2.0 over stdio)
                              │
                              ▼
 ORCHESTRATOR  scan.rs
               progress → stderr · --timeout/--max-time · parallel workers
                              │
                              ▼
 1 · MANIFESTS   manifest.rs
                 parse Cargo.toml / package.json / pom.xml / Gemfile / …
                 → direct deps;  lockfiles → transitive graph
                 usage.rs (--usage) → source references per dep
                              │
                              ▼
 2 · REGISTRIES  registry.rs ◄── cache.rs (on-disk TTL)
                 latest version    nexus.rs (--nexus / --cargo-registry
                 per dependency              mirror discovery)
                              │
                              ▼
 3 · SECURITY    security.rs  (--security)
                 OSV.dev advisories · --transitive → whole lockfile graph
                              │
                              ▼
 4 · CHANGELOGS  changelog.rs (--changelogs)
                 CHANGELOG snippet from the dep's GitHub repo
                              │
        stages 2–4 go through ▼
 NETWORK       http.rs
               rustls · HTTP/1.1 keep-alive pool · redirects · 32 MiB cap
               proxy: socks5 / socks4a / http / https · --ca-cert
                              │
                              ▼
               crates.io · PyPI · npm · pub.dev · proxy.golang.org
               Packagist · NuGet · RubyGems · Maven Central
               OSV.dev · raw.githubusercontent.com · Nexus mirrors
                              │
                              ▼
 REPORT        stdout: text | --json (validated by JSON Schema)
               stderr: progress
               exit:   0 ok · 1 lookup errors · 2 usage · 3 timed out
                       · 4 policy violation
```

`--update` 绕过这条流水线：它只向 crates.io 和 GitHub releases API 询问最新版本，并打印 Cargo/Git 的升级步骤。

## 设计

- **无 git。** 从不运行 git；读取本地文件和公共 API。
- **只算直接依赖**，有 lockfile 时按 lockfile 解析。
- **依赖集很小**：`serde`、`serde_json`、`toml`、`serde_yaml`、`rustls`、`webpki-roots`、`ring`（升级 manifest 用 SHA-256）。HTTPS 由 `rustls` 加手写的 HTTP/1.1 客户端完成 — 没有 reqwest/hyper/tokio。
- **`#![forbid(unsafe_code)]`**。
