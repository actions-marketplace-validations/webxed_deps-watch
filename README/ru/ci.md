# CI и pull request

Часть [README на русском](../../README.ru.md).

## CI и pull request

Готовые рецепты для GitHub Actions, GitLab CI, Jenkins, Bitbucket Pipelines, CircleCI, Azure
Pipelines и pre-commit лежат в [CI-RECIPES.md](../../CI-RECIPES.md); этот раздел описывает форматы
отчётов и флаги, которые эти рецепты используют.

`--format markdown` печатает компактный отчёт для комментария в PR или CI step
summary: таблица метрик плюс сворачиваемые секции — устаревшие зависимости,
security advisories, audit, delta по baseline и aging. `--format md` — то же.

```yaml
# .github/workflows/deps-watch.yml
name: deps-watch
on:
  pull_request:
  schedule: [{ cron: "0 6 * * 1" }]
permissions:
  contents: read
  pull-requests: write
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: cargo install deps-watch --locked
      - name: Scan
        run: |
          deps-watch . --security --format markdown \
            --fail-on-severity high | tee deps-watch.md
      - name: Step summary
        if: always()
        run: cat deps-watch.md >> "$GITHUB_STEP_SUMMARY"
      - name: PR comment
        if: always() && github.event_name == 'pull_request'
        run: gh pr comment "$PR" --body-file deps-watch.md
        env:
          PR: ${{ github.event.pull_request.number }}
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

```yaml
# .gitlab-ci.yml
deps-watch:
  image: rust:latest
  script:
    - cargo install deps-watch --locked
    - deps-watch . --security --format markdown > deps-watch.md
  artifacts:
    when: always
    paths: [deps-watch.md]
```

`--changed-files FILE` передаёт манифесты, которые затронул pull request. Список
уже есть в CI (`git diff --name-only > changed.txt`); deps-watch сопоставляет его
с разобранными манифестами, поэтому сам git не запускает. `--format markdown`
получает секцию "Changed manifests", `--format github` печатает один `notice` на
манифест, а `--json` добавляет массив `changed_manifests`. Относительные пути
разрешаются от корня проекта.

`--format github` печатает команды workflow GitHub Actions вместо документа,
поэтому runner показывает каждую находку inline-аннотацией: critical/high
advisories и запреты лицензий — ошибки, остальные advisories и audit-находки —
предупреждения, доступные обновления — уведомления. Ошибки lookup — тоже ошибки.
Waiver'ы пропускаются, так что исключение гасит и аннотацию, и запись в отчёте.

```yaml
      - name: Scan
        run: deps-watch . --security --audit --format github
```

`--format junit` пишет JUnit XML отчёт для CI-дашбордов: advisory или
аудит-находка — это `<failure>`, waived advisory — `<skipped>`, неудачный lookup —
`<error>`, а доступное обновление — проходящий test case, в `<system-out>`
которого записан bump. Публикуйте его шагом test-results вашего CI.

```yaml
      - name: JUnit report
        if: always()
        run: deps-watch . --security --audit --format junit > deps-watch.xml
```

`--format sarif` помечает каждый waived advisory записью `suppressions`
(`kind: external`, `status: accepted`, justification из reason waiver'а), чтобы
code scanning показывал его как подавленный, а не как новую тревогу. Текстовая
сводка по-прежнему печатает `waivers: active, suppressed, expired`.

Скан завершается с кодом 4 при нарушении политики, поэтому job падает, а отчёт
всё равно создаётся — публикуйте его через `if: always()`. `upgrade check
--format markdown` даёт такой же блок для upgrade-пакета.

Доставка остаётся вне бинаря: deps-watch не запускает git и не читает токены.
Публикация комментария (`gh pr comment`, GitLab API) — тонкая обёртка над
отчётом, токен берётся из секретов CI.
