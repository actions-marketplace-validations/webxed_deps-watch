# История, демо и снимок advisory

Часть [README на русском](../../README.ru.md).

## Новое по сравнению с 0.x

> **🆕 линия v1.x** — всё ниже новое по сравнению с последним релизом `0.x`
> (`v0.31.0`). В `0.x` уже были: CLI + MCP `scan_dependencies`, скан
> манифестов/реестров по девяти экосистемам, `--security` / `--transitive`,
> `--changelogs`, egress-прокси, зеркала Nexus, кэш на диске, карта
> использования, портфельный режим, анализ влияния и инкрементальные прогоны.

- 🆕 **Идентичность находок и CI-гейты** — каждая security-находка несёт стабильный,
  не зависящий от версии `fingerprint`; `--baseline` сверяет текущий отчёт и
  раскладывает на `new` / `fixed` / `still_open`; `--fail-on-new`,
  `--fail-on-severity` и `--fail-on-audit` блокируют CI (код выхода `4`) и
  учитывают `--waivers`.
- 🆕 **Контекст адвайзори** — с `--security --usage` каждая *прямая* уязвимая
  зависимость получает пометку, сколько исходных файлов на неё ссылаются
  (`unused`-адвайзори можно безопасно удалить); транзитивные остаются
  `(transitive)` и показывают цепочку зависимостей Cargo, которая к ним ведёт
  (`via reqwest → h2`).
- 🆕 **Объяснимый risk score** — у каждой security-находки есть `risk` 0–100
  (`score`, `level`, `factors`), суммируемый из severity, прямой/транзитивной
  экспозиции, production- или test-использования, наличия фикса и возраста
  адвайзори; каждый пункт назван, поэтому высокий балл — не чёрный ящик.
- 🆕 **Происхождение пакетов** — Cargo-находки несут `provenance` (источник и
  контрольную сумму lock-файла), а `--baseline` отмечает смену источника для той
  же версии (`(source changed)`), что ловит переехавший зеркальный или git-источник.
- 🆕 **Сводный аудит** — `--audit` объединяет OSV-адвизории, неподдерживаемые /
  yanked / deprecated пакеты и проверки лицензий в один проход (подразумевает
  `--security`; `--transitive` расширяет его на граф lock-файла); его находки
  также попадают в экспорты SARIF / HTML / JUnit.
- 🆕 **Новые форматы отчётов** — в `--format` добавлены `html` (inline SVG-графики),
  `markdown` (комментарии к PR), `github` (аннотации Actions), `junit`
  (CI-дашборды) и `cyclonedx` (SBOM), плюс версия-зависимый SBOM-diff.
- 🆕 **Метрики и aging** — Prometheus-экспозиция через `--metrics-file`, пуш в
  Pushgateway / VictoriaMetrics через `--metrics-push`; адаптивный aging по
  severity (`--adaptive-aging`) с выученным time-to-fix и бюджетами мажорных
  обновлений на экосистему.
- 🆕 **Подсказки зависимостей опций** — флаги, которые работают только вместе с
  другим флагом, сообщают об этом до скана (`--changelogs` нужен JSON,
  `--transitive`/`--baseline`/`--waivers`/`--fail-on-*` — `--security` или
  `--audit`, aging — `--state` и т. д.); отсутствующий аргумент команды печатает
  справку.
- 🆕 **Проверка обновлений** — `deps-watch --update` спрашивает crates.io и GitHub
  о последнем релизе и печатает шаги обновления через Cargo и Git (`--json` для
  скриптов, `--offline` — без сети).
- 🆕 **Пакеты upgrade-знаний** — `deps-watch upgrade` рендерит нейтральный,
  читаемый агентом пакет из спеки (шаги по релизам, breaking-изменения, ссылки),
  с адаптерами для Rust, Python, Node, Go, OpenJDK, .NET, PHP и Ruby; авто-пин к
  манифесту проекта, проверка целостности/дрейфа пакета и выдача агентам через
  MCP-ресурсы.
- 🆕 **Сетевая модель** — локальные ресурсы (Nexus, Go-proxy, Pushgateway,
  loopback / private / `.local`-хосты) идут **мимо** egress-прокси через
  авто-детекцию (`--proxy-all` гонит всё через прокси); direct-путь добавляет
  переопределения `--resolve`, кастомный резолвер `--dns-server`, `--hosts-file`,
  DNS-over-TLS и per-server транспорт; `deps-watch mcp` теперь учитывает всё это
  (`HTTPS_PROXY` / `NO_PROXY` / `DEPS_WATCH_*` / ближайший `.deps-watch.toml`).
  Docker Compose стенд в [`demo/stand/`](../../demo/stand/) прогоняет всю модель.
- 🆕 **Ширина MCP** — семь инструментов (`scan_dependencies`, `portfolio_scan`,
  `dependency_impact`, `compare_baseline`, `explain_finding`, `upgrade_package`,
  `upgrade_plan`) плюс ресурсы пакетов/спеков/сканов и prompt `deps_digest`, с
  паритетом policy, экспортов и aging относительно CLI.

## Демо

[`demo/`](../../demo/) прогоняет инструмент по двенадцати популярным open-source проектам,
покрывающим все девять экосистем, склонированным мелко (`--depth 1`, без истории)
— большинство из списка
[Top-100 по звёздам](https://github.com/EvanLi/Github-Ranking/blob/master/Top100/Top-100-stars.md),
и складывает вывод всех режимов в [`demo/reports/`](../../demo/reports/):
openai/codex (Rust), yt-dlp/yt-dlp (Python), react/react и
cheaper-inference/OmniRoute (JavaScript), excalidraw/excalidraw (TypeScript),
ollama/ollama (Go), flutter/flutter (Dart), microsoft/PowerToys (C#),
krahets/hello-algo (Java), signalapp/Signal-Android (Kotlin), composer/composer
(PHP) и sinatra/sinatra (Ruby).

```bash
./demo/demo.sh              # Linux / macOS
./demo/demo.sh --no-clone   # переиспользовать клоны
pwsh -File demo\demo.ps1       # Windows
pwsh -File demo\demo.ps1 -NoClone
pwsh -File demo\demo.ps1 -Only rust-codex   # один проект
```

По каждому проекту запускаются `--json` + `--security`, такой же отчёт текстом,
отдельный проход `--usage`, `--transitive` там, где есть lock-файл, и пара
холодный/тёплый прогоны `--state`. OmniRoute добавляет профиль `full`: `--audit`
с `--metrics-file`, экспорты `openvex`, `cyclonedx`, `junit`, `markdown` и
`github`, а также `--changelogs`. Сверху — агрегат по портфелю, `schema`,
`--help`, `--version`, примеры `mcp-config` и `--update --json`. Отчёты
обезличены: вместо локального пути проект указан как `owner/repo@<commit>`, а
рядом лежит `timings.txt` с секундами на каждый шаг. `summary.txt` — строка на
проект (коммит, зависимости, устаревшие, уязвимости, неиспользуемые, ошибки,
усечение, всего секунд). Подробности — в [`demo/README.md`](../../demo/README.md).

Для воспроизводимого регрессионного корпуса, закреплённого по SHA и покрывающего
все девять экосистем (включая офлайн-проверки парсинга), см. [`testbed/`](../../testbed/).

## Снимок безопасности по демо-портфелю (2026-12-11)

Один прогон по семи проектам из демо: каждый склонирован мелко на актуальном на
тот день коммите и просканирован `--security --transitive` (весь граф lockfile, а
не только прямые зависимости). Один и тот же бинарник (`1.99.0`), одни и те же
данные OSV.dev, один день:

| Проект | завис. | устарело | пакетов с advisory | critical | high | moderate | low | прямых crit/high |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| react/react | 364 | 279 | 73 | 16 | 79 | 60 | 30 | 23 |
| ollama/ollama | 138 | 84 | 38 | 11 | 69 | 55 | 15 | 6 |
| excalidraw/excalidraw | 116 | 91 | 6 | 5 | 17 | 25 | 5 | 4 |
| openai/codex | 270 | 194 | 33 | 0 | 8 | 13 | 0 | 2 |
| sinatra/sinatra | 11 | 11 | 1 | 4 | 23 | 14 | 12 | 1 |
| yt-dlp/yt-dlp | 5 | 4 | 2 | 0 | 7 | 5 | 0 | 1 |
| composer/composer | 36 | 13 | 1 | 0 | 1 | 0 | 0 | 1 |
| *cheaper-inference/OmniRoute* | 176 | 109 | **1** | 0 | 0 | 1 | 0 | 0 |

Несколько находок, которые выходят за пределы списка зависимостей и попадают в
поставляемый код:

- `excalidraw/excalidraw` — `next@14.1`, **critical**:
  [GHSA-2464-fhr4-w9xw](https://github.com/advisories/GHSA-2464-fhr4-w9xw),
  неаутентифицированный RCE в Image Optimization API.
- `yt-dlp/yt-dlp` — `urllib3@2.0.2`, **high**:
  [GHSA-2xpw-w6gg-jr37](https://github.com/advisories/GHSA-2xpw-w6gg-jr37),
  обход защиты от decompression-bomb при редиректах (плюс ещё пять advisory на
  той же версии, включая утечку `.netrc` через `requests`).
- `sinatra/sinatra` — `nokogiri@1.5.0`, **critical**: вендоренный `libxml2` с
  пачкой CVE, XXE и use-after-free; 53 advisory на 11 зависимостей.
- `openai/codex` — `@modelcontextprotocol/sdk@1.24.0`, **high**: утечка данных
  между клиентами через общий transport, среди прочих MCP-advisory.

`cheaper-inference/OmniRoute` — контрольный пример: 176 прямых зависимостей, ни
одного critical или high, единственная moderate-находка
(`glob@7.2.3`, `GHSA-c6wh-w8c3-cv3g`) лежит в `electron/package-lock.json`, то
есть в тулинге сборки десктопа, а не в рантайме роутера.

**К цифрам стоит относиться осторожно.** Отчёт различает прямые и транзитивные
зависимости (`indirect`), но не различает production и development, поэтому
большая часть чисел у react и ollama — это фикстуры, тулинг Babel и тестовые
раннеры (Storybook, Vitest browser, Playwright). Три примера выше — рантайм
зависимости, поэтому они вынесены отдельно.

### Сканы, из которых вышли pull request'ы

Скан имеет смысл, только если находку можно проверить. Каждый проект, по
которому мы открыли PR, перечислен в [`portfolio/README.md`](../../portfolio/README.md)
вместе с цифрами скана и ссылкой на PR — чтобы утверждение проверялось от начала
до конца: отчёт, advisory, фикс:

| Проект | Находка | Pull request |
|---|---|---|
| [colbymchenry/codegraph](https://github.com/colbymchenry/codegraph) | нет автоматизации зависимостей, при 39 из 53 устаревших прямых зависимостей (одна critical: `astro@6.3.7`) | [#3759](https://github.com/colbymchenry/codegraph/pull/3759) |

`portfolio/README.md` генерируется из отчётов сканов, а не пишется руками:
проекты со ссылкой на PR и без неё — в одной таблице, поэтому список не может
тихо обрасти утверждениями, за которыми нет PR.
