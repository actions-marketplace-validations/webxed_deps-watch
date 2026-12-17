# Authors, acknowledgements, branding

Part of the [deps-watch README](../README.md).

## Authors

- markovskiy.pavel <[EMAIL_REDACTED]>
- DeepSeek Harness & Brothers

## Acknowledgements

- **[CodeGraph](https://github.com/colbymchenry/codegraph)** — thanks for the
  dependency-graph idea: the transitive lockfile walk (`--transitive`) and the
  planned usage map (`--usage`) grew out of its "references" approach. Thanks
  also for keeping the code open and readable — there was a lot to learn from,
  without copying a single line.

## Branding

| File | Use |
|---|---|
| `assets/logo-lockup-horizontal.svg` | README header (light) |
| `assets/logo-lockup-horizontal-dark.svg` | README header (dark, via `<picture>`) |
| `assets/logo-lockup-vertical.svg` | square/stacked contexts |
| `assets/logo-mark.svg` / `logo-mark-dark.svg` | mark only, 64×64 |
| `assets/favicon.svg` | 16×16 simplification (dot → arrow) |
| `assets/social-preview.png` | GitHub *Settings → Social preview* (1280×640) |
| `assets/rust-logo.svg` / `rust-logo-dark.svg` | Rust logo, README footer row (light/dark) |
| `assets/ferris-orig.svg` | Ferris the crab, README footer row |

The mark also ships inside the binary: `deps-watch --version` and `--help` open
with

```console
$ deps-watch --version
●→ deps-watch 1.122.0
   9 ecosystems · no git · one binary · CLI + MCP server
```

The mark is tinted with the accent colour only when stdout is a real terminal;
piped output stays plain so logs, greps and snapshot tests never see ANSI codes
(`NO_COLOR` also disables it).

Third-party marks in `assets/` are not ours: the Rust logo belongs to the Rust
Foundation (trademark, used to say "written in Rust"), and Ferris is by
Karen Rustad Tölva ([rustacean.net](https://rustacean.net), CC0). Both are shown
small and are not part of the project's own mark.

The mark reads "9 ecosystems → one output": three source dots converge into the
accent `>` (the report). Ink `#2b2b2b`, accent `#e8890c`.
