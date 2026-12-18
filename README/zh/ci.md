# CI 与 pull request

属于 [deps-watch README 中文版](../../README.zh.md)。

## CI 与 pull request

GitHub Actions、GitLab CI、Jenkins、Bitbucket Pipelines、CircleCI、Azure Pipelines 和 pre-commit hook 的完整可复制配方在 [CI-RECIPES.md](../../CI-RECIPES.md)；本节介绍这些配方用到的报告格式和 flag。

`--format markdown` 打印一份紧凑报告，适合放到 PR 评论或 CI step summary 里：一张指标表，加上可折叠的段落（过时依赖、安全公告、审计发现、baseline 差异和 aging）。`--format md` 等价。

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

`--changed-files FILE` 用来传入 pull request 改到的 manifest。列表就是 CI 已有的东西（`git diff --name-only > changed.txt`）；deps-watch 把它和自己解析过的 manifest 对上，所以它自己从不运行 git。`--format markdown` 会多出 “Changed manifests” 一节，`--format github` 会为每个 manifest 发一条 `notice`，`--json` 会增加一个 `changed_manifests` 数组。相对路径从项目根解析。

`--format github` 打印 GitHub Actions workflow 命令而不是文档，因此 runner 会把每条 finding 显示为内联注解：critical/high 安全公告和许可证拒绝是 error，其他公告和审计发现是 warning，可用更新是 notice。失败的查询也是 error。被 waiver 的公告会被跳过，所以 waiver 同时让注解和报告都安静下来。

```yaml
      - name: Scan
        run: deps-watch . --security --audit --format github
```

`--format junit` 写出给 CI 仪表盘的 JUnit XML 报告：advisory 或审计发现是 `<failure>`，被 waiver 的 advisory 是 `<skipped>`，失败的查询是 `<error>`，可用更新是 pass 的 test case，其 `<system-out>` 记录升级。用你 CI 的 test-results 步骤发布它。

`--format sarif` 给每个被 waiver 的 advisory 标上 `suppressions` 条目（`kind: external`、`status: accepted`，justification 来自 waiver 的 reason），这样 code scanning 把它显示为 suppressed 而不是新 alert。文本摘要仍会显示 `waivers: active, suppressed, expired`。

```yaml
      - name: JUnit report
        if: always()
        run: deps-watch . --security --audit --format junit > deps-watch.xml
```

当策略门失败时扫描以 4 退出，所以 job 会失败，但报告仍会生成 — 用 `if: always()` 发布它。`upgrade check --format markdown` 为升级包生成同类的块。

投递本身留在二进制之外：deps-watch 从不运行 git，也不读 token。发表评论（`gh pr comment`、GitLab API）是对报告的薄封装，它的 token 来自 CI 的 secret store。
