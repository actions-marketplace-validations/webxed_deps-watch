# Пакеты upgrade-знаний

Часть [README на русском](../../README.ru.md).

## Upgrade-знания

`deps-watch upgrade <spec.json>` превращает release notes в офлайн-пакет, по
которому агент проводит обновление по одному диапазону версий. Spec не зависит
от экосистемы: адаптер заполняет его для Rust, Python, Node, Go, JDK, .NET, PHP,
Ruby или внутренней платформы, а общий рендерер выдаёт:

| Путь | Содержимое |
|---|---|
| `SKILL.md` | точка входа: сводка релизов, действия, чеклист |
| `references/versions/<version>.md` | полные заметки одного релиза |
| `references/availability.md` | с какой версии существует каждый элемент |
| `references/compatibility.md` | изменения, ломающие существующую сборку |
| `manifest.json` | происхождение, URL источников, SHA-256 каждого файла |

`--out DIR` по умолчанию `./upgrade-skill`; `--json` печатает manifest вместо
строки итога. Повторный запуск удаляет файлы версий, вышедших из диапазона.

Spec — обычный JSON; `kind` — `language`, `runtime`, `toolchain` или `library`,
`channel` — `stable` (по умолчанию), `beta` или `nightly`. Неизвестные ключи
отклоняются, поэтому опечатка в адаптере падает громко. Рабочий пример —
`tests/fixtures/upgrade-spec.json`.

```json
{
  "schema": 1,
  "ecosystem": "rust",
  "name": "rust",
  "kind": "language",
  "from": "1.99.0",
  "to": "1.100.0",
  "sources": [{ "label": "releases.rs", "url": "https://releases.rs/" }],
  "releases": [
    {
      "version": "1.100.0",
      "date": "2026-11-12",
      "channel": "stable",
      "notes": "## Language\n\n- ...\n",
      "highlights": ["Raise the toolchain pin"]
    }
  ],
  "availability": [{ "item": "std::example", "since": "1.100.0" }],
  "compatibility": [{ "version": "1.100.0", "note": "..." }]
}
```

### Адаптер Rust

```bash
# пакет для текущего пина тулчейна проекта
deps-watch upgrade rust --cargo-toml Cargo.toml --out ./upgrade-skill

# или пусть --project прочитает любой пин проекта (rust-toolchain*,
# rust-version) и остановится на текущем stable
deps-watch upgrade rust --project . --out ./upgrade-skill

# или явный диапазон; --to по умолчанию — текущий stable
deps-watch upgrade rust --from 1.99 --to 1.100.0 --out ./upgrade-skill

# офлайн: пересборка из уже скачанных страниц
deps-watch upgrade rust --from 1.99 --offline --out ./upgrade-skill
```

| Флаг | Значение |
|---|---|
| `--from V` | первая версия, которая **не** входит в диапазон (текущий пин) |
| `--to V\|latest` | последняя включённая версия; `latest` (по умолчанию) — stable |
| `--cargo-toml FILE` | взять `rust-version`, если `--from` не задан |
| `--project DIR` | взять `--from` из пина самого проекта (`rust-toolchain*`, `rust-version`) |
| `--cache-dir DIR` | каталог кэша (по умолчанию: OS cache dir + `upgrade-notes`) |
| `--offline` | только из кэша; промах — ошибка с именем URL |
| `--refresh` | игнорировать кэш (30 дней) и скачать заново |
| `--spec-out FILE` | дополнительно записать промежуточный нейтральный spec |

Адаптер читает `releases.rs`: сохраняет дату релиза, заметки по секциям, до
четырёх highlights, все новые стабильные API (в индекс availability) и все
compatibility notes. Секции Stabilized APIs, Compiler и Platform Support не идут
в текст: стабильные элементы и так ищутся в индексе availability.

Все адаптеры принимают и `--project DIR`: тогда `--from` берётся из пина
самого проекта — `rust-toolchain*`/`rust-version` для Rust, `.python-version`
для Python, `.nvmrc` для Node.js, директива `go` в `go.mod` для Go и `pom.xml`
для JDK — так пакет покрывает *текущий пин → latest* без ручного указания
версий. `--to` по-прежнему по умолчанию равен текущему stable.

### Адаптер Python

```bash
# минорные версии CPython: 3.12 — текущий пин проекта
deps-watch upgrade python --from 3.12 --to 3.13 --out ./py-upgrade

# или следить за текущим stable-минором
deps-watch upgrade python --from 3.12 --to latest --out ./py-upgrade
```

Версии — минорные (`3.13`): именно на таком уровне Python ведёт документацию.
Список релизов и даты берутся из release API python.org; заметки — из
`docs.python.org/3/whatsnew/<minor>.html`:

| Раздел | Куда попадает |
|---|---|
| Summary – Release Highlights | highlights релиза |
| New Modules | индекс availability |
| Porting to Python 3.X | список compatibility |
| остальное | notes |

Флаги `--offline`, `--refresh`, `--cache-dir` и `--spec-out` работают так же.

### Адаптер Node.js

```bash
# мажорные версии Node.js: 20 — текущая линия проекта
deps-watch upgrade node --from 20 --to 22 --out ./node-upgrade

# или следить за текущим stable-мажором
deps-watch upgrade node --from 20 --to latest --out ./node-upgrade
```

Версии — мажорные (`22`). Список версий, даты и имена LTS берутся из
`nodejs.org/dist/index.json`; заметки — из Markdown-changelog
`CHANGELOG_V<major>.md`:

| Часть changelog | Куда попадает |
|---|---|
| релизы с «Notable Changes» | notes |
| notable changes релиза `x.0.0` | highlights |
| «Semver-Major Commits» релиза `x.0.0` | compatibility |

Ссылки на коммиты и маркеры `(SEMVER-MAJOR)` снимаются, markdown-эскейпы
разворачиваются, pre-release линии не предлагаются. В changelog Node нет
индекса «с какой версии доступно», поэтому availability остаётся пустым — без
догадок.

### Адаптер Go

```bash
# минорные версии Go: 1.22 — версия, на которой собирается проект
deps-watch upgrade go --from 1.22 --to 1.23 --out ./go-upgrade

# или следить за текущим stable-минором
deps-watch upgrade go --from 1.22 --to latest --out ./go-upgrade
```

Версии — минорные (`1.23`). Версии и даты берутся из `go.dev/doc/devel/release`,
заметки — из `go.dev/doc/go1.NN`:

| Часть заметок | Куда попадает |
|---|---|
| абзацы «Changes to the language» | highlights релиза |
| секции «New … package» | индекс availability |
| остальное | notes (вступление и ports отбрасываются) |

Список compatibility остаётся пустым: Go держит обещание совместимости, а в
release notes нет пометок о breaking changes — сгенерированный список был бы
выдумкой. Код-блоки в highlights не попадают.

### Адаптер OpenJDK

```bash
# фича-релизы JDK: 21 — JDK, на котором собирается проект
deps-watch upgrade jdk --from 21 --to 25 --out ./jdk-upgrade

# или следить за текущим выпущенным JDK
deps-watch upgrade jdk --from 21 --to latest --out ./jdk-upgrade
```

Версии — фича-релизы JDK (`25`). Список выпущенных мажоров берётся из ссылок
reference implementation на `jdk.java.net/archive/`; страница каждого мажора
`openjdk.org/projects/jdk/<major>/` содержит таблицу JEP и дату GA.

| Часть страницы | Куда попадает |
|---|---|
| список JEP | notes |
| первые JEP | highlights релиза |
| JEP с remove/deprecate | compatibility |

Availability остаётся пустым: JEP — не запись «API с версии». JDK 8–10
отклоняются — их страницы старше этой разметки.

### Адаптер .NET

```bash
# каналы .NET: переход с 8.0 на 10.0
deps-watch upgrade dotnet --from 8.0 --to 10.0 --out ./dotnet-upgrade

# или стартовать с канала, который уже закреплён в проекте
# (global.json sdk.version или TargetFramework в .csproj)
deps-watch upgrade dotnet --project . --to latest --out ./dotnet-upgrade
```

.NET обновляется по *каналам* (`8.0` → `10.0`), поэтому каждый канал диапазона
становится отдельным релизом. Всё берётся из структурного
`releases-index.json` — HTML не парсится:

| Часть индекса | Куда попадает |
|---|---|
| `channel-version`, `latest-release-date` | версия и дата релиза |
| `release-type`, `support-phase`, `eol-date` | notes (LTS/STS, срок поддержки) |
| `latest-sdk`, `latest-runtime` | notes и пункты чеклиста |
| `security`, `support-phase: eol` | предупреждения в чеклисте |

В метаданных релиза нет текста changelog, поэтому notes синтезируются из этих
полей, а `--to` по умолчанию — последний канал, всё ещё в активной поддержке.
`--from` может браться из `global.json` или `TargetFramework` в `.csproj` с
`--project`. Страница кэшируется; `--offline` пересобирает из кэша.

### Адаптер PHP

```bash
# миноры PHP: переход с 8.2 на 8.4
deps-watch upgrade php --from 8.2 --to 8.4 --out ./php-upgrade

# или стартовать с минора, закреплённого в проекте
# (.php-version или require.php в composer.json)
deps-watch upgrade php --project . --to latest --out ./php-upgrade
```

PHP обновляется по *минорам* (`8.2` → `8.4`), поэтому каждый минор диапазона
становится отдельным релизом с последним патчем этого минора. Всё берётся из
двух структурных JSON-документов — HTML не парсится:

| Часть JSON | Куда попадает |
|---|---|
| `index.php?json` (последний релиз мажора, `supported_versions`) | stable-минор и статус поддержки |
| `index.php?json&version=8&max=1000` (все релизы 8.x) | версия, дата и тег `security` |
| последний патч каждого минора | notes и пункты чеклиста |

В JSON релиза нет текста changelog, поэтому notes синтезируются из патча
(версия, дата, тег security, статус поддержки) и ссылаются на страницу релиза.
`--from` может браться из `.php-version` или `composer.json`
(`config.platform.php`, затем `require.php`) с `--project`. Страницы
кэшируются; `--offline` пересобирает из кэша.

### Адаптер Ruby

```bash
# миноры Ruby: переход с 3.3 на 4.0
deps-watch upgrade ruby --from 3.3 --to 4.0 --out ./ruby-upgrade

# или стартовать с минора, закреплённого в проекте
# (.ruby-version, строка ruby в Gemfile или .tool-versions)
deps-watch upgrade ruby --project . --to latest --out ./ruby-upgrade
```

Ruby обновляется по *минорам* (`3.3` → `4.0`), поэтому каждый минор диапазона
становится отдельным релизом с датой последнего патча этого минора. Всё берётся
из двух источников:

| Источник | Куда попадает |
|---|---|
| таблица `ruby-lang.org/en/downloads/releases/` | последний патч и дата каждого минора, stable-минор |
| `NEWS.md` ветки `ruby_<major>_<minor>` в `ruby/ruby` — «Language changes» | highlights релиза |
| тот же `NEWS.md` — «Compatibility issues» | список compatibility |
| весь `NEWS.md` | notes |

Preview-релизы (`4.1.0-preview1`) пропускаются. `--from` может браться из
`.ruby-version`, строки `ruby` в `Gemfile` или `.tool-versions` с `--project`;
`--to` по умолчанию — текущий stable-минор. Страницы кэшируются; `--offline`
пересобирает из кэша.

### Проверка пакета

```bash
# только целостность: пересчитать хэши против manifest.json
deps-watch upgrade check --dir ./upgrade-skill --local

# + поиск drift относительно текущего stable
deps-watch upgrade check --dir ./upgrade-skill
```

`check` пересчитывает SHA-256 для `SKILL.md` и всех файлов `references/...`,
сообщает о пропавших и изменённых. Без `--local` дополнительно спрашивает
реестр самой экосистемы пакета (releases.rs для Rust, python.org для Python)
о текущем stable и сравнивает с `range.to` — последним релизом, который реально
покрыт заметками, — поэтому пакет, собранный под старую цель, корректно
считается устаревшим. Код выхода 4 означает и drift, и подмену — это готовая
однострочная CI-проверка; `--json` печатает машиночитаемый отчёт с `known`,
`current`, `drift` и результатами по файлам.
