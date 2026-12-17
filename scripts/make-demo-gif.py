#!/usr/bin/env python3
"""Render assets/demo-mcp.gif — the scripted deps-watch MCP terminal demo.

This is a *scripted transcript* (not a screen recording): every number in it comes
from a real deps-watch 1.128.0 MCP session against fastify/fast-json-stringify.
See demo/MCP-DEMO.md for the data, the story on screen and how to refresh it.

    python scripts/make-demo-gif.py [--out assets/demo-mcp.gif] [--font-dir DIR]

Requires Pillow. Fonts: Consolas (Windows) or DejaVu Sans Mono (Linux); pass
--font-dir if neither is found.
"""
from __future__ import annotations

import argparse
import os
import sys

from PIL import Image, ImageColor, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_OUT = os.path.join(ROOT, "assets", "demo-mcp.gif")

parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
parser.add_argument("--out", default=DEFAULT_OUT, help="output GIF (default: assets/demo-mcp.gif)")
parser.add_argument("--font-dir", default=None, help="directory with consola*.ttf or DejaVuSansMono*.ttf")
args = parser.parse_args()


def _font_pair(font_dir: str | None) -> tuple[str, str]:
    dirs = [font_dir] if font_dir else []
    windir = os.environ.get("WINDIR", r"C:\Windows")
    dirs += [os.path.join(windir, "Fonts"), "/usr/share/fonts/truetype/msttcorefonts",
             "/usr/share/fonts/truetype/dejavu", "/usr/share/fonts/dejavu"]
    for d in dirs:
        if not d:
            continue
        regular, bold = os.path.join(d, "consola.ttf"), os.path.join(d, "consolab.ttf")
        if os.path.exists(regular) and os.path.exists(bold):
            return regular, bold
        regular, bold = os.path.join(d, "DejaVuSansMono.ttf"), os.path.join(d, "DejaVuSansMono-Bold.ttf")
        if os.path.exists(regular) and os.path.exists(bold):
            return regular, bold
    sys.exit("no monospace font found: pass --font-dir with consola*.ttf or DejaVuSansMono*.ttf")


F, FB = _font_pair(args.font_dir)

W, H = 1180, 720
BG = "#0d1117"
PANEL = "#161b22"
BORDER = "#30363d"
TEXT = "#e6edf3"
DIM = "#8b949e"
GREEN = "#3fb950"
RED = "#ff7b72"
AMBER = "#d29922"
BLUE = "#58a6ff"
PURPLE = "#bc8cff"
CYAN = "#79c0ff"
BG, PANEL, BORDER, TEXT, DIM, GREEN, RED, AMBER, BLUE, PURPLE, CYAN = [ImageColor.getrgb(c) for c in (BG, PANEL, BORDER, TEXT, DIM, GREEN, RED, AMBER, BLUE, PURPLE, CYAN)]

font = ImageFont.truetype(F, 19)
fontb = ImageFont.truetype(FB, 19)
font_small = ImageFont.truetype(F, 15)
font_title = ImageFont.truetype(FB, 14)

PAD = 44
TOP = 96
LH = 28

# rows: list of list of (text, color, bold)
frames = []

def render(rows, cursor=None, thinking=None):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    # window title bar
    d.rectangle([0, 0, W, 40], fill=PANEL)
    for i, c in enumerate((ImageColor.getrgb("#ff5f56"), ImageColor.getrgb("#ffbd2e"), ImageColor.getrgb("#27c93f"))):
        d.ellipse([22 + i * 24, 15, 34 + i * 24, 27], fill=c)
    title = "deps-watch MCP  ·  fastify/fast-json-stringify"
    tw = d.textlength(title, font=font_title)
    d.text(((W - tw) / 2, 11), title, font=font_title, fill=DIM)
    # header
    y = 56
    d.ellipse([PAD, y + 7, PAD + 11, y + 18], fill=GREEN)
    d.text((PAD + 20, y), "deps-watch MCP", font=fontb, fill=GREEN)
    d.text((PAD + 20 + d.textlength("deps-watch MCP", font=fontb) + 14, y), "connected  ·  7 tools  ·  v1.128.0", font=font, fill=DIM)
    rt = "fastify/fast-json-stringify  ·  main"
    d.text((W - PAD - d.textlength(rt, font=font) - 12, y), rt, font=font, fill=DIM)
    d.line([PAD, y + 34, W - PAD, y + 34], fill=BORDER, width=1)

    yy = TOP
    for row in rows:
        x = PAD
        for text, color, bold in row:
            f = fontb if bold else font
            d.text((x, yy), text, font=f, fill=color)
            x += d.textlength(text, font=f)
        yy += LH
    if thinking:
        x = PAD + 4
        d.text((x, yy), thinking, font=font, fill=DIM)
        yy += LH
    if cursor is not None:
        # cursor is (row_index, char_index) or ("end", text_for_width) simpler: draw block after last row
        pass
    return img

def snap(dur_ms, rows, thinking=None):
    if rows and isinstance(rows[0], tuple):
        rows = [rows]
    frames.append((render(rows, thinking=thinking), dur_ms))

BLANK = [("", TEXT, False)]

# --- build the transcript ---
rows = []
# 1. initial prompt
prompt = "Scan this repo for vulnerable dependencies. If there is a safe update, tell me what to bump."
def prompt_row(text):
    return [("› ", BLUE, True), (text, TEXT, False)]

# initial with empty prompt + cursor: render cursor by adding "█"
def with_cursor(rowtext):
    return [("› ", BLUE, True), (rowtext, TEXT, False), ("█", BLUE, False)]

snap(1100, [with_cursor("")])
for i in range(1, len(prompt) + 1):
    snap(32, [with_cursor(prompt[:i])])
snap(380, prompt_row(prompt))
# thinking animation
for dots in (".", "..", "..."):
    snap(330, [prompt_row(prompt)], thinking="  ✻ Thinking" + dots)
snap(250, [prompt_row(prompt)], thinking="  ✻ Thinking...")

# 2. tool call
rows = [prompt_row(prompt)]
rows.append([("", TEXT, False)])
rows.append([("● ", BLUE, True), ("deps-watch", BLUE, True), ("  scan_dependencies", TEXT, True)])
snap(420, rows)
rows.append([('  project="."  include_security=true  include_transitive=true  scope="all"', DIM, False)])
snap(380, rows)
rows.append([("  √ ", GREEN, False), ("16 dependencies  ·  10 outdated  ·  ", TEXT, False), ("2 vulnerable", RED, False)])
snap(500, rows)

# 3. assistant answer
rows.append([("", TEXT, False)])
rows.append([("  Two vulnerable direct dependencies:", TEXT, False)])
snap(260, rows)
rows.append([("    fast-uri   4.0.0  →  4.2.4     ", TEXT, False), ("11 advisories ", AMBER, False), ("(7 high, 2 moderate, 2 low)", DIM, False)])
snap(300, rows)
rows.append([("    ajv        8.12.0  →  8.20.0    ", TEXT, False), ("1 advisory ", AMBER, False), ("(moderate)", DIM, False)])
snap(300, rows)
rows.append([("", TEXT, False)])
rows.append([("  Both are minor bumps. Update them? ", TEXT, False), ("[y/N]", DIM, False)])
snap(900, rows)
# 4. user agrees
rows.append([("› ", BLUE, True), ("█", BLUE, False)])
snap(600, rows)
rows[-1] = [("› ", BLUE, True), ("y", TEXT, False), ("█", BLUE, False)]
snap(380, rows)
rows[-1] = [("› ", BLUE, True), ("y", TEXT, False)]
snap(300, rows)
rows.append([("", TEXT, False)])
# 5. apply
rows.append([("● ", BLUE, True), ("update ", BLUE, True), ("package.json", TEXT, True)])
snap(360, rows)
rows.append([("    fast-uri  ", TEXT, False), ('"^4.0.0"', DIM, False), ("  →  ", TEXT, False), ('"^4.2.4"', GREEN, False)])
snap(300, rows)
rows.append([("    ajv       ", TEXT, False), ('"^8.12.0"', DIM, False), (" →  ", TEXT, False), ('"^8.20.0"', GREEN, False)])
snap(360, rows)
rows.append([("", TEXT, False)])
# 6. rescan
rows.append([("● ", BLUE, True), ("deps-watch", BLUE, True), ("  scan_dependencies", TEXT, True)])
snap(300, rows)
rows.append([("  √ ", GREEN, False), ("16 dependencies  ·  8 outdated  ·  ", TEXT, False), ("0 vulnerable", GREEN, False)])
snap(520, rows)
rows.append([("", TEXT, False)])
rows.append([("  Done — both advisories are closed.", GREEN, False)])
snap(2800, rows)

out = args.out
imgs = [f[0] for f in frames]
durs = [f[1] for f in frames]
imgs[0].save(out, save_all=True, append_images=imgs[1:], duration=durs, loop=0, optimize=True, disposal=2)
print("frames:", len(frames), "bytes:", os.path.getsize(out), "seconds:", sum(durs)/1000)

