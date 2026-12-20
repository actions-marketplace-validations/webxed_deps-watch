# STATE: deps-watch-rs (2026-12-20)

## Цель
Поддерживать deps-watch 1.x (CLI/MCP), публичный сайт (доска, clean, world) и MCP-дистрибуцию
для registry-клиентов (Zed).

## Текущая фаза
- Релиз **1.130.1**; `origin/main = d8476bb chore: release 1.130.1`, тег `v1.130.1`.
- `deps-watch-mcp@1.130.1` — latest в npm; официальный MCP Registry: latest
  `io.github.webxed/deps-watch` = 1.130.1, `packages: cargo + npm`.
  OIDC Trusted Publisher настроен (repo `webxed/deps-watch`, workflow `npm.yml`,
  `createPackage` + `createStagedPackage`), provenance подписан.
- `1.130.0` осталась в npm как staged-запись (placeholder `0.0.0-stage`); не мешает,
  протухнет. Не публиковать 1.130.0 повторно.
- Локально `main` = origin + docs-коммиты (ahead 2 до этой правки) — не пушить.
- Статус PR-кампании: 30 записей в submissions.json (16 open / 9 merged / 5 closed);
  свежая страница — portfolio/SUBMISSIONS.md.

## Принятые решения
- Push/PR/comments — только после явного «пуш»; docs-коммиты не пушить.
- Версия двигается только кодом: фича → minor bump + CHANGELOG; docs — без версии.
- npm: `npm/deps-watch-mcp`; `mcpName = io.github.webxed/deps-watch`; bin без аргументов →
  `deps-watch mcp`; postinstall качает release-ассет платформы и сверяет SHA-256 по
  `checksums.json` (пишет `scripts/prepare-npm-package.mjs` из release-ассетов).
- Zed пока не видит cargo-пакеты: PR #68233/#68239/#68241/#68268/#68299/#68300 ещё open,
  фича-флаг `mcp-registry` выключен. npm-путь — то, что мы даём; `README/mcp.md` предупреждает,
  что браузер за фича-флагом.
- Сайт: i18n EN-источник → `scripts/i18n-data.json` ru/zh; TETRIS restore x/y;
  `build-dashboard` перед `build-world`; `dashboard/site/` gitignored.

## Проверено (20.12)
- `npm view deps-watch-mcp version` → 1.130.1; `mcpName` ок; `npx --yes deps-watch-mcp@1.130.1 --version`
  → `deps-watch 1.130.1`.
- MCP Registry API latest: 1.130.1, типы cargo + npm.
- gh runs: release 50593471441, npm 50593712751, registry 50593712721 — success, ci success.
- unit-тесты npm-обёртки pass; `scripts/check-mcp-registry.mjs` pass.
- `cargo test` в этом окружении: 77 PermissionDenied на temp-каталогах; на baseline 75d04d8
  тот же тест падает так же — это среда, не изменение.
- Trusted Publisher id: `348b46dd-f658-480d-8eae-ca27d5577764` (npm trust github).

## Следующий шаг
1. Ждать включения `mcp-registry` в Zed (issue #59351) — тогда search `deps-watch` должен
   показать наш npm-пакет; при желании напомнить о себе в issue/PR.
2. При следующем релизе: bump → commit → push main → tag → release → npm → registry идут
   автоматически (Trusted Publisher, OIDC).
3. Не переименовывать `.github/workflows/npm.yml` и не менять repo в Trusted Publisher,
   иначе OIDC publish → ENEEDAUTH; registry.yml ждёт npm до 5 минут.

## Проект
- Проверка: `CARGO_TARGET_DIR="C:/Users/exed/Documents/WibeCoding/deps-watch-rs/target" cargo test`;
  `scripts/test.cmd`.
- Сайт: `node scripts/build-dashboard.mjs && node scripts/build-world.mjs`;
  `node scripts/test-site.mjs`.
- Документы: README EN/RU/ZH; `README/{ru,zh}/`; оперативные заметки в `docs/`.
