# MCP demo GIF: what it shows, where the numbers come from, how to refresh it

[`assets/demo-mcp.gif`](../assets/demo-mcp.gif) is the animated demo in the root
README (`## Demo` in [README.md](../README.md), `## Демо` in [README.ru.md](../README.ru.md)).
It is **1180×720, 113 frames, ~14.6 s, ~1.5 MB, looping** — and it is a *scripted
terminal transcript rendered with Pillow*, not a screen recording. Every number in it
comes from a real `deps-watch mcp` session (details below). The generator is
[`scripts/make-demo-gif.py`](../scripts/make-demo-gif.py).

## Story on screen

The repository is [fastify/fast-json-stringify](https://github.com/fastify/fast-json-stringify)
(shallow clone @ `5189506`, 2026-12-18) — a well-known repo with only a couple of
vulnerable direct dependencies. The terminal chrome says
`deps-watch MCP · connected · 7 tools · v1.128.0`.

| Step | Frame content |
|---|---|
| 1 | User types (English): “Scan this repo for vulnerable dependencies. If there is a safe update, tell me what to bump.” |
| 2 | `✻ Thinking...` → tool call `deps-watch · scan_dependencies` with `project="." include_security=true include_transitive=true scope="all"` → `16 dependencies · 10 outdated · 2 vulnerable` |
| 3 | Assistant: `fast-uri 4.0.0 → 4.2.4` — 11 advisories (7 high, 2 moderate, 2 low); `ajv 8.12.0 → 8.20.0` — 1 advisory (moderate). Asks: “Both are minor bumps. Update them? [y/N]” |
| 4 | User types **`y`** (agrees) |
| 5 | `update package.json`: `"fast-uri": "^4.0.0" → "^4.2.4"`, `"ajv": "^8.12.0" → "^8.20.0"` |
| 6 | `scan_dependencies` again: `16 dependencies · 8 outdated · 0 vulnerable` → “Done — both advisories are closed.” |

The other 8 outdated packages (eslint 9→10, neostandard 0.13→0.14, typescript 6→7 —
major bumps — plus rfdc, tinybench, tstyche, typebox, webpack) are deliberately left
out of the story. The repo has **no committed lockfile** (npm resolves from
`package.json`), which is why the “fix” is a range bump in `package.json`.

## Where the numbers come from

`deps-watch mcp` speaks JSON-RPC 2.0 over stdin/stdout (newline-delimited JSON).
Initialize it, then call the `scan_dependencies` tool:

```python
# minimal stdio probe; prints the report text returned by the MCP tool
import json, subprocess
p = subprocess.Popen(["deps-watch", "mcp"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                     text=True, encoding="utf-8")
def send(o): p.stdin.write(json.dumps(o) + "\n"); p.stdin.flush()
send({"jsonrpc": "2.0", "id": 1, "method": "initialize",
      "params": {"protocolVersion": "2025-03-26", "capabilities": {},
                 "clientInfo": {"name": "demo", "version": "1.0"}}})
p.stdout.readline()
send({"jsonrpc": "2.0", "method": "notifications/initialized"})
send({"jsonrpc": "2.0", "id": 2, "method": "tools/call",
      "params": {"name": "scan_dependencies",
                 "arguments": {"project": ".", "include_security": True,
                               "include_transitive": True, "scope": "all"}}})
while True:
    line = p.stdout.readline()
    if not line:
        break
    m = json.loads(line)
    if m.get("id") == 2:
        print(m["result"]["content"][0]["text"])   # the scan report as JSON text
        break
p.kill()
```

`tools/list` on 1.128.0 returns: `scan_dependencies`, `upgrade_package`,
`upgrade_plan`, `portfolio_scan`, `dependency_impact`, `compare_baseline`,
`explain_finding`. The `scan_dependencies` result is the same report JSON as the CLI
(`total`, `outdated[]`, `security[]`, `security_summary.vulnerable`, `errors`,
`timed_out`, …); the GIF uses `total`, the number of outdated entries,
`security_summary.vulnerable`, and for each vulnerable package its `name`, `current`,
`bumps`/latest, `vulns[].id`, `severity_normalized`.

**Before the bump** (captured 2026-12-18, deps-watch 1.128.0):

| Package | Current → latest | Advisories |
|---|---|---|
| `fast-uri` | 4.0.0 → 4.2.4 (minor) | 11 = 7 high, 2 moderate, 2 low |
| `ajv` | 8.12.0 → 8.20.0 (minor) | 1 = moderate |

`16 dependencies · 10 outdated · 2 vulnerable` (targets 16, production 6, safe 14).

**After the bump** — `package.json` only: `"fast-uri": "^4.0.0" → "^4.2.4"`,
`"ajv": "^8.12.0" → "^8.20.0"`; no lockfile exists in the repo — rescan:

`16 dependencies · 8 outdated · 0 vulnerable` (`security = []`, `security_summary.vulnerable = 0`).

To refresh the numbers (advisories change weekly), run the probe above before and
after editing the clone. Then update the strings in `scripts/make-demo-gif.py` and the
two README captions.

## Regenerate the GIF

```bash
pip install pillow
python scripts/make-demo-gif.py                 # writes assets/demo-mcp.gif
# flags: --out PATH   --font-dir DIR
```

- **Fonts**: Consolas is used on Windows (`consola.ttf` / `consolab.ttf`); DejaVu Sans
  Mono (`DejaVuSansMono.ttf` / `-Bold.ttf`) is the Linux fallback. Pass `--font-dir DIR`
  if neither is found.
- **Glyph gotcha**: Consolas renders `❯` and `✓` as tofu boxes. The script uses `›`
  for the prompt and `√` for check marks (both render); `→`, `·`, `—`, `●`, `█` work.
  Do not switch back to `❯`/`✓` without checking a frame.
- **Timeline**: `snap(ms, rows)` appends one frame with that duration. Typing is one
  frame per character (32 ms), the thinking dots are three 330 ms frames, holds are
  `snap(900, …)`/`snap(2600, …)` near the end. Total ≈ 14.6 s. Editing the text is
  done in the “build the transcript” section: rows are lists of `(text, colour,
  bold)` tuples; prompt rows are built with `prompt_row()` / `with_cursor()`.
- Output sanity: 114 frames before Pillow `optimize=True` → 113 stored frames (one
  identical frame is merged), 1180×720, ~1.56 MB, 14.644 s. A run from a fresh checkout
  must produce 1557014 bytes — the same GIF as [`assets/demo-mcp.gif`](../assets/demo-mcp.gif).
- After a repro, check README image links (`node` link check or `gh api`) and that the
  captions still match the numbers. The captions say **“Scripted terminal demo on
  real `deps-watch mcp` output”** — keep that honest wording: it is not a live LLM
  turn, the transcript is rendered but its data is real.

## Files involved

| File | Role |
|---|---|
| [`assets/demo-mcp.gif`](../assets/demo-mcp.gif) | the GIF shown in README.md / README.ru.md |
| [`scripts/make-demo-gif.py`](../scripts/make-demo-gif.py) | Pillow generator: colours, fonts, transcript rows, timings |
| [`README.md`](../README.md) § Demo, [`README.ru.md`](../README.ru.md) § Демо | image + caption |
| this file | data provenance, MCP probe, refresh recipe |

The clone used for the numbers is only a scratch copy — nothing under
`dw-pr-work/` is part of the repository. The demo of the repo's own suite (twelve
projects) is the separate `demo/README.md` run.
