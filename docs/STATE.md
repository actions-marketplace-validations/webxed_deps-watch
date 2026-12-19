# STATE: deps-watch-rs (2026-12-19)

## Цель
Поддерживать deps-watch 1.x (CLI/MCP) и публичный сайт деплоя: доска риска, clean-каталог и deps-watch world. Релиз — 1.129.2; сейчас проверяем и документируем сайт.

## Текущая фаза
origin/main `ab34051`; локально ahead 8 (docs-коммиты + header invite) — не пушить. База docs: `c9c05d8`, `cdb507d`.
- Волна сайта: mobile, RU/ZH i18n, панорама Y, кнопка ТЕТРИС, автосейв, holey→red, AUTO, favicon.ico — всё уже на origin/main.
- deploy run `50482305627` success; live https://webxed.github.io/deps-watch/world.html?v=10
- READMEs обновлены (952 / 100 951 / 11 328 / 1 988 / 15 253 / 55%) + новый board-overview.png; записка в NEIGHBOR.md.
- Header invite: главная и clean показывают реальные кадры ТЕТРИСА (анимированный WebP 42 KB, `loading=lazy`, без игрового JS) и ведут в `world.html?play=tetris`.

## Принятые решения
- Push/PR/comments — только после явного «пуш»; соседние docs-коммиты не пушить.
- i18n: английский шаблон — источник; ru/zh в `scripts/i18n-data.json`; язык по navigator.language → localStorage `dw_lang` → `?lang=en|ru|zh`.
- holey = `vulnerable > 0` для выбранного среза (проект или экосистема) → все блоки TET_RED.
- AUTO: El-Tetris score + target aggregate height 90; rescue очищает верхние ряды до посадки фигуры.
- favicon.ico: 7 размеров (16–256), тёмная плашка; SVG остаётся fallback.

## Проверено
- `node scripts/build-dashboard.mjs` → 952 repos, 100 951 deps; `node scripts/build-world.mjs` → ok.
- `node scripts/portfolio.mjs` → 953 (включает unscanned PR row), diff пуст.
- CDP: RU/ZH flow, переключение языка сохраняет глубину, mobile 390/320, pan Y, Tetris restore/auto 50 c без game over, reload хранит auto.
- `gh run view 50482305627` → success; live favicon.ico 200 image/vnd.microsoft.icon.
- `cargo test` / clippy не запускались — эта фаза только сайт и docs.

## Следующий шаг
1. Сверить `git fetch origin main` и `git log --oneline -8`: соседи могут добавить docs или новые сканы.
2. Для правок сайта собрать оба builder-скрипта, добавить новые строки в i18n-data, прогнать CDP-сценарии.
3. После явного «пуш» отправить только свои коммиты через worktree/cherry-pick и дождаться dashboard.yml.

## Ловушки
- `docs/` gitignored: новые файлы — `git add -f`; tracked STATE/NEIGHBOR менять можно.
- `tetrisRestore` обязан восстанавливать x/y (иначе NaN; fix `61c6a68`).
- Сначала build-dashboard, потом build-world: i18n.js и favicon.ico пишет dashboard.
- На русской машине язык сайта может стать ru по умолчанию: e2e открывать с `?lang=en`.
- `portfolio.mjs` считает 953 проекта (есть строка PR без скана), доска — 952 строки; это не рассинхрон.

## Проект
- Проверка: `CARGO_TARGET_DIR="C:/Users/exed/Documents/WibeCoding/deps-watch-rs/target" cargo test`; `scripts/test.cmd`.
- Сайт: `node scripts/build-dashboard.mjs && node scripts/build-world.mjs`.
- Документы: README EN/RU/ZH; оперативные заметки в docs/ (частично ignored).
