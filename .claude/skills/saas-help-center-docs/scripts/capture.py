#!/usr/bin/env python3
"""Capture annotated screenshots from a web app with a headless browser (Playwright).

Use this when the app is reachable from where this script runs: a local dev server,
a built front-end, an HTML prototype, or a staging URL. For an app that only opens in
the user's own signed-in browser, capture with the browser tools instead and use
assets/dom-annotate.js there (see references/screenshots.md).

    python capture.py shots.json

shots.json:
{
  "base_url": "http://localhost:3000",       # or a file:// URL
  "viewport": [1440, 900],
  "scale": 2,                                 # device pixel ratio; 2 gives crisp images
  "accent": "#FF8A00",
  "storage_state": "auth.json",               # optional, a Playwright storage state the user saved
  "out_dir": "../images",
  "shots": [
    {
      "name": "shipments-export-button",      # -> <out_dir>/shipments-export-button.png
      "url": "/shipments",
      "steps": [{"click": "#export"}, {"wait": 300}],     # click, fill, hover, press, wait, wait_for
      "marks": [                                          # drawn by dom-annotate.js
        {"highlight": "text=Export as CSV", "fill": true},
        {"arrow": "text=Export as CSV", "side": "left"},
        {"badge": "#export", "n": 1},
        {"blur": ".email"},
        {"spotlight": "#menu"}
      ],
      "region": "marks",                      # "marks" (default when marks exist), "viewport", "full", or a CSS selector
      "margin": 140,                          # UI context kept around the marks, in CSS px
      "min_width": 720,                       # tight crops are widened to at least this
      "frame": false                          # true places the shot on a neutral canvas
    }
  ]
}

Step selectors use Playwright syntax; mark targets use dom-annotate.js syntax
(CSS selector or "text=Exact label").

Requires: pip install playwright pillow, and a Chromium/Chrome install
(python -m playwright install chromium, or an existing Chrome).
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DOM_JS = os.path.join(HERE, "..", "assets", "dom-annotate.js")


def launch(p):
    for kwargs in ({}, {"channel": "chrome"}, {"executable_path": "/usr/bin/google-chrome"}):
        try:
            return p.chromium.launch(args=["--no-sandbox"], **kwargs)
        except Exception as exc:  # try the next way to find a browser
            last = exc
    raise SystemExit(f"Could not start a browser: {last}")


def run_step(page, step):
    (kind, value), = step.items()
    if kind == "click":
        page.click(value)
    elif kind == "hover":
        page.hover(value)
    elif kind == "fill":
        page.fill(value[0], value[1])
    elif kind == "press":
        page.keyboard.press(value)
    elif kind == "wait":
        page.wait_for_timeout(value)
    elif kind == "wait_for":
        page.wait_for_selector(value)
    elif kind == "goto":
        page.goto(value)
    else:
        raise SystemExit(f"Unknown step: {kind}")


def apply_mark(page, mark):
    opts = {k: v for k, v in mark.items() if k not in ("highlight", "arrow", "badge", "blur", "spotlight", "n")}
    for kind in ("highlight", "arrow", "spotlight", "blur"):
        if kind in mark:
            return page.evaluate("([k, t, o]) => window.__docshot[k](t, o)", [kind, mark[kind], opts])
    if "badge" in mark:
        return page.evaluate("([t, n, o]) => window.__docshot.badge(t, n, o)", [mark["badge"], mark.get("n", 1), opts])
    raise SystemExit(f"Unknown mark: {mark}")


def main():
    if len(sys.argv) != 2 or sys.argv[1] in ("-h", "--help"):
        sys.exit(__doc__)
    from playwright.sync_api import sync_playwright

    spec_path = os.path.abspath(sys.argv[1])
    spec = json.load(open(spec_path, encoding="utf-8"))
    base_dir = os.path.dirname(spec_path)
    out_dir = os.path.normpath(os.path.join(base_dir, spec.get("out_dir", "images")))
    os.makedirs(out_dir, exist_ok=True)
    dom_js = open(DOM_JS, encoding="utf-8").read()
    width, height = spec.get("viewport", [1440, 900])
    scale = spec.get("scale", 2)
    base_url = spec.get("base_url", "")

    with sync_playwright() as p:
        browser = launch(p)
        ctx_args = {"viewport": {"width": width, "height": height}, "device_scale_factor": scale}
        if spec.get("storage_state"):
            ctx_args["storage_state"] = os.path.join(base_dir, spec["storage_state"])
        page = browser.new_context(**ctx_args).new_page()
        for shot in spec["shots"]:
            url = shot.get("url", "")
            if url.startswith(("http:", "https:", "file:")):
                target = url
            elif base_url:
                target = base_url.rstrip("/") + "/" + url.lstrip("/") if url else base_url
            else:
                target = "file://" + os.path.normpath(os.path.join(base_dir, url))
            page.goto(target)
            page.wait_for_load_state("networkidle")
            for step in shot.get("steps", []):
                run_step(page, step)
            page.evaluate(dom_js)
            page.evaluate("(c) => { window.__docshot.accent = c; }", shot.get("accent", spec.get("accent", "#FF8A00")))
            marks = shot.get("marks", [])
            for mark in marks:
                apply_mark(page, mark)
            out = os.path.join(out_dir, shot["name"] + ".png")
            region = shot.get("region", "marks" if any(k in m for m in marks for k in ("highlight", "arrow", "badge", "spotlight")) else "viewport")
            if region == "full":
                page.screenshot(path=out, full_page=True)
            elif region == "viewport":
                page.screenshot(path=out)
            elif region == "marks":
                info = page.evaluate("([m, w]) => window.__docshot.frame(m, w)", [shot.get("margin", 140), shot.get("min_width", 720)])
                if info["clipped"]:
                    print(f"warning: {shot['name']}: a mark is outside the viewport; use a taller viewport or fewer marks")
                x0, y0, x1, y1 = info["region"]
                page.screenshot(path=out, clip={"x": x0, "y": y0, "width": x1 - x0, "height": y1 - y0})
            else:
                page.locator(region).first.screenshot(path=out)
            if shot.get("frame"):
                sys.path.insert(0, HERE)
                import annotate
                from PIL import Image
                img = annotate.add_frame(Image.open(out).convert("RGBA"), shot["frame"] if isinstance(shot["frame"], dict) else {}, scale)
                img.convert("RGB").save(out)
            print(f"wrote {out}")
        browser.close()


if __name__ == "__main__":
    main()
