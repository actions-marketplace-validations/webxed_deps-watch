# 作者、致谢与品牌

属于 [deps-watch README 中文版](../../README.zh.md)。

## 作者

- markovskiy.pavel <[EMAIL_REDACTED]>
- DeepSeek Harness & Brothers

## 致谢

- **[CodeGraph](https://github.com/colbymchenry/codegraph)** — 感谢它的依赖图思路：传递 lockfile 遍历（`--transitive`）和计划中的 usage map（`--usage`）都源自它的 “references” 方法。也感谢它保持代码开放、可读 — 有很多可以学习，而没有复制任何一行。

## 品牌

| 文件 | 用途 |
|---|---|
| `assets/logo-lockup-horizontal.svg` | README 页头（浅色） |
| `assets/logo-lockup-horizontal-dark.svg` | README 页头（深色，通过 `<picture>`） |
| `assets/logo-lockup-vertical.svg` | 方形 / 堆叠场景 |
| `assets/logo-mark.svg` / `logo-mark-dark.svg` | 只有 mark，64×64 |
| `assets/favicon.svg` | 16×16 简化版（点 → 箭头） |
| `assets/social-preview.png` | GitHub *Settings → Social preview*（1280×640） |
| `assets/rust-logo.svg` / `rust-logo-dark.svg` | Rust 标志，README 页脚行（浅色/深色） |
| `assets/ferris-orig.svg` | 螃蟹 Ferris，README 页脚行 |

这个 mark 也内嵌在二进制里：`deps-watch --version` 和 `--help` 会这样开头

```console
$ deps-watch --version
●→ deps-watch 1.122.0
   9 ecosystems · no git · one binary · CLI + MCP server
```

只有当 stdout 是真正的终端时，mark 才会用强调色；管道输出保持纯文本，这样日志、grep 和快照测试永远看不到 ANSI 码（`NO_COLOR` 也会禁用它）。

`assets/` 里的第三方标志不是我们的：Rust logo 属于 Rust Foundation（商标，用来表示 “written in Rust”），Ferris 的作者是 Karen Rustad Tölva（[rustacean.net](https://rustacean.net)，CC0）。两者都显示得很小，也不属于项目自己的 mark。

mark 表达的是 “9 ecosystems → one output”：三个源点汇聚成强调色的 `>`（报告）。墨色 `#2b2b2b`，强调色 `#e8890c`。
