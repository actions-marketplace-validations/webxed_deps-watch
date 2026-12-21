# STATE: deps-watch-rs (2026-12-20)

## Цель
Поддерживать deps-watch 1.x (CLI/MCP), публичный сайт (доска, clean, world) и MCP-дистрибуцию для registry-клиентов.

## Текущая фаза
- HEAD `a73488d feat(world): dress solar planets for New Year`; последний запушенный `origin/main = 2bf3e48`; локально ahead2 (тест-коммит соседа e62364b + праздничный декор), не пушить.
- Релиз **1.130.1** (`v1.130.1`); `deps-watch-mcp@1.130.1` latest в npm, MCP Registry latest `io.github.webxed/deps-watch` = 1.130.1 (cargo + npm). OIDC Trusted Publisher.
- `1.130.0` staged (placeholder `0.0.0-stage`) — не публиковать повторно.
- TETRIS: фигуры получают имена пакетов (в проекте — прямые зависимости, в экосистеме — union), CURRENT/NEXT в HUD; **BUILD PROGRESS** +10% за каждую сгоревшую линию, 100% = done; прогресс и имена сохраняются, старые сейвы без имён бэкфиллятся; тема (fresh/stale, holey, critical/high) привязана к срезу — смена репозитория начинает новую игру с его палитрой; на уровне планеты подхватывается последний сейв (со своей темой), RESTART даёт новую игру с темой планеты. На 100% (10 линий) — экран **PACKAGE BUILT!** со статистикой, CHECK IT ! → `tetris-run.yml` issue (self-reported) и CONTINUE; winSeen сохраняется. **CONTINUE →** новый билд: 0% / level 1 / чистое поле, следующий проект той же экосистемы (q↓, deps↓), новый theme/набор имён, общий score сохраняется; originKey в сейве держит цепочку при reload в исходном репо/планете.
- `main = origin/main + 3` (e62364b — тест соседа; a73488d — зимний декор; этот STATE) — не пушить; локальные docs-заметки соседей в main не входят. CI после tier-раскраски первый раз упал на медленном AUTO-тесте; 4470f2b выигрывает стадию hard drop, затем включает AUTO на winner-экране и проверяет падение.
- Scan-request workflow: триггер `labeled`/`edited` (без `opened`). `tetris-run.yml` снова несёт `labels: ["scan-request"]`, поэтому победа тоже запускает скан; #17 после ручной метки — run 50626554616 success, отчёт в issue.
- Солнечная карта: golden-angle фазы + одна угловая скорость 0.16 + `ry = rx*0.42`; центры планет кликабельны, видимые диски не перекрываются (тест проверяет 8 замеров вращения).
- Mobile-фикс после разрядки: viewBox `60 0 1280 900` и aspect 1280/900 (все hit-круги влезают), touch-тап по планете идёт через click, а не pointerdown (без фантомного открытия TETRIS); проверены 390×844 и 320×720.
- Project star: если GitHub Dependency Graph дал только имена (нет per-package freshness), узлы/нити/центр/чипы наследуют tier проекта (red/amber/green), а не slate-голубой; demo CycloneDX сохраняет индивидуальные цвета. Легенда/dmeta/i18n объясняют fallback.
- New Year (только solar map): у каждой из 10 планет `.planet-holiday` — статичная снежная шапка `.holiday-snow` и маленькая золотая звезда `.holiday-star`; без анимации/фильтров/частиц, `aria-hidden="true"`, `pointer-events="none"`. Hit-circle остаётся первым child; подписи и клики не трогаем.
- PR-кампания: 30 записей в submissions.json (16 open / 9 merged / 5 closed); свежая страница — portfolio/SUBMISSIONS.md.

## Принятые решения
- Push/PR/comments — только после явного «пуш»; docs-коммиты не пушить.
- Версия двигается только кодом: фича → minor bump + CHANGELOG; сайт-фичи версию не трогают.
- npm: `npm/deps-watch-mcp`; `mcpName = io.github.webxed/deps-watch`; postinstall качает release-ассет и сверяет SHA-256 по `checksums.json`.
- Zed пока не видит cargo-пакеты (issue #59351; feature-флаг закрыт) — npm-путь есть.
- Сайт: i18n EN → `scripts/i18n-data.json` ru/zh; `build-dashboard` перед `build-world`; `dashboard/site/` gitignored.
- Идеи вложенности world до библиотек/кода — `docs/PLAN.md`, D1 (2.0, не начато).

## Проверено
- `npm view deps-watch-mcp version` → 1.130.1; `npx --yes deps-watch-mcp@1.130.1 --version` → 1.130.1.
- MCP Registry API latest 1.130.1, cargo + npm; gh runs release/npm/registry/ci success.
- `node scripts/build-dashboard.mjs && node scripts/build-world.mjs` → ok; `node scripts/test-site.mjs` → **58 passed, 0 failed** (~73.5 с); новый holiday-тест: 10/10 планет со снежными шапками и звёздами, без анимации/фильтров, pointer-events none, hit-circle первым child. Mobile 390×844: декор виден, hit centres все ok. Дата-тест/раскраска: red non-demo проект проверяет red fill/stroke чипов и центра, demo сохраняет несколько цветов. Dashboard 50731896412 success для 4470f2b; AUTO-тест: фигура опускается по клеткам до фиксации, затем начисляет 2×rows; после CONTINUE AUTO продолжает. CONTINUE-тест проверяет: hard drop в новом пакете увеличивает общий score, reload его сохраняет, RESTART сбрасывает в 0. Мобильный CDP 390×844: touch AUTO после CONTINUE (y 5→6, board 4, score 176), 0 исключений; 320×720: без overflow, hit-круги влезают.
- Extract inline world JS → `node --check` exit 0; CDP screenshot of new TETRIS HUD ok.
- `cargo test` тут падает 77 PermissionDenied на temp-каталогах — среда, same baseline.

## Следующий шаг
1. Ждать включения `mcp-registry` в Zed; npm-путь готов.
2. При следующем релизе: bump → commit → push main → tag → release → npm → registry автоматически.
3. Просмотреть TETRIS-идею вживую; при желании — расширить (библиотеки) только после решения по 2.0.

## Ловушки
- Не переименовывать `.github/workflows/npm.yml` и repo в Trusted Publisher — OIDC publish → ENEEDAUTH.
- 1.130.0 staged не перепубликовать — latest 1.130.1.
- После reload world-проекта `state.project` появляется только после zoom-анимации (~620 мс); тесты ждут.
- В TETRIS `T()` undefined ронял paused draw и убивал rAF; helper добавлен. Сейв привязан к `theme.key`; смена репозитория начинает новую игру, а на планете подхватывается последний сейв.
- Тесты сайта требуют Chrome; `SITE_TEST_FILTER=...` — для подмножества.
- Тесты после открытия проекта ждут полный zoom: `backbar` + `dep opacity=1` + `!window.__dwAnimating()` (иначе DOM мог выглядеть готовым при ещё активном `anim`, клик по back игнорировался; 900ms sleep на CI уже флакал).
- TETRIS CONTINUE хранит `originKey`: при restore в проекте сохранённая theme принимается, только если originKey совпадает с текущим repo; смена repo по-прежнему сбрасывает. Не терять originKey в `tetrisSave`/`tetrisRestore`.
- TETRIS AUTO выбирает позицию один раз (`tetrisAutoTarget`), затем роняет фигуру по строке с шагом `max(45, round(dropEvery/10))` (~80мс на уровне 1), очки за drop = 2×rows при фиксации. Сбрасывать target/rows в spawn, toggle, rescue. Частый CDP-waitFor душит rAF в тестах — ждать циклами sleep(500).
- Project star fallback: не подменять `d.tier` (slate нужен, чтобы не считать чужие direct-чипы fresh/outdated в досье); для отображения использовать `TCOLOR[p.tier]`. Новые строки легенды/dmeta должны иметь пару в `scripts/i18n-data.json` (ru+zh).

## Проект
- гейт: `CARGO_TARGET_DIR="C:/Users/exed/Documents/WibeCoding/deps-watch-rs/target" cargo test`; `scripts/test.cmd`.
- сайт: `node scripts/build-dashboard.mjs && node scripts/build-world.mjs && node scripts/test-site.mjs`.
- язык документов: ru; README также EN/RU/ZH.
