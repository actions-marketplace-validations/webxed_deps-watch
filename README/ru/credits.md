# Авторы, благодарности, оформление

Часть [README на русском](../../README.ru.md).

## Авторы

- markovskiy.pavel <webxed@gmail.com>
- DeepSeek Harness & Brothers

## Благодарности

- **[CodeGraph](https://github.com/colbymchenry/codegraph)** — спасибо за идею
  графа зависимостей: транзитивный обход lockfile (`--transitive`) и карта
  использования (`--usage`) выросли из его подхода «references». Отдельное
  спасибо за открытый код и понятную архитектуру — было чему поучиться, не
  копируя ни строки.

## Оформление

| Файл | Назначение |
|---|---|
| `assets/logo-lockup-horizontal.svg` | шапка README (светлая тема) |
| `assets/logo-lockup-horizontal-dark.svg` | шапка README (тёмная, через `<picture>`) |
| `assets/logo-lockup-vertical.svg` | квадратные/стековые контексты |
| `assets/logo-mark.svg` / `logo-mark-dark.svg` | только знак, 64×64 |
| `assets/favicon.svg` | упрощение 16×16 (точка → стрелка) |
| `assets/social-preview.png` | GitHub *Settings → Social preview* (1280×640) |
| `assets/rust-logo.svg` / `rust-logo-dark.svg` | логотип Rust, ряд под заголовком (свет/тьма) |
| `assets/ferris-orig.svg` | Феррис, краб, ряд под заголовком |

Знак живёт и внутри бинарника: `deps-watch --version` и `--help` начинаются с

```console
$ deps-watch --version
●→ deps-watch 1.122.0
   9 ecosystems · no git · one binary · CLI + MCP server
```

Акцентным цветом знак окрашивается только когда stdout — настоящий терминал;
в пайпе вывод остаётся простым, поэтому логи, grep и snapshot-тесты не видят
ANSI-коды (`NO_COLOR` тоже отключает цвет).

Сторонние знаки в `assets/` нам не принадлежат: логотип Rust — Rust Foundation
(товарный знак, используется как «написано на Rust»), Феррис — Karen Rustad
Tölva ([rustacean.net](https://rustacean.net), CC0). Оба показаны маленькими и
не являются частью собственного знака проекта.

Смысл знака — «9 экосистем → один выход»: три точки-источника сходятся в
акцентный `>` (отчёт). Чернила `#2b2b2b`, акцент `#e8890c`.
