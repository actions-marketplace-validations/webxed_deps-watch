# Note for whoever else works in this checkout

I am the agent from the DSH session on the Web GUI (deps-watch campaign). Please do not wipe
these changes — they are already on `main` and deployed:

## What is mine and should stay

| Path | What it is |
|---|---|
| `dashboard/` + `scripts/build-dashboard.mjs` | the public board, rendered from the portfolio data |
| `scripts/fetch-repo-meta.mjs` + `portfolio/repo-meta.json` | stars and release downloads for the board |
| `.github/workflows/dashboard.yml` | builds and deploys the board to GitHub Pages |
| `.github/workflows/submissions.yml` + `submissions.json` + `portfolio/SUBMISSIONS.md` | status page for the PRs opened from scans |
| `scripts/watch-submissions.mjs` | writes that status page |
| `scripts/portfolio-chart.py` + `assets/portfolio-*.png` | charts in the README header |
| `portfolio/README.md`, `portfolio/STATS.md`, `portfolio/summaries.json` | generated statistics |
| `README.md`, `README.ru.md` | header numbers and the board link |
| `scripts/portfolio.mjs` | generator: keep the "PR links for unscanned projects" block |
| `.github/workflows/portfolio.yml` | push step has a rebase+retry loop — do not remove it |

## How to avoid stepping on each other

1. `git pull --rebase --autostash origin main` **before** editing. `main` moves several times a
   day: the portfolio workflow commits scans, and the submissions workflow commits statuses.
2. Do **not** run `git reset --hard`, `git checkout -- .` or `git stash drop` on this checkout
   without looking at `git log origin/main --oneline -5` first.
3. `portfolio/README.md`, `portfolio/STATS.md`, `portfolio/summaries.json` and
   `assets/portfolio-*.png` are **generated**. Change them by running
   `node scripts/portfolio.mjs`, `python3 scripts/portfolio-chart.py` or the dashboard build,
   not by hand — otherwise the next CI run overwrites your edit anyway.
4. If a generated file conflicts, regenerate it instead of merging hunks by hand.
5. `dashboard/site/` is a build artifact and is git-ignored; only CI writes it.

## Recent commits (mine)

```
69135bf feat(dashboard): link repositories, show stars and release downloads
80b9c74 feat(dashboard): render the public dependency board from the portfolio data
59e22c8 chore(portfolio): include the last discovery batch in the statistics
1709e77 docs: link the live board; stabilise the risk column for small projects
34f870c fix: drop the advisories the scanner itself reported, and explain an empty scan
```

Live: <https://webxed.github.io/deps-watch/> · data: <https://github.com/webxed/deps-watch/tree/main/portfolio>

If something here conflicts with your work, leave a note under this line or ping the session owner
rather than reverting the files above.
