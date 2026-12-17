# Установка deps-watch

Часть [README на русском](../../README.ru.md).

## Установка

Крейт опубликован на crates.io: [`deps-watch`](https://crates.io/crates/deps-watch).

### Cargo (нужен Rust-тулчейн)

Нужен Rust 1.100.1+. Бинарник ставится в `~/.cargo/bin`, который Cargo держит в
`PATH`:

```bash
cargo install deps-watch --locked
deps-watch --version
```

Обновить уже установленную версию — та же команда с `--force`.
`deps-watch --update` проверяет crates.io и GitHub на наличие новой версии и печатает
шаги обновления через Cargo и Git, ничего не меняя самостоятельно.

### Готовый бинарник (Rust-тулчейн не нужен)

Скачайте архив под свою платформу со страницы
[последнего релиза](https://github.com/webxed/deps-watch/releases/latest):

| Платформа | Ассет |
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
export PATH="$HOME/.local/bin:$PATH"        # допишите в ~/.profile, чтобы закрепить
deps-watch --version
```

**Windows (PowerShell)**

```powershell
Expand-Archive deps-watch-v1.99.0-x86_64-pc-windows-msvc.zip -DestinationPath $env:USERPROFILE\bin\deps-watch
$env:PATH = "$env:USERPROFILE\bin\deps-watch;$env:PATH"
setx PATH "$env:USERPROFILE\bin\deps-watch;$env:PATH"   # закрепить для новых оболочек
deps-watch.exe --version
```

Каждый архив собирает GitHub Actions из помеченного коммита; внутри также
`README.md`, `README.ru.md` и `LICENSE`. Ничего не ставится в систему, права
администратора и реестр не затрагиваются — это один статический бинарник.

### Из исходников

Нужен Rust 1.100.1+. Код без `unsafe` (`#![forbid(unsafe_code)]`).

```bash
git clone https://github.com/webxed/deps-watch
cd deps-watch
cargo build --release          #  -> target/release/deps-watch
cargo install --path .         # по желанию: в ~/.cargo/bin
```

### Запуск проверок

Те же гейты, что и в CI: форматирование, линты с запретом предупреждений,
тесты, rustdoc с `-D warnings` и опциональная release-сборка.

```bash
scripts/test.sh                # Linux/macOS (и Git Bash на Windows)
scripts/test.sh --release      # плюс сборка release-бинаря
```

```powershell
./scripts/test.ps1             # Windows PowerShell 5.1+ / PowerShell 7
./scripts/test.ps1 -Release
```

На Windows `scripts\test.cmd` берёт `pwsh`, если он есть, иначе откатывается
на Windows PowerShell. CI гоняет те же проверки на Ubuntu, macOS и Windows,
отдельную PowerShell-джобу и проверку MSRV (`1.100.1`).

### Проверка

```bash
deps-watch --version           # ●→ deps-watch 1.122.0
deps-watch --help              # все флаги, коды выхода и цели интеграции
```

Дальше подключите к своему агенту, например
`deps-watch mcp-config --target zed` (или `claude`, `vscode`, `codex`,
`opencode`, `dsh`).

### pre-commit-хук

В репозитории лежит [`.pre-commit-hooks.yaml`](../../.pre-commit-hooks.yaml) с двумя хуками: `deps-watch`
(гейт по advisory, `--fail-on-severity high`) и `deps-watch-audit` (`--audit --fail-on-audit`).

```yaml
repos:
  - repo: https://github.com/webxed/deps-watch
    rev: v1.125.0
    hooks:
      - id: deps-watch
```

`language: rust` собирает бинарник из чекаута, так что на машине нужен cargo; `files` ограничивает
хук изменениями манифестов и локов, а сканируется корень проекта (`pass_filenames: false`).
Подробности и переопределение аргументов: [CI-RECIPES.md · pre-commit](../../CI-RECIPES.md#pre-commit).
