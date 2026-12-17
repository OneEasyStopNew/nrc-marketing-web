#!/usr/bin/env python3
"""Annotate, redact, crop and frame product screenshots for help-center articles.

Usage:
    python annotate.py spec.json            # one job object, or a list of jobs
    python annotate.py --input raw.png --output shot.png \
        --highlight 120,340,260,44 --arrow-side left --crop-margin 140

A job (all coordinates are x,y,w,h in the coordinate space of the capture;
set "scale" when the image has more pixels than that space, e.g. 2 for a
retina capture measured in CSS pixels):

{
  "input": "raw/issues.png",
  "output": "images/issues-patchable.png",
  "scale": 2,
  "accent": "#FF8A00",
  "annotations": [
    {"type": "highlight", "box": [168, 438, 200, 84], "fill": true},
    {"type": "arrow", "target": [168, 438, 200, 84], "side": "left"},
    {"type": "badge", "box": [600, 120, 90, 28], "n": 1},
    {"type": "pixelate", "box": [185, 300, 140, 16]},
    {"type": "redact", "box": [80, 290, 600, 30]},
    {"type": "spotlight", "box": [520, 160, 200, 330]}
  ],
  "crop": {"margin": 140},            # or [x, y, w, h]
  "frame": {"padding": 40, "background": "#EEF0F3"},
  "max_width": 1600
}

A compose job places several finished images on one neutral canvas
(use it to show the states of one component side by side):

{"compose": ["a.png", "b.png", "c.png", "d.png"], "columns": 2,
 "gap": 48, "padding": 64, "background": "#EEF0F3", "output": "states.png"}

Requires Pillow (pip install pillow).
"""
import argparse
import json
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

SS = 4  # supersampling factor for antialiased shapes (applied to small patches only)
DEFAULT_ACCENT = "#FF8A00"
FONT_CANDIDATES = [
    "/usr/share/fonts/opentype/inter/Inter-Bold.otf",
    "/usr/share/fonts/truetype/inter/Inter-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/Library/Fonts/Arial Bold.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
]


def hex_rgb(value):
    value = value.lstrip("#")
    if len(value) == 3:
        value = "".join(c * 2 for c in value)
    return tuple(int(value[i:i + 2], 16) for i in (0, 2, 4))


def load_font(size):
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except OSError:
                pass
    try:
        return ImageFont.load_default(size)
    except TypeError:
        return ImageFont.load_default()


def patch_draw(img, bbox, painter):
    """Draw antialiased shapes: paint on a supersampled patch, shrink, composite."""
    x0, y0, x1, y1 = [int(math.floor(v)) for v in bbox[:2]] + [int(math.ceil(v)) for v in bbox[2:]]
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(img.width, x1), min(img.height, y1)
    if x1 <= x0 or y1 <= y0:
        return
    w, h = x1 - x0, y1 - y0
    patch = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
    draw = ImageDraw.Draw(patch)
    painter(draw, lambda px, py: ((px - x0) * SS, (py - y0) * SS))
    patch = patch.resize((w, h), Image.LANCZOS)
    img.alpha_composite(patch, (x0, y0))


def scaled_box(box, scale, pad=0):
    x, y, w, h = [v * scale for v in box]
    return [x - pad, y - pad, x + w + pad, y + h + pad]


def draw_highlight(img, ann, scale, accent, unit):
    pad = ann.get("pad", 6) * unit
    stroke = max(2, round(ann.get("stroke", 3) * unit))
    radius = ann.get("radius", 8) * unit
    x0, y0, x1, y1 = scaled_box(ann["box"], scale, pad)
    fill_alpha = 0
    if ann.get("fill"):
        fill_alpha = int(255 * (ann["fill"] if isinstance(ann["fill"], (int, float)) and ann["fill"] is not True else 0.12))
    color = hex_rgb(ann.get("color", accent))

    def painter(draw, tr):
        a, b = tr(x0, y0), tr(x1, y1)
        draw.rounded_rectangle([a[0], a[1], b[0], b[1]], radius=radius * SS,
                               fill=color + (fill_alpha,) if fill_alpha else None,
                               outline=color + (255,), width=stroke * SS)

    m = stroke + 2
    patch_draw(img, [x0 - m, y0 - m, x1 + m, y1 + m], painter)
    return [x0, y0, x1, y1]


def draw_arrow(img, ann, scale, accent, unit):
    stroke = max(2, round(ann.get("stroke", 3) * unit))
    head = ann.get("head", 13) * unit
    color = hex_rgb(ann.get("color", accent)) + (255,)
    if "target" in ann:
        gap = ann.get("gap", 14) * unit
        length = ann.get("length", 64) * unit
        x0, y0, x1, y1 = scaled_box(ann["target"], scale, ann.get("pad", 6) * unit)
        side = ann.get("side", "left")
        # The tail sits outside the target, 25 degrees off axis so it reads as hand-placed.
        tilt = math.radians(ann.get("angle", 25))
        along = ann.get("along", 0.25)  # where on that side the tip lands (0 = start, 1 = end)
        if side == "left":
            tip = (x0 - gap, y0 + (y1 - y0) * along)
            tail = (tip[0] - length * math.cos(tilt), tip[1] + length * math.sin(tilt))
        elif side == "right":
            tip = (x1 + gap, y0 + (y1 - y0) * along)
            tail = (tip[0] + length * math.cos(tilt), tip[1] + length * math.sin(tilt))
        elif side == "top":
            tip = (x0 + (x1 - x0) * along, y0 - gap)
            tail = (tip[0] - length * math.sin(tilt), tip[1] - length * math.cos(tilt))
        else:
            tip = (x0 + (x1 - x0) * along, y1 + gap)
            tail = (tip[0] - length * math.sin(tilt), tip[1] + length * math.cos(tilt))
    else:
        tail = tuple(v * scale for v in ann["from"])
        tip = tuple(v * scale for v in ann["to"])
    ang = math.atan2(tip[1] - tail[1], tip[0] - tail[0])
    spread = math.radians(26)
    left = (tip[0] - head * math.cos(ang - spread), tip[1] - head * math.sin(ang - spread))
    right = (tip[0] - head * math.cos(ang + spread), tip[1] - head * math.sin(ang + spread))
    shaft_end = (tip[0] - head * 0.7 * math.cos(ang), tip[1] - head * 0.7 * math.sin(ang))

    def painter(draw, tr):
        draw.line([tr(*tail), tr(*shaft_end)], fill=color, width=stroke * SS)
        r = stroke * SS / 2
        tx, ty = tr(*tail)
        draw.ellipse([tx - r, ty - r, tx + r, ty + r], fill=color)
        draw.polygon([tr(*tip), tr(*left), tr(*right)], fill=color)

    xs = [tail[0], tip[0], left[0], right[0]]
    ys = [tail[1], tip[1], left[1], right[1]]
    m = stroke + 2
    box = [min(xs) - m, min(ys) - m, max(xs) + m, max(ys) + m]
    patch_draw(img, box, painter)
    return box


def draw_badge(img, ann, scale, accent, unit):
    size = ann.get("size", 26) * unit
    if "at" in ann:
        cx, cy = [v * scale for v in ann["at"]]
    else:
        x0, y0, x1, y1 = scaled_box(ann["box"], scale, ann.get("pad", 6) * unit)
        corner = ann.get("corner", "top-left")
        cx = x0 if "left" in corner else x1
        cy = y0 if "top" in corner else y1
    r = size / 2
    ring = max(2, round(2 * unit))
    color = hex_rgb(ann.get("color", accent)) + (255,)
    text = str(ann.get("n", ann.get("text", "")))
    font = load_font(int(size * 0.58 * SS))

    def painter(draw, tr):
        px, py = tr(cx, cy)
        rr = (r + ring) * SS
        draw.ellipse([px - rr, py - rr, px + rr, py + rr], fill=(255, 255, 255, 255))
        rr = r * SS
        draw.ellipse([px - rr, py - rr, px + rr, py + rr], fill=color)
        draw.text((px, py), text, font=font, fill=(255, 255, 255, 255), anchor="mm")

    m = r + ring + 2
    box = [cx - m, cy - m, cx + m, cy + m]
    # soft shadow so the badge separates from busy UI
    shadow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).ellipse([cx - r - ring, cy - r - ring + 2 * unit, cx + r + ring, cy + r + ring + 2 * unit],
                                   fill=(0, 0, 0, 70))
    sb = [max(0, int(box[0] - 12 * unit)), max(0, int(box[1] - 12 * unit)),
          min(img.width, int(box[2] + 12 * unit)), min(img.height, int(box[3] + 14 * unit))]
    region = shadow.crop(sb).filter(ImageFilter.GaussianBlur(4 * unit))
    img.alpha_composite(region, (sb[0], sb[1]))
    patch_draw(img, box, painter)
    return box


def clamp_box(img, box):
    x0, y0, x1, y1 = box
    return [max(0, int(x0)), max(0, int(y0)), min(img.width, int(math.ceil(x1))), min(img.height, int(math.ceil(y1)))]


def draw_pixelate(img, ann, scale, unit):
    x0, y0, x1, y1 = clamp_box(img, scaled_box(ann["box"], scale, ann.get("pad", 2) * unit))
    if x1 <= x0 or y1 <= y0:
        return None
    block = max(6, round(ann.get("block", 9) * unit))
    region = img.crop((x0, y0, x1, y1))
    small = region.resize((max(1, region.width // block), max(1, region.height // block)), Image.BOX)
    img.paste(small.resize(region.size, Image.NEAREST), (x0, y0))
    return None  # redactions never drive the auto-crop


def draw_redact(img, ann, scale, unit):
    x0, y0, x1, y1 = clamp_box(img, scaled_box(ann["box"], scale, 0))
    color = hex_rgb(ann.get("color", "#D5D9DF")) + (255,)
    radius = ann.get("radius", 4) * unit

    def painter(draw, tr):
        a, b = tr(x0, y0), tr(x1, y1)
        draw.rounded_rectangle([a[0], a[1], b[0], b[1]], radius=radius * SS, fill=color)

    # Wipe the pixels first so nothing of the secret survives under antialiased corners.
    inner = Image.new("RGBA", (max(1, x1 - x0 - 2), max(1, y1 - y0 - 2)), color)
    img.paste(inner, (x0 + 1, y0 + 1))
    patch_draw(img, [x0, y0, x1, y1], painter)
    return None


def draw_spotlight(img, boxes, scale, unit, strength=0.45):
    """Dim everything except the given boxes."""
    mask = Image.new("L", img.size, int(255 * strength))
    md = ImageDraw.Draw(mask)
    out = []
    for ann in boxes:
        x0, y0, x1, y1 = scaled_box(ann["box"], scale, ann.get("pad", 8) * unit)
        md.rounded_rectangle([x0, y0, x1, y1], radius=ann.get("radius", 8) * unit, fill=0)
        out.append([x0, y0, x1, y1])
    dim = Image.new("RGBA", img.size, (17, 24, 39, 255))
    dim.putalpha(mask)
    img.alpha_composite(dim)
    return out


def add_frame(img, frame, unit):
    pad = int(frame.get("padding", 40) * unit)
    radius = int(frame.get("radius", 8) * unit)
    bg = hex_rgb(frame.get("background", "#EEF0F3")) + (255,)
    canvas = Image.new("RGBA", (img.width + pad * 2, img.height + pad * 2), bg)
    mask = Image.new("L", (img.width * 2, img.height * 2), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, mask.width - 1, mask.height - 1], radius=radius * 2, fill=255)
    mask = mask.resize(img.size, Image.LANCZOS)
    if frame.get("shadow", True):
        sh = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        off = int(6 * unit)
        sd.rounded_rectangle([pad, pad + off, pad + img.width, pad + img.height + off], radius=radius, fill=(16, 24, 40, 46))
        small = sh.resize((max(1, sh.width // 4), max(1, sh.height // 4)), Image.BILINEAR)
        small = small.filter(ImageFilter.GaussianBlur(max(1, 14 * unit / 4)))
        canvas.alpha_composite(small.resize(canvas.size, Image.BILINEAR))
    canvas.paste(img, (pad, pad), mask)
    if frame.get("border", "#D9DCE1"):
        bc = hex_rgb(frame.get("border", "#D9DCE1")) + (255,)
        patch_draw(canvas, [pad - 1, pad - 1, pad + img.width + 1, pad + img.height + 1],
                   lambda d, tr: d.rounded_rectangle(
                       [*tr(pad - 0.5, pad - 0.5), *tr(pad + img.width + 0.5, pad + img.height + 0.5)],
                       radius=radius * SS, outline=bc, width=max(1, round(unit)) * SS))
    return canvas


def run_compose(job):
    images = [Image.open(p).convert("RGBA") for p in job["compose"]]
    cols = job.get("columns", min(len(images), 2))
    gap, pad = job.get("gap", 48), job.get("padding", 64)
    rows = math.ceil(len(images) / cols)
    col_w = [max(im.width for im in images[c::cols]) for c in range(cols)]
    row_h = [max(im.height for im in images[r * cols:(r + 1) * cols]) for r in range(rows)]
    canvas = Image.new("RGBA", (sum(col_w) + gap * (cols - 1) + pad * 2, sum(row_h) + gap * (rows - 1) + pad * 2),
                       hex_rgb(job.get("background", "#EEF0F3")) + (255,))
    for i, im in enumerate(images):
        r, c = divmod(i, cols)
        x = pad + sum(col_w[:c]) + gap * c + (col_w[c] - im.width) // 2
        y = pad + sum(row_h[:r]) + gap * r
        canvas.alpha_composite(im, (x, y))
    return finish(canvas, job)


def finish(img, job):
    max_w = job.get("max_width", 1600)
    if max_w and img.width > max_w:
        img = img.resize((max_w, round(img.height * max_w / img.width)), Image.LANCZOS)
    out = job["output"]
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    if out.lower().endswith((".jpg", ".jpeg")):
        img.convert("RGB").save(out, quality=90)
    else:
        img.convert("RGB").save(out)
    return out, img.size


def run_job(job):
    if "compose" in job:
        return run_compose(job)
    img = Image.open(job["input"]).convert("RGBA")
    scale = float(job.get("scale", 1))
    # "unit" keeps stroke widths visually constant: 1 unit = 1 px on a 1x capture.
    unit = float(job.get("unit", scale))
    accent = job.get("accent", DEFAULT_ACCENT)
    anns = job.get("annotations", [])
    focus = []

    # Order matters: remove sensitive pixels, dim, then draw marks on top.
    for ann in anns:
        if ann["type"] == "pixelate":
            draw_pixelate(img, ann, scale, unit)
        elif ann["type"] == "redact":
            draw_redact(img, ann, scale, unit)
    spots = [a for a in anns if a["type"] == "spotlight"]
    if spots:
        focus += draw_spotlight(img, spots, scale, unit, job.get("dim", 0.45))
    for ann in anns:
        if ann["type"] == "highlight":
            focus.append(draw_highlight(img, ann, scale, accent, unit))
        elif ann["type"] == "arrow":
            focus.append(draw_arrow(img, ann, scale, accent, unit))
    for ann in anns:
        if ann["type"] == "badge":
            focus.append(draw_badge(img, ann, scale, accent, unit))
    known = {"pixelate", "redact", "spotlight", "highlight", "arrow", "badge"}
    for ann in anns:
        if ann["type"] not in known:
            raise SystemExit(f"Unknown annotation type: {ann['type']}")

    crop = job.get("crop")
    if isinstance(crop, dict):
        if not focus:
            raise SystemExit("crop.margin needs at least one highlight, arrow, badge or spotlight to crop around")
        m = crop.get("margin", 140) * unit
        box = [min(b[0] for b in focus) - m, min(b[1] for b in focus) - m,
               max(b[2] for b in focus) + m, max(b[3] for b in focus) + m]
        min_w = crop.get("min_width", 640) * unit
        if box[2] - box[0] < min_w:  # avoid postage-stamp crops with no context
            grow = (min_w - (box[2] - box[0])) / 2
            box[0] -= grow
            box[2] += grow
        img = img.crop(tuple(clamp_box(img, box)))
    elif crop:
        img = img.crop(tuple(clamp_box(img, scaled_box(crop, scale))))

    if job.get("frame") not in (None, False):
        img = add_frame(img, job["frame"] if isinstance(job["frame"], dict) else {}, unit)
    return finish(img, job)


def parse_box(text):
    parts = [float(v) for v in text.split(",")]
    if len(parts) != 4:
        raise argparse.ArgumentTypeError("expected x,y,w,h")
    return parts


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("spec", nargs="?", help="JSON file with one job or a list of jobs")
    ap.add_argument("--input")
    ap.add_argument("--output")
    ap.add_argument("--scale", type=float, default=1)
    ap.add_argument("--accent", default=DEFAULT_ACCENT)
    ap.add_argument("--highlight", type=parse_box, action="append", default=[], metavar="x,y,w,h")
    ap.add_argument("--fill", action="store_true", help="tint the inside of highlights")
    ap.add_argument("--arrow-side", choices=["left", "right", "top", "bottom"],
                    help="add an arrow pointing at the first highlight from this side")
    ap.add_argument("--pixelate", type=parse_box, action="append", default=[], metavar="x,y,w,h")
    ap.add_argument("--redact", type=parse_box, action="append", default=[], metavar="x,y,w,h")
    ap.add_argument("--crop", type=parse_box, metavar="x,y,w,h")
    ap.add_argument("--crop-margin", type=float, help="crop around the annotations with this margin")
    ap.add_argument("--frame", action="store_true", help="place the result on a neutral canvas")
    ap.add_argument("--max-width", type=int, default=1600)
    args = ap.parse_args()

    if args.spec:
        with open(args.spec, encoding="utf-8") as fh:
            jobs = json.load(fh)
        jobs = jobs if isinstance(jobs, list) else [jobs]
        base = os.path.dirname(os.path.abspath(args.spec))
        for job in jobs:  # paths in a spec are relative to the spec file
            for key in ("input", "output"):
                if key in job and not os.path.isabs(job[key]):
                    job[key] = os.path.join(base, job[key])
            if "compose" in job:
                job["compose"] = [p if os.path.isabs(p) else os.path.join(base, p) for p in job["compose"]]
    else:
        if not (args.input and args.output):
            ap.error("give a spec file, or --input and --output")
        anns = [{"type": "highlight", "box": b, "fill": args.fill} for b in args.highlight]
        if args.arrow_side and args.highlight:
            anns.append({"type": "arrow", "target": args.highlight[0], "side": args.arrow_side})
        anns += [{"type": "pixelate", "box": b} for b in args.pixelate]
        anns += [{"type": "redact", "box": b} for b in args.redact]
        job = {"input": args.input, "output": args.output, "scale": args.scale, "accent": args.accent,
               "annotations": anns, "max_width": args.max_width}
        if args.crop:
            job["crop"] = args.crop
        elif args.crop_margin is not None:
            job["crop"] = {"margin": args.crop_margin}
        if args.frame:
            job["frame"] = {}
        jobs = [job]

    for job in jobs:
        out, size = run_job(job)
        print(f"wrote {out} ({size[0]}x{size[1]})")


if __name__ == "__main__":
    sys.exit(main())
