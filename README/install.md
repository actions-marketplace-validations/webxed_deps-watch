# Install deps-watch

Part of the [deps-watch README](../README.md).

## Install

The crate lives on crates.io: [`deps-watch`](https://crates.io/crates/deps-watch).

### Cargo (needs a Rust toolchain)

Requires Rust 1.100.1+. The binary lands in `~/.cargo/bin`, which Cargo keeps on
`PATH`:

```bash
cargo install deps-watch --locked
deps-watch --version
```

Re-run the same command with `--force` to upgrade an existing install.
`deps-watch --update` checks crates.io and GitHub for a newer release and prints
the Cargo and Git update steps without changing anything.

### Prebuilt binary (no Rust toolchain needed)

Grab the archive for your platform from the
[latest release](https://github.com/webxed/deps-watch/releases/latest):

| Platform | Asset |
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

Each archive is built by GitHub Actions from the tagged commit and also contains
`README.md`, `README.ru.md` and `LICENSE`. Nothing is installed system-wide and
no registry or admin rights are touched — it is a single static binary.

### From source

Requires Rust 1.100.1+. No unsafe code (`#![forbid(unsafe_code)]`).

```bash
git clone https://github.com/webxed/deps-watch
cd deps-watch
cargo build --release          # -> target/release/deps-watch
cargo install --path .         # optional: into ~/.cargo/bin
```

### Running the checks

The same gates run locally and in CI: formatting, lints with warnings denied,
tests, rustdoc with warnings denied, and an optional release build.

```bash
scripts/test.sh                # Linux/macOS (also Git Bash on Windows)
scripts/test.sh --release      # additionally build the release binary
```

```powershell
./scripts/test.ps1             # Windows PowerShell 5.1+ / PowerShell 7
./scripts/test.ps1 -Release
```

On Windows `scripts\test.cmd` picks `pwsh` when present and falls back to
Windows PowerShell. CI runs the same checks on Ubuntu, macOS and Windows, a
PowerShell-specific Windows job, and an MSRV (`1.100.1`) check.

### Check it works

```bash
deps-watch --version           # ●→ deps-watch 1.122.0
deps-watch --help              # every flag, exit code and integration target
```

Then wire it into your agent, for example
`deps-watch mcp-config --target zed` (or `claude`, `vscode`, `codex`, `opencode`,
`dsh`).

### pre-commit hook

The repository ships [`.pre-commit-hooks.yaml`](../.pre-commit-hooks.yaml) with two hooks: `deps-watch`
(security gate, `--fail-on-severity high`) and `deps-watch-audit` (`--audit --fail-on-audit`).

```yaml
repos:
  - repo: https://github.com/webxed/deps-watch
    rev: v1.125.0
    hooks:
      - id: deps-watch
```

`language: rust` builds the binary from the checkout, so the machine running the hook needs cargo;
`files` limits the hook to manifest and lockfile changes, and the hook scans the project root
(`pass_filenames: false`). Details and argument overrides: [CI-RECIPES.md · pre-commit](../CI-RECIPES.md#pre-commit).
