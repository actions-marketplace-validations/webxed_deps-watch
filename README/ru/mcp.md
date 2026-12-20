# MCP-сервер и agent skill

Часть [README на русском](../../README.ru.md).

## MCP

`deps-watch mcp` говорит на JSON-RPC 2.0 по stdio.

### Zed и любой MCP-клиент, которому достаточно команды

Бинарь ставится один раз, дальше клиент просто запускает его — фоновый процесс держать не нужно:

```bash
cargo install deps-watch --locked
deps-watch mcp-config --target zed   # печатает JSON ниже с абсолютным путём
```

```json
{
  "context_servers": {
    "deps-watch": { "command": "deps-watch", "args": ["mcp"] }
  }
}
```

В Zed: **Settings → AI → MCP Servers → Add Local Server**, вставить блок, индикатор станет
зелёным. В MCP-реестре сервер зарегистрирован как `io.github.webxed/deps-watch`.

Тот же сервер есть в npm как [`deps-watch-mcp`](https://www.npmjs.com/package/deps-watch-mcp) — `npx -y deps-watch-mcp` скачивает
релизный бинарник для текущей платформы (с проверкой SHA-256) и запускает `deps-watch mcp`.
Официальный MCP Registry содержит `io.github.webxed/deps-watch` с пакетами cargo и npm;
браузер MCP Registry в Zed (по состоянию на декабрь 2026 — за фича-флагом) ставит npm-вариант.

Экспортирует семь инструментов:

- `scan_dependencies` — аргументы `project`, `include_changelogs`,
  `include_security`, `include_transitive`, `include_usage`, `include_audit`,
  `deny_license`, `allow_license`, `epss`, `respect_gitignore`, `exclude`,
  `scope`, `timeout_secs`, `max_time_secs`, `waivers`, `baseline`,
  `max_age_days`, `adaptive_aging`, `state`, `format`.
- `upgrade_package` — аргументы `dir`, `document`, `plan`, `verify`, `drift`,
  `offline`: манифест готового upgrade-пакета, опционально текст одного
  документа (`SKILL.md`, `references/availability.md`, …), упорядоченный план
  апгрейда (`plan: true`) и локальная проверка целостности, чтобы агент мог
  получить всё одним вызовом. План полный, если пакет держит `<dir>/spec.json`,
  иначе — скелет из манифеста; форма та же, что у `upgrade_plan`.
- `upgrade_plan` — аргументы `spec` (нейтральный spec JSON), `dir` (каталог
  пакета) и необязательный `project`: превращает апгрейд в упорядоченный
  машиночитаемый план — по шагу на релиз с `actions` (highlights),
  `breaking`-изменениями, новыми `available` элементами и ссылками на
  `references/*`. `dir` берёт `<dir>/spec.json`, если он есть, иначе деградирует
  до скелета из манифеста. `project` показывает, где проект закрепляет версию:
  тулчейн/язык для таких планов или найденную зависимость из манифеста для
  плана `library`. Локально, без сети.

  JSON плана — **стабильный контракт**: поле `schema` (сейчас `1`) версионирует
  форму, ключи верхнего уровня — `schema`, `detail` (`spec` или `manifest`),
  `package`, `range`, `latest`, `generated_at`, `steps`, `references`, `sources`
  и опционально `note`. Шаг несёт `order`, `version`, `date`, `channel`,
  `actions`, `breaking`, `available` и `notes`. Отсутствующие опциональные поля
  опускаются, а не приходят как `null`; перечисления в нижнем регистре;
  незнакомые ключи потребитель игнорирует.

- `portfolio_scan` — аргументы `root`, `include_changelogs`, `include_security`,
  `include_transitive`, `include_usage`, `timeout_secs` и `max_time_secs`:
  сканирует все проекты под каталогом (корни ищутся до 5 уровней вглубь) и
  агрегирует счётчики по проектам, общие между проектами зависимости и union
  устаревших версий. Возвращает JSON.
- `dependency_impact` — аргументы `project`, `package` и необязательные
  `ecosystem`, `bump`, `breaking`: оценивает, как апгрейд одной прямой
  зависимости расходится по коду — какие модули верхнего уровня на неё ссылаются,
  сколько файлов затронуто, и грубый риск low/medium/high (bump × fan-in).
- `compare_baseline` — аргументы `current` и `baseline` (пути к двум сохранённым
  JSON-отчётам): возвращает security-дельту `new`/`fixed`/`still_open`, ту же
  форму, что даёт `--baseline`. Локально, без сети.
- `explain_finding` — аргументы `report` (путь к сохранённому JSON-отчёту),
  `package` и необязательный `version`: возвращает `risk`-балл и `factors` этого
  пакета, его advisories (severity, `fixed`, published), usage, путь зависимостей
  `path`, `provenance` и запись `outdated` об апгрейде. Локально, без сети.

JSON-результаты инструментов (`scan_dependencies`, `compare_baseline`,
`explain_finding`) также несут объект `structuredContent` — тот же JSON, что
печатает текстовый блок, — так что клиент может читать результат без парсинга
текста. Текстовый блок остаётся, поэтому клиенты, игнорирующие новое поле, не
затронуты.

Длинные сканы остаются интерактивными: передайте `params._meta.progressToken` в
`tools/call`, и сервер шлёт `notifications/progress` (`progressToken`,
`progress`, `total`, `message` = стадия), пока выполняется `scan_dependencies`.
Отправьте `notifications/cancelled` с `id` запроса как `params.requestId`, чтобы
остановить его досрочно; инструмент тогда вернёт частичный отчёт с
`cancelled: true`, чтобы клиент мог отличить его от полного или прерванного по
таймауту скана. Те же хуки доступны библиотечным вызывающим через
`scan::Options::{cancel, progress}`.

Каждый результат `scan_dependencies` несёт `scan_id` и остаётся адресуемым:
сервер хранит последние восемь отчётов в памяти и отдаёт
`deps-watch://scan/{id}/report`, `.../findings` и один `.../dependency/{index}`
на каждую security-находку через `resources/list` и `resources/read`. Агент может
перечитать отчёт или отдельную находку без повторного скана; неизвестные или
вытесненные id возвращают ошибку `-32002`.

Готовые upgrade-пакеты отдаются и как **MCP-ресурсы**: каждый документ —
`deps-watch://upgrade/<package>/<path>`, читается через `resources/read`, так что
клиент видит `SKILL.md` и `references/*` нативно. Если пакет держит свой
`spec.json` рядом с `manifest.json`, он тоже попадает в список
(`deps-watch://upgrade/<package>/spec.json`, `application/json`), так что агент
может прочитать его и сразу передать в `upgrade_plan` через `dir`.
Каталоги пакетов берутся из
`DEPS_WATCH_UPGRADE_DIRS` (список путей ОС), а если переменная не задана — из
`./upgrade-skill`, если он есть.

**Prompt `deps_digest`** объявляется через `prompts/list` и рендерится через
`prompts/get` (`name: "deps_digest"`, обязательный `project`, опциональный
`focus` из `all`/`security`/`updates`). Он даёт агенту готовый сценарий:
вызвать `scan_dependencies` с security, transitive, usage и changelogs, затем
свести обновления по bump и находки по `risk` и предложить порядок апгрейда.
Запросы обрабатываются пулом воркеров; `ping`, `initialize`, `tools/list`,
`prompts/list` и `prompts/get` отвечаются прямо в потоке чтения, поэтому
отзывчивы даже когда все воркеры заняты сканом. Очередь ограничена 64
ожидающими запросами, после чего сервер отвечает `-32000` («server busy») вместо
роста памяти. Неизвестные методы получают корректную ошибку `-32601`.

MCP-сервер использует тот же дисковый кэш реестров, что и CLI — **включён по
умолчанию, TTL 1 час**. Флагов у `deps-watch mcp` нет, поэтому кэш управляется
переменными окружения: `DEPS_WATCH_CACHE_TTL` (секунды, `0` — выключить),
`DEPS_WATCH_CACHE_DIR` (по умолчанию — системный каталог кэша),
`DEPS_WATCH_NO_CACHE=1` (отключить).

Тело ответа ограничено 32 MiB. `DEPS_WATCH_MAX_BODY_BYTES` повышает (или
понижает) лимит на один запуск в пределах 1 MiB–512 MiB; неудачный lookup
реестра называется в `lookup_errors` отчёта, а не теряется молча.

MCP-сервер применяет те же сетевые настройки, что и скан из CLI: читает
`HTTPS_PROXY`/`ALL_PROXY`/`HTTP_PROXY`, список bypass из `NO_PROXY`
(`DEPS_WATCH_PROXY_ALL=1` отключает bypass), `DEPS_WATCH_DNS`,
`DEPS_WATCH_DNS_SEARCH`, `DEPS_WATCH_DNS_TLS` и `DEPS_WATCH_HOSTS`, а также
находит ближайший `.deps-watch.toml` от рабочего каталога для `no_proxy`,
`resolve`, `dns_servers`, `dns_search`, `dns_tls` и `hosts_file`. Приоритет
тот же, что и в командной строке: флаги, затем окружение, затем конфиг
(у MCP флагов нет, поэтому окружение важнее конфига).

Быстрая установка: `deps-watch mcp-config --target T` печатает готовый конфиг с
абсолютным путём к текущему бинарнику:

| Цель | Документация |
|---|---|
| `zed` (по умолчанию) | [zed.dev/docs/ai/mcp](https://zed.dev/docs/ai/mcp) |
| `claude` | [modelcontextprotocol.io/quickstart/user](https://modelcontextprotocol.io/quickstart/user) |
| `opencode` | [opencode.ai/docs/mcp-servers](https://opencode.ai/docs/mcp-servers) |
| `vscode` | [code.visualstudio.com/docs/agent-customization/mcp-servers](https://code.visualstudio.com/docs/agent-customization/mcp-servers) |
| `codex` | [developers.openai.com/codex/mcp](https://developers.openai.com/codex/mcp) |
| `dsh` | [github.com/deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) |

Zed (`settings.json`):

```json
{
  "context_servers": {
    "deps-watch": { "command": "/abs/path/to/deps-watch", "args": ["mcp"] }
  }
}
```

Клиенты в стиле Claude (`mcpServers`):

```json
{
  "mcpServers": {
    "deps-watch": { "command": "/abs/path/to/deps-watch", "args": ["mcp"] }
  }
}
```

OpenCode V2 (`opencode.jsonc`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "deps-watch": { "type": "local", "command": ["/abs/path/to/deps-watch", "mcp"] }
    }
  }
}
```

VS Code (`.vscode/mcp.json`):

```json
{
  "servers": {
    "deps-watch": { "type": "stdio", "command": "/abs/path/to/deps-watch", "args": ["mcp"] }
  }
}
```

Codex (`~/.codex/config.toml`, либо `.codex/config.toml` в доверенном проекте):

```toml
[mcp_servers.deps-watch]
command = "/abs/path/to/deps-watch"
args = ["mcp"]
```

или одной командой: `codex mcp add deps-watch -- /abs/path/to/deps-watch mcp`

DSH принимает Cordis-патч (YAML), а не JSON — `--target dsh` печатает его:

```yaml
- insert:
    - id: deps-watch-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: deps-watch
        transport: stdio
        command: '/abs/path/to/deps-watch'
        args: ['mcp']
        failOnStartupError: true
```

Применить: `dsh web --patch FILE` или влить в `$DSH_HOME/cordis.patch.yml`.

### Agent skill

`deps-watch skill` печатает встроенный `SKILL.md`: когда использовать
инструмент, готовые команды, контракт JSON и коды выхода. Отдайте агенту этот
вывод, если MCP-клиент не используется — документ вкомпилирован в бинарь и
всегда совпадает с версией, которая его напечатала.
