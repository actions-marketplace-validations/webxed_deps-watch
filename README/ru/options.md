# Параметры, матрица политик и коды выхода

Часть [README на русском](../../README.ru.md).

## Параметры

`--waivers` читает:

```toml
[[waiver]]
fingerprint = "cargo:lodash:GHSA-xxxx"
reason = "not reachable in our build"
owner = "platform"
expires = "2026-12-31"  # дата ISO, UTC; опустите, если срок не нужен
```

Waiver может ссылаться на именованное правило политики вместо fingerprint:
`rule = "no-gpl"` (в `--policy` у правила есть `id = "no-gpl"`). Указывайте либо
`fingerprint`, либо `rule`, не оба; для `rule` нужен `--policy`.

`.deps-watch.toml` (в корне проекта, в рабочем каталоге или через
`--config FILE`) задаёт значения по умолчанию; флаги CLI всегда главнее:

```toml
waivers = "security-waivers.toml"
format = "sarif"
max_age_days = 30
adaptive_aging = false
max_major = 10
deny_license = "GPL-3.0, AGPL-3.0"
host_gap_ms = 50
no_discover_mirrors = true
no_proxy = "nexus.corp,10.0.0.0/8,.local"
resolve = ["nexus.corp:443:10.0.0.5"]
dns_servers = ["10.0.0.53", "[fd00::53]:5353"]
dns_search = ["corp.local"]

[ecosystem_max_major]
cargo = 2
npm = 5
```

| Параметр | Описание |
|---|---|
| `<project>` | Корень проекта (обязателен) |
| `--json` | Машиночитаемый отчёт в stdout; прогресс — в stderr |
| `--changelogs` | Подтянуть ченджлоги для устаревших зависимостей (только JSON-вывод) |
| `--security` | Проверить уязвимости OSV.dev для текущих версий |
| `--audit` | Сводный аудит: advisories, unmaintained/yanked/deprecated, лицензии с группировкой по выражению (`licenses_by_id` / секция `LICENSES`; включает `--security`; `--transitive` — по всему графу) |
| `--deny-license LIST` | С `--audit`: помечать лицензии по списку SPDX-идентификаторов через запятую (лицензия в любой ветви `OR` считается запрещённой) |
| `--allow-license LIST` | С `--audit`: помечать лицензии, НЕ входящие в список (SPDX-ids или группы `permissive`, `weak-copyleft`, `copyleft`). SPDX-выражения разбираются (`AND` требует все операнды, `OR` — одну ветвь), а неизвестная или неопубликованная лицензия помечается при allow-списке |
| `--fail-on-audit` | Выход 4, если `--audit` нашёл хоть что-то |
| `--metrics-file FILE` | Записать Prometheus-exposition файл (textfile collector) |
| `--metrics-push URL` | POST exposition в Pushgateway / VictoriaMetrics |
| `--metrics-label NAME` | Значение метки `project` (по умолчанию — basename проекта) |
| `--metrics-format FMT` | Кодировка метрик для `--metrics-file`/`--metrics-push`: `prometheus` (по умолчанию) или `otel` (OTLP/JSON) |
| `--baseline FILE` | Дельта находок относительно прошлого `--json` отчёта |
| `--write-baseline FILE` | Записать текущий отчёт как `--json` baseline для следующего запуска с `--baseline FILE` |
| `--waivers FILE` | Исключить waiver-находки (fingerprint или именованные правила политики) из дельты и fail-гейтов; показать просроченные |
| `--format FMT` | `text` (по умолчанию), `json`, `sarif`, `cyclonedx`, `html`, `markdown`, `github`, `junit`, `openvex` |
| `--badge FILE` | Записать самостоятельный shields-style SVG со сводкой скана (число advisories, находки аудита, цвет по худшей severity; серый, если скан частичный) |
| `--badge-json FILE` | Записать shields.io endpoint-JSON (`schemaVersion`, `label`, `message`, `color`) для той же сводки |
| `--max-age-days N` | Находки старше N дней (нужен `--state`) |
| `--trend` | Тренды из истории `--state`: сколько открыто, старше 30/90 дней, медианный возраст, сколько закрыто и медиана времени до закрытия (нужен `--state` и `--security`/`--audit`); выводится как `trend{}` |
| `--sla SPEC` | SLA по severity в днях, например `critical=7,high=30,moderate=90,low=180` (нужен `--state`) |
| `--sbom-diff FILE` | Сравнить зависимости с прошлым CycloneDX |
| `--sbom FILE` | Читать зависимости из CycloneDX или SPDX 2.x JSON SBOM: каждый компонент/пакет с поддерживаемым `purl` проверяется как зависимость (в SPDX версия берётся из `versionInfo`, если в purl её нет), так что проект без манифестов тоже можно просканировать |
| `--changed-files FILE` | Манифесты, изменённые в PR (список из `git diff --name-only`, через перевод строки или NUL); показываются в `markdown`, `github` и `json`. `-` — stdin |
| `--fail-on-new` | Выход 4, если `--baseline` даёт новые находки |
| `--fail-on-severity L` | Выход 4, если находка не ниже `low`/`moderate`/`high`/`critical` |
| `--fail-on-unknown` | Выход 4, если `--security` оставил проверку unknown или skipped (сбой, таймаут, усечение) |
| `--fail-on-sla` | Выход 4, если находка просрочила свой SLA (нужен `--sla`) |
| `--min-cvss N` | Выход 4, если CVSS v3.1 base score находки `>= N` (0–10; нужен `--security`/`--audit`) |
| `--epss` | Добавить оценки FIRST.org EPSS: `security[].vulns[].epss` с вероятностью эксплуатации за 30 дней и процентилем; нужен `--security`/`--audit` |
| `--min-epss N` | Выход 4, если вероятность EPSS находки `>= N` (0–1; включает `--epss`) |
| `--policy FILE` | Матрица policy: правила INFO/WARN/FAIL по severity, CVSS и glob'ам package/advisory, необязательные `id` правил, агрегация ANY/ALL и exit-код на состояние (нужен `--security`/`--audit`) |
| `--max-major N` | Выход 4, если ожидается больше N major-обновлений (по экосистемам — `[ecosystem_max_major]`) |
| `--config FILE` | Значения по умолчанию из `.deps-watch.toml` |
| `--host-gap-ms N` | Минимальный интервал между запросами к одному хосту (20; 0 — выкл.) |
| `--no-discover-mirrors` | Игнорировать редиректы реестров из `.cargo/config.toml` |
| `--transitive` | Проверить весь граф lockfile (медленнее) |
| `--scope SCOPE` | Роль зависимостей для отчёта: `runtime` (по умолчанию; оставляет production и неизвестную роль, отбрасывает подтверждённые `dev: true`), `dev` (только development-only) или `all` (все объявления) |
| `--production-only` | Алиас `--scope runtime` (алиас `--exclude-dev`) |
| `--respect-gitignore` | Не читать манифесты, игнорируемые корневым `.gitignore` проекта (подмножество: имена, привязанные пути, `dir/`, `*`/`?`); по умолчанию выключено, чтобы старые сканы не менялись |
| `--exclude PATTERN` | Не читать манифесты, совпадающие с PATTERN (gitignore-стиль, повторяемый или через запятую), независимо от `--respect-gitignore` |
| `--usage` | Карта использования: где каждая зависимость импортируется; без ссылок → `unused` |
| `--portfolio DIR` | Просканировать все проекты под DIR и агрегировать (общие deps, union устаревших) |
| `--state FILE` | Инкрементальный режим: пропускать проекты, чей хэш не изменился |
| `--incremental` | То же, файл состояния в каталоге кэша по умолчанию |
| `--state-ttl SECS` | Окно переиспользования отчётов (по умолчанию 3600; `0` — не переиспользовать) |
| `--timeout SECS` | Таймаут одного запроса, connect+read+write (по умолчанию 20) |
| `--max-time SECS` | Мягкий общий дедлайн (проверяется между задачами); остаток работы обрезается (exit 3) |
| `--proxy URL` | Прокси: `socks5://`, `socks4a://`, `http://`, `https://`; логин/пароль в URL |
| `--no-proxy LIST` | Хосты/CIDR напрямую, мимо прокси (`nexus.corp,10.0.0.0/8,.local`) |
| `--proxy-all` | Проксировать всё; отключить авто-детект локальной сети |
| `--resolve HOST:PORT:IP` | Статический IP для direct-соединения (как `curl --resolve`); повторяемо |
| `--dns-server IP[:PORT]` | Свой DNS для direct-соединений; повторяемо или через запятую; префикс `tls://` включает DoT для конкретного сервера (IPv6 в скобках, порт по умолчанию 53) |
| `--dns-search DOMAIN` | Суффикс поиска для коротких имён на direct-пути; через запятую |
| `--dns-tls` | Резолвить по DNS-over-TLS на порту 853; сервер можно записать как `tls://1.1.1.1` |
| `--no-dns-tls` | Принудительно обычный DNS, даже если в конфиге `dns_tls = true` |
| `--hosts-file PATH` | Hosts-файл для direct-пути (по умолчанию — системный) |
| `--ca-cert PEM` | Доп. CA-бандл для TLS (корпоративный CA) |
| `--cargo-registry URL` | Cargo sparse-реестр (например, Nexus Cargo proxy) |
| `--nexus URL` | Автоподхват мироров из Nexus |
| `--no-cache` | Отключить дисковый кэш реестров и ченджлогов |
| `--cache-ttl SECS` | TTL кэша в секундах, 0 — выключить (по умолчанию 3600) |
| `--cache-dir DIR` | Каталог кэша (по умолчанию — системный) |
| `--quiet`, `-q` | Не печатать прогресс |
| `--help`, `-h` | Полная справка |
| `--version`, `-V` | Версия |
| `--update [--json]` | Проверить crates.io и GitHub на новую версию и вывести шаги обновления через Cargo/Git; `--offline` — без сети |

### Матрица политик

`--policy FILE` заменяет одноуровневый severity-гейт небольшим файлом правил.
Каждое правило сопоставляет условию **состояние** (`info`, `warn` или `fail`), а
состояние задаёт код выхода (`fail` = 4 по умолчанию, `info`/`warn` = 0):

```toml
# deps-watch.policy.toml
mode = "any"            # any (худшее из совпавших) или all (правила для всех находок)

[exit]
info = 0
warn = 0
fail = 4

[[rule]]
state = "fail"
severity = "critical"   # severity — нижний порог: совпадает critical и выше

[[rule]]
state = "fail"
cvss = 9.0              # нижний порог CVSS v3.1 base score

[[rule]]
id = "no-gpl"
state = "warn"
package = "openssl*"    # регистронезависимый glob по имени пакета

[[rule]]
state = "info"
severity = "moderate"
```

Внутри правила все условия должны выполняться (`severity`/`cvss` — нижние пороги,
`ecosystem`/`package`/`advisory` — регистронезависимые glob с `*` и `?`).
У правила может быть уникальный `id`: на него можно сослаться из waiver
(`rule = "no-gpl"`), а сводка `policy:` перечисляет совпавшие id правил.
`mode = "any"` сообщает худшее состояние среди любых совпавших находок; `all` —
худшее состояние среди правил, которые совпадают с *каждой* находкой. Waived
находки исключаются, как и в остальных гейтах. Плохой файл или правило — ошибка
использования (exit 2).

## Коды выхода

| Код | Значение |
|---|---|
| 0 | успех |
| 1 | часть запросов не удалась (реестр или OSV) |
| 2 | неверные аргументы |
| 3 | сработал дедлайн `--max-time` |
| 4 | нарушение политики (`--fail-on-new` / `--fail-on-severity` / `--fail-on-audit` / `--max-major` / `--min-cvss`), либо `upgrade check` нашёл drift/подмену. `--policy` берёт код из своего `[exit]` (`fail` = 4 по умолчанию) |
