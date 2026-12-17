# Architecture and design

Part of the [deps-watch README](../README.md).

## Architecture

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

The same picture in ASCII (renders everywhere):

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

`--update` bypasses this pipeline: it only asks crates.io and the GitHub
releases API for the latest version and prints the Cargo/Git update steps.

## Design

- **No git.** Never runs git; reads local files and public APIs.
- **Direct deps only**, resolved from lockfiles when present.
- **Small dependency set**: `serde`, `serde_json`, `toml`, `serde_yaml`, `rustls`,
  `webpki-roots`, `ring` (SHA-256 for upgrade manifests). HTTPS is `rustls` + a
  hand-written HTTP/1.1 client — no reqwest/hyper/tokio.
- **`#![forbid(unsafe_code)]`**.
