# Использование и готовность к pull request

Часть [README на русском](../../README.ru.md).

## Использование

```bash
# текстовый отчёт
deps-watch /path/to/project

# машиночитаемый JSON (для агента)
deps-watch /path/to/project --json

# + ченджлоги для устаревших зависимостей (только JSON-вывод)
deps-watch /path/to/project --json --changelogs

# + уязвимости (OSV.dev / RustSec) для текущих версий
deps-watch /path/to/project --security

# + уязвимости по всему графу lockfile (включая транзитивные)
deps-watch /path/to/project --security --transitive

# сводный аудит: advisories, yanked/deprecated, лицензии (включает --security)
# метаданные сетевые: один запрос на зависимость (--transitive тяжелее)
deps-watch /path/to/project --audit
deps-watch /path/to/project --audit --transitive
deps-watch /path/to/project --audit --deny-license GPL-3.0,AGPL-3.0 --fail-on-audit

# waivers со сроком (исключаются из дельты и fail-гейтов)
deps-watch /path/to/project --security --baseline last.json --waivers waivers.toml

# подтвердить, что ожидаемые advisories закрыты (exit 0/1/2)
deps-watch verify . --against prev.json --expect-closed GHSA-xxxx

# экспорт: SARIF для code scanning, CycloneDX SBOM, статичный HTML
deps-watch /path/to/project --format sarif > deps-watch.sarif
deps-watch /path/to/project --format cyclonedx > sbom.json
deps-watch /path/to/project --format html > report.html
# HTML-отчёт содержит инлайновые SVG-графики (bump, severity, аудит, лицензии)

# находки аудита также попадают в SARIF/HTML
deps-watch /path/to/project --audit --format sarif > audit.sarif

# метрики: Prometheus-exposition файл или push в Pushgateway / VictoriaMetrics
deps-watch /path/to/project --metrics-file /var/lib/node_exporter/deps.prom
deps-watch /path/to/project --metrics-push http://pushgateway:9091/metrics/job/deps-watch

# aging: нужен --state; находки старше 30 дней
deps-watch /path/to/project --security --state state.json --max-age-days 30

# вежливая сеть и управление мирорами
deps-watch /path/to/project --host-gap-ms 50 --no-discover-mirrors

# исходящий прокси (SOCKS5/SOCKS4a/HTTP/HTTPS) — или HTTPS_PROXY / ALL_PROXY
deps-watch /path/to/project --proxy socks5://user:pass@host:1080

# корпоративный CA для TLS (например, Nexus-мирор за внутренним CA)
deps-watch /path/to/project --ca-cert /etc/ssl/corp-ca.pem

# cargo sparse-мирор (например, Nexus Cargo proxy)
deps-watch /path/to/project --cargo-registry https://nexus.example.com/repository/cargo-proxy/

# автоподхват мироров из инстанса Nexus
deps-watch /path/to/project --nexus https://nexus.example.com

# управление кэшем (включён по умолчанию, TTL 1 час)
deps-watch /path/to/project --cache-ttl 600 --cache-dir /tmp/dw
deps-watch /path/to/project --no-cache

# вывести JSON Schema отчёта
deps-watch schema

# собрать upgrade-пакет из нейтрального JSON spec
deps-watch upgrade upgrade-spec.json --out ./upgrade-skill

# полная справка / версия
deps-watch --help
deps-watch --version

# проверить новую версию и вывести шаги обновления
deps-watch --update

# MCP-сервер по stdio (инструмент scan_dependencies)
deps-watch mcp

# готовый конфиг MCP-клиента (абсолютный путь к бинарнику)
deps-watch mcp-config                 # Zed (context_servers)
deps-watch mcp-config --target claude # клиенты в стиле Claude (mcpServers)
```

Для каждого обновления отчёт содержит `ecosystem`, `name`, `current`, `latest`,
`bump` (`major`/`minor`/`patch`, с учётом правил `0.x`), `repo` и (опционально)
`changelog`.

`deps-watch verify [<project>] --against prev.json --expect-closed ID...` подтверждает,
что ожидаемые advisories закрыты: он сканирует проект с включённым security, читает
предыдущий `--json`-отчёт и выходит с `0`, если каждый ожидаемый ID (по id или алиасу)
был в baseline и теперь отсутствует, с `1` — если какой-то ещё открыт, его не было в
baseline или скан неполный, и с `2` при ошибке аргументов или отчёта. `--current FILE`
проверяет готовый отчёт (или `-` для stdin), `--json` печатает вердикт.

### Зависимости команд и опций

Команды вложены, а некоторые опции работают только вместе с другой опцией или
форматом отчёта. Если такую опцию использовать отдельно, `deps-watch` печатает
подсказку, а не игнорирует её; отсутствующий обязательный аргумент печатает нужную
справку. Тот же список — в `deps-watch --help` в разделе `OPTION DEPENDENCIES`.

```text
deps-watch
├── [scan] <project>
│   ├── --json ───────────────── нужен для --changelogs
│   ├── --security ─────────────┬─ --transitive
│   │                           ├─ --baseline, --waivers
│   │                           └─ --fail-on-severity, --fail-on-unknown
│   ├── --audit (подразумевает --security)
│   │   ├────────────────────── ─ --transitive
│   │   ├────────────────────── ─ --deny-license, --fail-on-audit
│   │   └────────────────────── ─ --baseline, --waivers
│   ├── --state / --incremental ── --max-age-days, --adaptive-aging
│   ├── --baseline ────────────── --fail-on-new
│   ├── --metrics-file / --metrics-push ── --metrics-label, --metrics-format
│   ├── --record ───────────────── --metadata-only
│   └── --format json|markdown|github ── --changed-files
├── mcp
├── mcp-config [--target T]
├── schema
├── skill
├── cache
│   ├── export [--cache-dir DIR] [--out FILE]
│   └── import FILE [--cache-dir DIR]
├── config
│   └── explain [--config FILE] [--project DIR] [--json]
├── plan REPORT.json [--json]
├── verify [<project>] --against FILE --expect-closed ID… [--current FILE]
├── watch <project> [--interval S] [--once] [--max-runs N] …
├── upgrade
│   ├── <spec.json> [--out DIR] [--json]
│   ├── rust|python|node|go|jdk|dotnet|php|ruby …
│   └── check [--dir DIR] [--local] [--offline] [--json]
├── pr-check <path|owner/repo> [--json] [--offline]
└── --update [--json]
```

| Опция | Требует | Зачем |
|---|---|---|
| `--changelogs` | `--json` (или `--format json`) | Текст changelog — поле JSON-отчёта |
| `--transitive` | `--security` или `--audit` | Расширяет обход графа advisories |
| `--baseline`, `--waivers` | `--security` или `--audit` | Фильтруют security-находки |
| `--fail-on-severity`, `--fail-on-unknown`, `--min-cvss`, `--min-epss`, `--policy` | `--security` или `--audit` | Гейтят security-находки |
| `--fail-on-new` | `--baseline` | Гейтит новые находки в дельте |
| `--max-age-days`, `--adaptive-aging`, `--trend` | `--state` или `--incremental` | Aging и тренды требуют историю находок |
| `--sla`, `--fail-on-sla` | `--state` (и `--security`/`--audit`) | Сроки отсчитываются от `first_seen` |
| `--deny-license`, `--allow-license`, `--fail-on-audit` | `--audit` | Лицензионные находки идут из аудита |
| `--changed-files` | `--json`, `--format markdown` или `--format github` | Другие форматы его не показывают |
| `--metrics-label`, `--metrics-format` | `--metrics-file` или `--metrics-push` | Настраивают приёмник метрик |
| `--metadata-only` | `--record` | Меняет, что сохраняет запись |

## Готовность к pull request

Скан говорит, что менять; `pr-check` — захочет ли проект это изменение вообще.
Проверка только читает файлы: ничего не пишет и не обращается к реестрам.

```bash
deps-watch pr-check /path/to/project
deps-watch pr-check open-webui/open-webui --json
deps-watch pr-check hardhat --offline --json
```

Читает `.github/PULL_REQUEST_TEMPLATE*`, `CONTRIBUTING*` (включая
`docs/contributing*`), `CODE_OF_CONDUCT*`, `CLA*`, `.github/APPROVED_CONTRIBUTORS`
и workflow-файлы, затем выносит один из трёх вердиктов:

| Вердикт | Значение |
|---|---|
| `open` | Блокировок не найдено; требования шаблона перечислены |
| `gated` | Требуются приглашение, allowlist approved-contributors, CLA, конкретная базовая ветка или ссылка на issue |
| `unknown` | Файлы ничего не говорят — без догадок |

`--json` выдаёт `target`, `source`, `verdict`, `reasons[]`, `requirements[]`
и `files[]`; `deps-watch pr-check --schema` печатает схему. Для `owner/repo`
используется публичный GitHub API; `--offline` пропускает его и даёт `unknown`.

Существующий путь всегда читается локально, даже если он выглядит как
`owner/repo`. Наличие файла `CLA*` само по себе — гейт; для `owner/repo`
читаются корневые и `docs/`-шаблоны, а не только `.github/`.

`deps-watch` без аргументов печатает справку; неизвестный флаг печатает подсказку
и выходит с кодом 2, а пропущенное значение флага — подсказку и оставляет
значение по умолчанию, поэтому остальная команда всё равно выполняется.
