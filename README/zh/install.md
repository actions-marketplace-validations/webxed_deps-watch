# 安装 deps-watch

属于 [deps-watch README 中文版](../../README.zh.md)。

## 安装

crate 在 crates.io 上：[`deps-watch`](https://crates.io/crates/deps-watch)。

### Cargo（需要 Rust 工具链）

需要 Rust 1.100.1+。二进制会放到 `~/.cargo/bin`，Cargo 会把它留在 `PATH` 里：

```bash
cargo install deps-watch --locked
deps-watch --version
```

升级已安装的版本时，用同样的命令加 `--force`。`deps-watch --update` 会检查 crates.io 和 GitHub 上有没有更新的 release，并打印 Cargo/Git 的升级步骤，但不会改动任何东西。

### 预编译二进制（不需要 Rust 工具链）

从 [latest release](https://github.com/webxed/deps-watch/releases/latest) 取对应平台的压缩包：

| 平台 | 资产 |
|---|---|
| Linux x86_64 | `deps-watch-<ver>-x86_64-unknown-linux-gnu.tar.gz` |
| Linux ARM64 | `deps-watch-<ver>-aarch64-unknown-linux-gnu.tar.gz` |
| Linux static (musl) | `deps-watch-<ver>-x86_64-unknown-linux-musl.tar.gz` |
| Windows x86_64 | `deps-watch-<ver>-x86_64-pc-windows-msvc.zip` |
| macOS Intel | `deps-watch-<ver>-x86_64-apple-darwin.tar.gz` |
| macOS Apple Silicon | `deps-watch-<ver>-aarch64-apple-darwin.tar.gz` |

**Linux / macOS**

```bash
tar xzf deps-watch-v1.99.0-x86_64-unknown-linux-gnu.tar.gz
mkdir -p ~/.local/bin
install -m 755 deps-watch-v1.99.0-x86_64-unknown-linux-gnu/deps-watch ~/.local/bin/
export PATH="$HOME/.local/bin:$PATH"        # add to ~/.profile to keep it
deps-watch --version
```

**Windows (PowerShell)**

```powershell
Expand-Archive deps-watch-v1.99.0-x86_64-pc-windows-msvc.zip -DestinationPath $env:USERPROFILE\bin\deps-watch
$env:PATH = "$env:USERPROFILE\bin\deps-watch;$env:PATH"
setx PATH "$env:USERPROFILE\bin\deps-watch;$env:PATH"   # persist for new shells
deps-watch.exe --version
```

每个压缩包由 GitHub Actions 从带 tag 的 commit 构建，里面还包含 `README.md`、`README.ru.md` 和 `LICENSE`。不会安装到系统级位置，也不触碰 registry 或管理员权限 — 它就是一个静态二进制。

### 从源码构建

需要 Rust 1.100.1+。没有 unsafe 代码（`#![forbid(unsafe_code)]`）。

```bash
git clone https://github.com/webxed/deps-watch
cd deps-watch
cargo build --release          # -> target/release/deps-watch
cargo install --path .         # optional: into ~/.cargo/bin
```

### 运行检查

本地和 CI 运行同样的关卡：格式化、把 warning 当错误的 lint、测试、把 warning 当错误的 rustdoc，以及可选的 release 构建。

```bash
scripts/test.sh                # Linux/macOS (also Git Bash on Windows)
scripts/test.sh --release      # additionally build the release binary
```

```powershell
./scripts/test.ps1             # Windows PowerShell 5.1+ / PowerShell 7
./scripts/test.ps1 -Release
```

在 Windows 上，`scripts\test.cmd` 会优先用 `pwsh`，否则退回 Windows PowerShell。CI 在 Ubuntu、macOS 和 Windows 上跑同样的检查，还有一个 PowerShell 专用的 Windows job 和一个 MSRV（`1.100.1`）检查。

### 确认能用

```bash
deps-watch --version           # ●→ deps-watch 1.122.0
deps-watch --help              # 所有 flag、退出码和集成目标
```

然后把它接入你的 agent，例如 `deps-watch mcp-config --target zed`（或 `claude`、`vscode`、`codex`、`opencode`、`dsh`）。

### pre-commit hook

仓库提供 [`.pre-commit-hooks.yaml`](../../.pre-commit-hooks.yaml)，包含两个 hook：`deps-watch`（安全门，`--fail-on-severity high`）和 `deps-watch-audit`（`--audit --fail-on-audit`）。

```yaml
repos:
  - repo: https://github.com/webxed/deps-watch
    rev: v1.125.0
    hooks:
      - id: deps-watch
```

`language: rust` 会从 checkout 构建二进制，所以跑 hook 的机器需要有 cargo；`files` 把 hook 限制在 manifest 和 lockfile 的改动上，hook 扫描项目根（`pass_filenames: false`）。细节和参数覆盖见：[CI-RECIPES.md · pre-commit](../../CI-RECIPES.md#pre-commit)。
