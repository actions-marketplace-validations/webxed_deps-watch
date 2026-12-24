# TETRIS — продуктовый контракт

Закреплено 2026-12-25. Это отслеживаемый файл, в отличие от локального
`docs/STATE.md`. Перед правками `scripts/world-template.html`, TETRIS-формы
или scan workflow — сверить с этим списком. Решения ниже уже приняты
пользователем; не менять их молча.

## Что это

- TETRIS живёт на `world.html`: баннер сверху / кнопка под backbar после входа
  в планету или проект; глубокий вход — `world.html?play=tetris`.
- Срез = проект или планета. Кубики получают имена пакетов из среза:
  в проекте — прямые зависимости, на планете — union зависимостей её проектов.
- Тема привязана к срезу: fresh/stale цвета, `holey` (есть `vulnerable`) делает
  все блоки красными, в HUD видны `critical`/`high`. Ключи темы: `project:<slug>`
  и `eco:<key>`.
- Смена репозитория начинает новую игру с его темой и именами; на уровне планеты
  подхватывается последний сейв с его сохранённой темой. `RESTART` в проекте
  возвращает тему проекта, на планете — тему планеты.
- Автосейв в `localStorage` под `depsWatchWorld.tetris.v1`.

## Победа, CONTINUE, очки

- Каждая сгоревшая линия даёт +10% **BUILD PROGRESS**; 10 линий = 100%.
- На 100% — экран **PACKAGE BUILT!** со статистикой; игра замирает, клавиши и
  D-pad не играют, пока открыт overlay.
- **CHECK IT !** открывает GitHub issue по шаблону `tetris-run.yml`:
  `repository`, `score`, `lines`, `level`. Результат самозаявленный.
- На экране победы фокус по умолчанию — на **CONTINUE**, и Enter запускает следующий пакет, а не CHECK IT !. CHECK IT ! остаётся доступной мышью или Tab + Enter (её собственный фокус).
- **CONTINUE** не возвращает к 100%, а начинает новый пакет: 0%, пустое поле,
  level 1, новый проект той же экосистемы (следующий после текущего в порядке
  `q ↓`, `deps ↓`; с планеты — первый), его тема и пул имён. Общий score
  сохраняется. Затем цикл повторяется.
- `originKey` в сейве держит цепочку: reload в исходном репозитории возвращает
  продолжение (текущий `theme` может быть уже другим проектом), переключение на
  другое repo сбрасывает цепочку, планета продолжает последний сейв.
- Счёт растёт от линий и drop-поинтов, при CONTINUE не обнуляется, переживает
  reload; обнуляется только `RESTART` / новая игра.
- **LEVEL — общий для всей цепочки пакетов** и не сбрасывается при CONTINUE:
  хранится как `totalLines` (суммарно сгоревшие линии), `level = 1 + floor(totalLines / 10)`,
  от него же зависит скорость `dropEvery`. `lines` — только BUILD PROGRESS
  текущего пакета (на CONTINUE становится 0). `totalLines` входит в сейв;
  для старых сейвов без него fallback из `lines`/`level`. `RESTART` обнуляет
  totalLines и возвращает LEVEL 1.
- Winner overlay не должен продолжать игру; `winSeen` — часть сейва.

## AUTO

- AUTO выбирает позицию/поворот один раз и затем **видимо роняет фигуру по одной
  строке**; нельзя возвращать мгновенный `tetrisHard()` из старого AUTO.
- Шаг drop — `max(45, round(dropEvery / 10))` мс (~80 мс на уровне 1); вниз —
  пока не столкнётся. Очки за drop: `2 × rows` при фиксации.
- План/счётчик строк сбрасываются в `tetrisSpawn`, `tetrisToggleAuto`,
  `tetrisAutoRescue` (и, значит, после CONTINUE/RESTART). После CONTINUE AUTO
  остаётся включённым и продолжает играть.

## Проигрыш → скриншот и issue без скана

- На GAME OVER появляется loss-диалог со статистикой, превью и кнопками:
  `SCREENSHOT + ISSUE`, `DOWNLOAD PNG`, `RESTART`; фокус по умолчанию — `RESTART`.
- Скриншот — это canvas поля (`tetrisBoard`), снятый с кадром `GAME OVER`; он доступен
  как PNG для скачивания и кладётся в буфер обмена через Clipboard API.
- `SCREENSHOT + ISSUE` открывает GitHub-форму `tetris-loss.yml` с prefill
  `repository`, `score`, `lines`, `level`. Пользователь вставляет скриншот
  (Ctrl+V / Cmd+V) в поле Screenshot. Если clipboard недоступен — `DOWNLOAD PNG`
  и прикрепить вручную.
- **Loss-форма НЕ должна запускать скан:** у `tetris-loss.yml` нет `labels`
  (`scan-request` тоже), title начинается с `TETRIS loss:`, а URL не передаёт
  `labels`. Это отдельный отчёт об игре, не запрос зависимостей.
- `RESTART` (кнопка loss-экрана или клавиша R) закрывает loss-диалог и начинает
  новую игру; сейв после GAME OVER удалён.

## Скан по победе — важный продуктовый инвариант

- Шаблон `tetris-run.yml` ставит `labels: ["scan-request"]`; метка из формы
  приходит после `opened`, поэтому `scan-request.yml` слушает
  `issues: [labeled, edited]` (не `opened`).
- **Любой GitHub-пользователь, который может открыть issue в этом репозитории,
  может через TETRIS-победу или обычную Scan request форму запустить скан
  выбранного публичного репозитория.** Не добавлять проверку
  `author_association` или allowlist в `scan-request.yml`: это откатывает
  изначальную идею продукта (решение пользователя, 2026-12-25).
- `/scan`-комментарии — другой путь: бот (`scan-command.yml` / `scan-bot.yml` /
  `templates/deps-watch-bot.yml`) принимает их только от
  OWNER / MEMBER / COLLABORATOR. Issue-формы этим гейтом не ограничивать.
- `concurrency` для этих workflow должна быть **на уровне job’а (после `if`)**, а
  не workflow: иначе `issue_comment`/`issues.edited` от постороннего события
  входит в группу до проверки `if` и отменяет уже идущий скан. Это относится к
  `scan-command.yml`, шаблону бота и обоим job’ам `scan-request.yml`.
- Скан по форме — не доказательство сборки; это отдельный реальный отчёт
  deps-watch в комментарии issue.

## Мобильное и оформление

- Мобильный viewBox `60 0 1280 900`, aspect 1280/900; все hit-круги планет
  влезают. Touch-тап планеты входит через `click` после `pointerup`, а
  `pointerdown` — только мыши (иначе синтетический click попадал в TETRIS).
- Телефонный TETRIS: D-pad, кнопки в viewport, touch-тап продолжает работать.
- Раскраска звёзд проекта: где нет per-package freshness (GitHub graph), узлы,
  нити, центр и чипы наследуют tier проекта (red/amber/green); demo CycloneDX
  сохраняет индивидуальные цвета. Легенда и i18n это объясняют.
- Новогодний декор планет — статичные снежная шапка и маленькая звезда, без
  анимаций/фильтров/частиц; `aria-hidden`, `pointer-events="none"`, hit-circle
  остаётся первым child. «Не переусердствовать с эффектами».
- Тесты после открытия проекта ждут `!window.__dwAnimating()` (полный zoom);
  частый CDP-`waitFor` душит rAF во время долгого AUTO-падения — ждать
  циклами `sleep`.

## Где смотреть код и проверки

- `scripts/world-template.html` — весь world + TETRIS.
- `scripts/test-site.mjs` — CDP-тесты: имена/прогресс, темы/сейвы, победитель,
  CONTINUE, score, AUTO, tier-цвета, winter-декор, mobile.
- `.github/ISSUE_TEMPLATE/tetris-run.yml`, `.github/ISSUE_TEMPLATE/tetris-loss.yml`, `.github/workflows/scan-request.yml`,
  `scan-command.yml`, `scan-bot.yml`, `templates/deps-watch-bot.yml`.
- Сборка и проверка: `node scripts/build-dashboard.mjs && node scripts/build-world.mjs && node scripts/test-site.mjs`.
  На 2026-12-25 — **59 passed**.
