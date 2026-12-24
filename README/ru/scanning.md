# Сканирование: экосистемы, безопасность, карта использования, портфель

Часть [README на русском](../../README.ru.md).

## Экосистемы

| Экосистема | Манифесты | Реестр |
|---|---|---|
| Rust | `Cargo.toml` (+ `Cargo.lock`) | crates.io |
| Python | `requirements*.txt`, `pyproject.toml` (+ `uv.lock`) | PyPI |
| Dart | `pubspec.yaml` | pub.dev |
| Node | `package.json` (+ `package-lock.json`) | npm |
| Go | `go.mod` | proxy.golang.org |
| PHP | `composer.json` (+ `composer.lock`) | Packagist |
| C# / .NET | `*.csproj` (+ `Directory.Packages.props`, `packages.lock.json`) | NuGet |
| Ruby | `Gemfile` (+ `Gemfile.lock`) | RubyGems |
| Java / Kotlin | `pom.xml`, `build.gradle` / `build.gradle.kts`, `gradle/*.versions.toml` (имена из `settings.gradle(.kts)`) | Maven Central, Google Maven, Gradle Plugin Portal |

## Безопасность

`--security` опрашивает API [OSV.dev](https://osv.dev) по текущей версии каждой
зависимости. OSV агрегирует RustSec (`RUSTSEC-*`), GitHub-адвайзори (`GHSA-*`),
CVE и родные фиды остальных экосистем — один эндпоинт покрывает все девять
реестров. Найденное попадает в JSON в раздел `security` (`id`, `summary`,
`aliases`, `severity`, `severity_normalized`, `cvss`, `fingerprint`) с
дедупликацией по источникам; отозванные (`withdrawn`) адвайзори
отбрасываются. `severity_normalized` — канонический бакет
(`critical`/`high`/`moderate`/`low`/`none`) из текста адвайзори, иначе из полосы
CVSS v3.1.
`fingerprint` — стабильный id находки (`cargo:lodash:CVE-2020-8203`), не
зависящий от версии; его же используют `--baseline`, waivers и SARIF
`partialFingerprints`. С `--transitive` проверяется весь граф lockfile; такие
находки помечаются `"indirect": true` и `(transitive)` в тексте. Ошибки OSV
считаются в `security_errors` — сбой OSV никогда не выглядит как «уязвимостей нет».
`security_summary` разбивает цели по ролям (`production`, `development`,
`role_unknown`) и несёт `advisories_per_100_runtime`: advisories на runtime-целях
(production + неизвестная роль) на 100 runtime security targets; `null`, если
стадия security не запускалась или runtime-целей не было.

## Карта использования

`--usage` отвечает на вопрос «затронет ли апгрейд мой код вообще?». Каждая
зависимость ищется по исходникам (импорты / `use` / `require` / строковые
спецификаторы — лексический разбор, без парсеров и regex-крейтов):

```console
$ deps-watch . --usage
      usage: 6 referenced, 1 not referenced (0.01s)
  [cargo] rand: 0.9 -> 0.10.4 [major] (unused)
  [cargo] serde: 1 -> 1.0.229 [patch] (used in 1 file(s))
  NOT REFERENCED [cargo] rand 0.9
```

- JSON: у каждой записи `outdated` появляется `usage: {references, files,
  unused}`, а в корне — список `unused[]` зависимостей без найденных ссылок.
  Без `--usage` — `null`/пусто.
- **`unused` — подсказка, а не приговор.** Сопоставление лексическое: алиас,
  реэкспорт или пакет, чьё имя импорта не совпадает с именем пакета, найдены не
  будут. Если дерево прочитано не полностью (лимит файлов, нечитаемый или
  слишком большой файл), отчёт это сообщает — `usage_complete: false` в JSON и
  строка `WARNING` в тексте — и доверять `unused` нельзя.
- `impact: {files, modules, risk}` оценивает радиус апгрейда: `high` — ломающий
  bump, задевающий 3+ файла; `medium` — ломающий bump (или 5+ файлов); иначе
  `low`. В текстовом отчёте помечается только `high`.
- Имена крейтов ищутся в обоих написаниях (`webpki-roots` → `webpki_roots`), а
  сгенерированные каталоги (`target/`, `node_modules/`, `vendor/`, …)
  пропускаются — артефакты сборки не считаются использованием.
- Java/Maven **не** проверяется (нет надёжного сопоставления импортов) и
  отдаётся как `null`, но никогда как `unused`.
- Ограничения держат большие репозитории под контролем: 20 000 файлов,
  1 MiB на файл, 64 MiB суммарно.

## Портфель проектов

`--portfolio DIR` сканирует все проекты под `DIR` (до 5 уровней вглубь, максимум
200 проектов, служебные каталоги сборки и VCS пропускаются) и агрегирует
результат — ответ на вопрос «кто ещё сидит на старой версии?»:

```console
$ deps-watch --portfolio ~/work
portfolio: 12 project(s) | deps 61 | outdated 54 | errors 1
  ~/work/api — deps 7 | outdated 2 | security 0 | errors 0
  ~/work/web — deps 31 | outdated 12 | security 1 | errors 0 | HAS-UNUSED

outdated across the portfolio:
  [cargo] toml: 3 project(s) behind, latest 1.2.3+spec-1.1.0
  [npm] lodash: 2 project(s) behind, latest 4.18.1

shared dependencies (same dep in 2+ projects):
  [cargo] serde: 1.0.229 ×2, 1.0.210 ×1
```

`--json` отдаёт `{projects[], shared[], outdated[]}`: счётчики по проектам,
версии зависимостей с перечнем использующих проектов и union устаревших с
разбивкой по проектам. Коды выхода как в обычном режиме (`1` при ошибках, `3`
при дедлайне, `2` — если корень не читается как каталог).
- Найденный проект — граница: `manifest::scan` уже рекурсивно обходит его, так
что вложенные проекты считаются дважды. Каталог с собственным `.git`
тоже граница, когда на верхнем уровне манифеста нет (обёртки решений,
монорепо-чекауты): иначе один большой клон вложенными манифестами
выбирает весь бюджет поиска, и соседние проекты не попадают в отчёт.
- `shared` учитывает **все** прямые зависимости, включая актуальные.
