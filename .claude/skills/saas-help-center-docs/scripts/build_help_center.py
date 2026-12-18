#!/usr/bin/env python3
"""Build a searchable help center (one index.html) from a docs folder, and lint the content.

    python build_help_center.py <docs-folder> --out <out-folder>            # index.html + images/
    python build_help_center.py <docs-folder> --out <out-folder> --inline   # single self-contained file
    python build_help_center.py <docs-folder> --check                       # lint only

Docs folder layout:

    help-center.json          site config: product, title, tagline, accent, featured, links, collections
    articles/**/<slug>.md     one article per file; the file name is the slug (a-z, 0-9, hyphens)
    images/...                screenshots referenced from the articles

Article front matter (between --- lines): title, description, type, updated, related.
Callouts use GitHub alert syntax: "> [!NOTE]", "> [!TIP]", "> [!WARNING]", "> [!INFO]".

Requires: pip install markdown
"""
import argparse
import base64
import html
import json
import mimetypes
import os
import re
import shutil
import sys

try:
    import markdown
except ImportError:
    sys.exit("This script needs the 'markdown' package: pip install markdown")

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
TYPES = {"tutorial", "overview", "pillar", "concept", "reference", "troubleshooting", "faq", "best-practice", "policy"}
CALLOUTS = {"NOTE": "note", "INFO": "note", "TIP": "tip", "WARNING": "warning", "IMPORTANT": "warning"}


def parse_article(path):
    raw = open(path, encoding="utf-8").read()
    meta, body = {}, raw
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n?(.*)$", raw, re.S)
    if m:
        body = m.group(2)
        for line in m.group(1).splitlines():
            if ":" in line and not line.strip().startswith("#"):
                key, value = line.split(":", 1)
                value = value.strip()
                if value.startswith("[") and value.endswith("]"):
                    value = [v.strip().strip("'\"") for v in value[1:-1].split(",") if v.strip()]
                else:
                    value = value.strip("'\"")
                meta[key.strip().lower()] = value
    if isinstance(meta.get("related"), str):
        meta["related"] = [v.strip() for v in meta["related"].split(",") if v.strip()]
    return meta, body


def slugify(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "section"


class Site:
    def __init__(self, root):
        self.root = os.path.abspath(root)
        self.errors, self.warnings = [], []
        cfg_path = os.path.join(self.root, "help-center.json")
        if not os.path.exists(cfg_path):
            sys.exit(f"Missing {cfg_path}")
        self.cfg = json.load(open(cfg_path, encoding="utf-8"))
        self.articles = {}
        for dirpath, _, files in os.walk(os.path.join(self.root, "articles")):
            for name in sorted(files):
                if not name.endswith(".md"):
                    continue
                slug = name[:-3]
                path = os.path.join(dirpath, name)
                if not SLUG_RE.match(slug):
                    self.errors.append(f"{name}: file name must be lowercase letters, digits and hyphens")
                    continue
                if slug in self.articles:
                    self.errors.append(f"{slug}: duplicate slug ({path})")
                    continue
                meta, body = parse_article(path)
                self.articles[slug] = {"slug": slug, "path": path, "meta": meta, "body": body}
        self.images = {}  # absolute source path -> published name

    # ---------- lint ----------
    def lint(self):
        placed = {}
        ids = set()
        for col in self.cfg.get("collections", []):
            cid = col.get("id", "")
            if not SLUG_RE.match(cid):
                self.errors.append(f"collection id '{cid}' must be lowercase letters, digits and hyphens")
            if cid in ids:
                self.errors.append(f"collection id '{cid}' is used twice")
            ids.add(cid)
            if not col.get("description"):
                self.warnings.append(f"collection '{cid}': add a one-line description")
            for sec in col.get("sections", []):
                for slug in sec.get("articles", []):
                    if slug not in self.articles:
                        self.errors.append(f"collection '{cid}' / section '{sec.get('title')}': no article file for '{slug}'")
                    elif slug in placed:
                        self.warnings.append(f"{slug}: listed in both '{placed[slug]}' and '{cid}'; keep each article in one place")
                    else:
                        placed[slug] = cid
        for slug in self.cfg.get("featured", []):
            if slug not in self.articles:
                self.errors.append(f"featured: no article file for '{slug}'")
        for slug, art in self.articles.items():
            meta, body = art["meta"], art["body"]
            if slug not in placed:
                self.warnings.append(f"{slug}: not listed in any collection (orphan article)")
            if not meta.get("title"):
                self.errors.append(f"{slug}: front matter needs a title")
            desc = meta.get("description", "")
            if not desc:
                self.warnings.append(f"{slug}: add a one-sentence description (shown under the title and in search)")
            elif len(desc) > 180:
                self.warnings.append(f"{slug}: description is {len(desc)} characters; keep it under 180")
            if meta.get("type") and meta["type"] not in TYPES:
                self.warnings.append(f"{slug}: unknown type '{meta['type']}' (use one of {', '.join(sorted(TYPES))})")
            related = meta.get("related", [])
            for rel in related:
                if rel not in self.articles:
                    self.errors.append(f"{slug}: related article '{rel}' does not exist")
            if len(related) < 2 and len(self.articles) > 3:
                self.warnings.append(f"{slug}: list 3-5 related articles")
            if re.search(r"^#\s", body, re.M):
                self.warnings.append(f"{slug}: body uses '# ' headings; the title comes from front matter, start sections at '## '")
            last = 1
            for m in re.finditer(r"^(#{2,6})\s", re.sub(r"```.*?```", "", body, flags=re.S), re.M):
                level = len(m.group(1))
                if level > last + 1 and last >= 2:
                    self.warnings.append(f"{slug}: heading jumps from h{last} to h{level}")
                last = level
            lines = [ln for ln in body.splitlines()]
            prev = ""
            n_images = 0
            for ln in lines:
                s = ln.strip()
                if not s:
                    continue
                img = re.match(r"^!\[(.*?)\]\((.*?)\)", s)
                if img:
                    n_images += 1
                    if not img.group(1).strip():
                        self.warnings.append(f"{slug}: image {img.group(2)} has no alt text")
                    if prev.startswith("#") or prev.startswith("!["):
                        self.warnings.append(f"{slug}: image {img.group(2)} has no lead-in sentence before it")
                    src = img.group(2).split()[0]
                    if not re.match(r"^(https?:|data:)", src):
                        full = os.path.normpath(os.path.join(os.path.dirname(art["path"]), src))
                        if not os.path.exists(full):
                            self.errors.append(f"{slug}: image file not found: {src}")
                prev = s
            if meta.get("type") == "tutorial" and n_images == 0:
                self.warnings.append(f"{slug}: tutorial has no screenshots")
            for mark in re.findall(r"\[(VERIFY|TODO|SCREENSHOT)[^\]]*\]", body):
                self.warnings.append(f"{slug}: unresolved [{mark}] marker")
            for para in re.split(r"\n\s*\n", re.sub(r"```.*?```", "", body, flags=re.S)):
                p = para.strip()
                if p and not p.startswith(("#", "!", "|", ">", "-", "*", "1.")) and len(p.split()) > 90:
                    self.warnings.append(f"{slug}: paragraph of {len(p.split())} words starting '{p[:40]}...'; split it")
        return not self.errors

    # ---------- render ----------
    def image_src(self, art, src, inline):
        if re.match(r"^(https?:|data:)", src):
            return src
        full = os.path.normpath(os.path.join(os.path.dirname(art["path"]), src))
        if not os.path.exists(full):
            return src
        if inline:
            mime = mimetypes.guess_type(full)[0] or "image/png"
            return f"data:{mime};base64," + base64.b64encode(open(full, "rb").read()).decode()
        if full not in self.images:
            name = os.path.basename(full)
            taken = set(self.images.values())
            stem, ext = os.path.splitext(name)
            i = 2
            while name in taken:
                name = f"{stem}-{i}{ext}"
                i += 1
            self.images[full] = name
        return "images/" + self.images[full]

    def render_article(self, art, inline):
        md = markdown.Markdown(extensions=["tables", "fenced_code", "sane_lists"])
        out = md.convert(art["body"])

        def callout(m):
            inner = m.group(1)
            hit = re.match(r"\s*<p>\[!(\w+)\]\s*(?:<br\s*/?>)?\s*", inner)
            if not hit or hit.group(1).upper() not in CALLOUTS:
                return m.group(0)
            kind = CALLOUTS[hit.group(1).upper()]
            rest = inner[hit.end():]
            rest = "<p>" + rest if not rest.lstrip().startswith("</p>") else rest.lstrip()[4:]
            return f'<div class="callout {kind}">{rest}</div>'

        out = re.sub(r"<blockquote>(.*?)</blockquote>", callout, out, flags=re.S)

        toc, used = [], set()

        def heading(m):
            level, inner = int(m.group(1)), m.group(2)
            text = html.unescape(re.sub(r"<.*?>", "", inner))
            hid = "h-" + slugify(text)
            base, i = hid, 2
            while hid in used:
                hid = f"{base}-{i}"
                i += 1
            used.add(hid)
            if level in (2, 3):
                toc.append({"id": hid, "text": text, "level": level})
            return f'<h{level} id="{hid}">{inner}</h{level}>'

        out = re.sub(r"<h([2-6])>(.*?)</h\1>", heading, out, flags=re.S)

        def img(m):
            tag = m.group(0)
            src = re.search(r'src="(.*?)"', tag).group(1)
            return tag.replace(f'src="{src}"', f'src="{self.image_src(art, html.unescape(src), inline)}" loading="lazy"')

        out = re.sub(r"<img\b[^>]*>", img, out)
        out = re.sub(r"<p>\s*(<img\b[^>]*>)\s*</p>", r'<figure class="shot">\1</figure>', out)

        def link(m):
            href = html.unescape(m.group(1))
            target = re.sub(r"\.md$", "", href.split("/")[-1].split("#")[0])
            if not re.match(r"^[a-z]+:", href) and target in self.articles:
                return f'<a href="#a-{target}"'
            if re.match(r"^https?:", href):
                return f'<a href="{m.group(1)}" target="_blank" rel="noopener"'
            return m.group(0)

        out = re.sub(r'<a href="(.*?)"', link, out)
        out = re.sub(r"<table>", '<div class="table-wrap"><table>', out).replace("</table>", "</table></div>")
        text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<.*?>", " ", re.sub(r'src="data:[^"]*"', "", out)))).strip()
        return out, toc, text

    def data(self, inline):
        arts = {}
        for slug, art in self.articles.items():
            body, toc, text = self.render_article(art, inline)
            meta = art["meta"]
            arts[slug] = {"title": meta.get("title", slug), "description": meta.get("description", ""),
                          "updated": meta.get("updated", ""), "type": meta.get("type", ""),
                          "related": [r for r in meta.get("related", []) if r in self.articles],
                          "html": body, "toc": toc, "text": text[:6000]}
        cols = []
        for col in self.cfg.get("collections", []):
            secs = [{"title": s.get("title", ""), "articles": [a for a in s.get("articles", []) if a in arts]}
                    for s in col.get("sections", [])]
            cols.append({"id": col["id"], "title": col.get("title", col["id"]), "description": col.get("description", ""),
                         "icon": col.get("icon", "book"), "sections": secs})
        product = self.cfg.get("product", "Product")
        return {"product": product, "title": self.cfg.get("title", f"{product} Help Center"),
                "tagline": self.cfg.get("tagline", f"Advice and answers from the {product} team"),
                "featured": [s for s in self.cfg.get("featured", []) if s in arts],
                "links": self.cfg.get("links", []), "collections": cols, "articles": arts}

    def build(self, out_dir, inline):
        data = self.data(inline)
        os.makedirs(out_dir, exist_ok=True)
        accent = self.cfg.get("accent", "#3451B2")
        r, g, b = (int(accent.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4))
        on_accent = "#FFFFFF" if (0.2126 * r + 0.7152 * g + 0.0722 * b) < 150 else "#111827"
        n = len(data["articles"])
        search = (f"{data['title']}: a searchable help center with {n} articles in {len(data['collections'])} collections. "
                  "Browse collections, open step-by-step articles with annotated screenshots, and search by keyword. "
                  "Also known as product documentation, knowledge base, support docs or user guide.")
        page = (TEMPLATE.replace("__TITLE__", html.escape(data["title"]))
                .replace("__SEARCH__", html.escape(search[:590]))
                .replace("__ACCENT__", accent).replace("__ON_ACCENT__", on_accent)
                .replace("__DATA__", json.dumps(data, ensure_ascii=False).replace("</", "<\\/")))
        with open(os.path.join(out_dir, "index.html"), "w", encoding="utf-8") as fh:
            fh.write(page)
        if self.images:
            os.makedirs(os.path.join(out_dir, "images"), exist_ok=True)
            for src, name in self.images.items():
                shutil.copyfile(src, os.path.join(out_dir, "images", name))
        return os.path.join(out_dir, "index.html")


TEMPLATE = r"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>__TITLE__</title>
<meta name="claude:search" content="__SEARCH__">
<style>
:root{--accent:__ACCENT__;--on-accent:__ON_ACCENT__;--bg:#fff;--surface:#fff;--soft:#F6F7F9;--text:#16181D;--muted:#5F6672;--line:#E4E7EC;--link:__ACCENT__;--note:#EEF1FD;--tip:#E8F6EC;--warn:#FFF4E0;--radius:10px;--shadow:0 1px 2px rgba(16,24,40,.04),0 4px 14px rgba(16,24,40,.05)}
@media (prefers-color-scheme:dark){:root{--bg:#111318;--surface:#181B21;--soft:#1D2128;--text:#ECEEF2;--muted:#A0A7B4;--line:#2A2F38;--link:#9DB2FF;--note:#1F2740;--tip:#16301F;--warn:#3A2C10;--shadow:none}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.65 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--link)}
button{font:inherit;color:inherit}
:focus-visible{outline:2px solid var(--link);outline-offset:2px;border-radius:4px}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
.wrap{max-width:1000px;margin:0 auto;padding:0 24px}
.top{background:var(--accent);color:var(--on-accent);padding:22px 0 30px}
.brand{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:22px}
.brand a{color:inherit;text-decoration:none;font-weight:700;font-size:20px;letter-spacing:-.01em}
.brand nav{display:flex;gap:18px;flex-wrap:wrap}
.brand nav a{font-weight:500;font-size:14px;opacity:.9}
.tagline{font-size:28px;font-weight:700;letter-spacing:-.02em;margin:6px 0 18px;line-height:1.25}
.search{position:relative}
.search svg{position:absolute;left:16px;top:50%;transform:translateY(-50%);opacity:.85}
.search input{width:100%;padding:15px 16px 15px 48px;border:0;border-radius:var(--radius);font:inherit;font-size:17px;color:var(--on-accent);background:color-mix(in srgb,var(--on-accent) 16%,transparent)}
.search input::placeholder{color:var(--on-accent);opacity:.8}
.search input:focus{outline:2px solid var(--on-accent);background:color-mix(in srgb,var(--on-accent) 24%,transparent)}
main{padding:32px 0 72px;min-height:60vh}
.crumbs{display:flex;flex-wrap:wrap;gap:8px;font-size:14px;color:var(--muted);margin-bottom:28px}
.crumbs a{color:var(--muted);text-decoration:none}.crumbs a:hover{color:var(--text);text-decoration:underline}
.crumbs span.sep{opacity:.6}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow)}
.faq{padding:22px 26px 14px;margin-bottom:28px}
.faq h2,.sec h2{margin:0 0 10px;font-size:19px;letter-spacing:-.01em}
.faq ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:1fr 1fr;column-gap:36px}
.row{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:11px 0;color:var(--text);text-decoration:none}
.row:hover{color:var(--link)}
.row svg{flex:none;color:var(--link)}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.col{display:block;padding:24px 26px;text-decoration:none;color:var(--text);transition:border-color .15s,transform .15s}
.col:hover{border-color:var(--link);transform:translateY(-1px)}
.col .ico,.head .ico{color:var(--link);margin-bottom:12px;display:block}
.col h3{margin:0 0 2px;font-size:17px}
.col p{margin:0;color:var(--text)}
.meta{color:var(--muted);font-size:14px;margin-top:12px}
.head h1,.art h1{font-size:32px;line-height:1.2;letter-spacing:-.02em;margin:0 0 8px}
.head p,.lede{margin:0;font-size:17px;color:var(--text)}
.sec{padding:22px 26px 10px;margin-top:22px}
.sec h2{padding-bottom:14px;border-bottom:1px solid var(--line)}
.sec ul{list-style:none;margin:0;padding:0}
.art{max-width:760px}
.toc{margin:22px 0 30px;border:1px solid var(--line);border-radius:var(--radius);padding:0 16px}
.toc summary{cursor:pointer;padding:11px 0;font-weight:500;list-style:none;display:flex;justify-content:space-between}
.toc summary::after{content:"";width:8px;height:8px;border-right:2px solid var(--muted);border-bottom:2px solid var(--muted);transform:rotate(45deg);margin:6px 4px 0 0}
.toc[open] summary::after{transform:rotate(-135deg);margin-top:10px}
.toc ol{list-style:none;margin:0;padding:0 0 12px}
.toc button{background:none;border:0;padding:5px 0;cursor:pointer;text-align:left;color:var(--link)}
.toc .l3 button{padding-left:18px;color:var(--muted)}
.body h2{font-size:24px;line-height:1.3;letter-spacing:-.015em;margin:44px 0 12px}
.body h3{font-size:19px;line-height:1.35;margin:32px 0 8px}
.body h4{font-size:16px;margin:24px 0 6px}
.body p{margin:0 0 16px}
.body ul,.body ol{margin:0 0 16px;padding-left:24px}
.body li{margin:4px 0}
.body code{font:14px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--soft);border:1px solid var(--line);border-radius:5px;padding:1px 5px}
.body pre{background:var(--soft);border:1px solid var(--line);border-radius:var(--radius);padding:14px 16px;overflow-x:auto}
.body pre code{border:0;padding:0;background:none}
.shot{margin:8px 0 24px}
.shot img{display:block;max-width:100%;height:auto;border:1px solid var(--line);border-radius:8px;cursor:zoom-in;background:#fff}
.callout{border-radius:var(--radius);padding:14px 18px;margin:0 0 18px;background:var(--note)}
.callout.tip{background:var(--tip)}.callout.warning{background:var(--warn)}
.callout p:last-child{margin-bottom:0}
.table-wrap{overflow-x:auto;margin:0 0 20px;border:1px solid var(--line);border-radius:var(--radius)}
table{border-collapse:collapse;width:100%;font-size:15px}
th,td{text-align:left;padding:10px 14px;border-bottom:1px solid var(--line);vertical-align:top}
th{background:var(--soft);font-weight:600}
tr:last-child td{border-bottom:0}
.related{margin-top:48px;padding:20px 26px 10px}
.related h2{font-size:17px;margin:0 0 6px}
.empty{color:var(--muted);padding:24px 0}
.hit{display:block;padding:16px 0;border-bottom:1px solid var(--line);text-decoration:none;color:var(--text)}
.hit b{display:block;color:var(--link);font-size:17px}
.hit small{color:var(--muted)}
footer{border-top:1px solid var(--line);padding:26px 0;color:var(--muted);font-size:14px}
footer .wrap{display:flex;gap:20px;flex-wrap:wrap}
footer a{color:var(--muted)}
.lightbox{position:fixed;inset:0;background:rgba(10,12,16,.86);display:none;align-items:center;justify-content:center;padding:24px;z-index:10;cursor:zoom-out}
.lightbox.on{display:flex}
.lightbox img{max-width:100%;max-height:100%;border-radius:8px}
@media (max-width:720px){.grid,.faq ul{grid-template-columns:1fr}.tagline{font-size:23px}.head h1,.art h1{font-size:26px}.faq,.sec,.col,.related{padding-left:18px;padding-right:18px}}
</style>
</head>
<body>
<header class="top"><div class="wrap">
  <div class="brand"><a href="#home" id="brand"></a><nav id="links"></nav></div>
  <div class="tagline" id="tagline"></div>
  <div class="search"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
  <input id="q" type="search" placeholder="Search for articles..." aria-label="Search for articles" autocomplete="off"></div>
</div></header>
<main><div class="wrap" id="view"></div></main>
<footer><div class="wrap" id="foot"></div></footer>
<div class="lightbox" id="lb" role="dialog" aria-label="Enlarged screenshot"><img alt=""></div>
<script type="application/json" id="hc-data">__DATA__</script>
<script>
const D = JSON.parse(document.getElementById("hc-data").textContent);
const view = document.getElementById("view");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const ICONS = {
  rocket:'<path d="M5 15c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1-.1-2.9a2.1 2.1 0 0 0-2.9-.1z"/><path d="M12 15l-3-3a22 22 0 0 1 2-4A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22 22 0 0 1-4 2z"/><path d="M9 12H4s.5-3 2-4c1.6-1.1 5 0 5 0M12 15v5s3-.5 4-2c1.1-1.6 0-5 0-5"/>',
  card:'<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19"/>',
  grid:'<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/>',
  bell:'<path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  doc:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  chart:'<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  gear:'<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.3c2.1.8 3.5 2.8 3.5 5.7"/>',
  plug:'<path d="M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v4"/>',
  book:'<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 21H20v-3"/>',
  shield:'<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  chat:'<path d="M4 5h16v11H9l-5 4z"/>',
  bolt:'<path d="M13 2 4.5 13.5H12L11 22l8.5-11.5H12z"/>',
  question:'<circle cx="12" cy="12" r="9.5"/><path d="M9.2 9.2a2.9 2.9 0 1 1 4.3 2.5c-.9.6-1.5 1.2-1.5 2.3M12 17.5v.1"/>',
  truck:'<path d="M2.5 6h11v10h-11zM13.5 9.5H18l3.5 3.5v3h-8z"/><circle cx="7" cy="17.5" r="2"/><circle cx="17" cy="17.5" r="2"/>',
  box:'<path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/>'
};
const icon = (name, size = 30) => `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.book}</svg>`;
const chev = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>';
const row = (slug) => `<li><a class="row" href="#a-${slug}"><span>${esc(D.articles[slug].title)}</span>${chev}</a></li>`;
const count = (c) => c.sections.reduce((n, s) => n + s.articles.length, 0);
const plural = (n) => `${n} article${n === 1 ? "" : "s"}`;
const where = (slug) => { for (const c of D.collections) for (const s of c.sections) if (s.articles.includes(slug)) return [c, s]; return [null, null]; };
const crumbs = (parts) => `<nav class="crumbs" aria-label="Breadcrumb">` + parts.map((p, i) =>
  (i ? '<span class="sep">›</span>' : "") + (p[1] ? `<a href="${p[1]}">${esc(p[0])}</a>` : `<span>${esc(p[0])}</span>`)).join("") + `</nav>`;

function home() {
  document.title = D.title;
  let h = "";
  if (D.featured.length) h += `<section class="card faq"><h2>F.A.Q.</h2><ul>${D.featured.map(row).join("")}</ul></section>`;
  h += `<div class="grid">` + D.collections.map((c) => `<a class="card col" href="#c-${c.id}">${icon(c.icon)}<h3>${esc(c.title)}</h3><p>${esc(c.description)}</p><div class="meta">${plural(count(c))}</div></a>`).join("") + `</div>`;
  view.innerHTML = h;
}
function collection(id) {
  const c = D.collections.find((x) => x.id === id);
  if (!c) return home();
  document.title = `${c.title} | ${D.title}`;
  view.innerHTML = crumbs([["All Collections", "#home"], [c.title]]) +
    `<div class="head">${icon(c.icon, 38)}<h1>${esc(c.title)}</h1><p>${esc(c.description)}</p><div class="meta">${plural(count(c))}</div></div>` +
    c.sections.filter((s) => s.articles.length).map((s) => `<section class="card sec">${s.title ? `<h2>${esc(s.title)}</h2>` : ""}<ul>${s.articles.map(row).join("")}</ul></section>`).join("");
}
function article(slug) {
  const a = D.articles[slug];
  if (!a) return home();
  const [c, s] = where(slug);
  document.title = `${a.title} | ${D.title}`;
  const trail = [["All Collections", "#home"]];
  if (c) trail.push([c.title, "#c-" + c.id]);
  if (s && s.title) trail.push([s.title, "#c-" + c.id]);
  trail.push([a.title]);
  const toc = a.toc.length > 2 ? `<details class="toc"><summary>Table of contents</summary><ol>${a.toc.map((t) => `<li class="l${t.level}"><button type="button" data-jump="${t.id}">${esc(t.text)}</button></li>`).join("")}</ol></details>` : "";
  const rel = a.related.length ? `<section class="card related"><h2>Related Articles</h2><ul style="list-style:none;margin:0;padding:0">${a.related.map(row).join("")}</ul></section>` : "";
  view.innerHTML = crumbs(trail) + `<article class="art"><h1>${esc(a.title)}</h1>` +
    (a.description ? `<p class="lede">${esc(a.description)}</p>` : "") +
    (a.updated ? `<div class="meta">Updated ${esc(a.updated)}</div>` : "") + toc + `<div class="body">${a.html}</div>${rel}</article>`;
}
function search(q) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = Object.entries(D.articles).map(([slug, a]) => {
    const t = a.title.toLowerCase(), d = a.description.toLowerCase(), x = a.text.toLowerCase();
    let score = 0;
    for (const w of terms) { const s = (t.includes(w) ? 5 : 0) + (d.includes(w) ? 3 : 0) + (x.includes(w) ? 1 : 0); if (!s) return null; score += s; }
    return { slug, a, score };
  }).filter(Boolean).sort((p, r) => r.score - p.score);
  view.innerHTML = `<div class="head"><h1>Search results</h1><p>${hits.length} result${hits.length === 1 ? "" : "s"} for “${esc(q)}”</p></div>` +
    (hits.length ? hits.map((h) => { const [c] = where(h.slug); return `<a class="hit" href="#a-${h.slug}"><b>${esc(h.a.title)}</b>${esc(h.a.description)}${c ? `<br><small>${esc(c.title)}</small>` : ""}</a>`; }).join("")
      : `<p class="empty">No articles match. Try a different word, or browse the <a href="#home">collections</a>.</p>`);
}
function route() {
  const h = location.hash.slice(1);
  if (h.startsWith("a-")) article(h.slice(2)); else if (h.startsWith("c-")) collection(h.slice(2)); else home();
  window.scrollTo(0, 0);
}
document.getElementById("brand").textContent = D.title;
document.getElementById("tagline").textContent = D.tagline;
const linkHtml = D.links.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener" style="color:inherit">${esc(l.label)}</a>`).join("");
document.getElementById("links").innerHTML = linkHtml;
document.getElementById("foot").innerHTML = `<span>${esc(D.title)}</span>` + linkHtml;
const q = document.getElementById("q");
q.addEventListener("input", () => { const v = q.value.trim(); if (v.length > 1) search(v); else route(); });
addEventListener("hashchange", () => { q.value = ""; route(); });
const lb = document.getElementById("lb");
view.addEventListener("click", (e) => {
  const jump = e.target.closest("[data-jump]");
  if (jump) { document.getElementById(jump.dataset.jump)?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  const img = e.target.closest(".shot img");
  if (img) { lb.querySelector("img").src = img.src; lb.querySelector("img").alt = img.alt; lb.classList.add("on"); }
});
lb.addEventListener("click", () => lb.classList.remove("on"));
addEventListener("keydown", (e) => { if (e.key === "Escape") lb.classList.remove("on"); });
route();
</script>
</body>
</html>
"""


def main():
    ap = argparse.ArgumentParser(description="Build and lint a help center from a docs folder.")
    ap.add_argument("docs", help="folder with help-center.json, articles/ and images/")
    ap.add_argument("--out", help="output folder (index.html, plus images/ unless --inline)")
    ap.add_argument("--inline", action="store_true", help="embed images as data URIs for a single-file page")
    ap.add_argument("--check", action="store_true", help="lint only, build nothing")
    args = ap.parse_args()

    site = Site(args.docs)
    ok = site.lint()
    for w in site.warnings:
        print("warning:", w)
    for e in site.errors:
        print("ERROR:", e)
    print(f"{len(site.articles)} articles, {len(site.cfg.get('collections', []))} collections, "
          f"{len(site.errors)} errors, {len(site.warnings)} warnings")
    if not ok:
        return 1
    if args.check:
        return 0
    if not args.out:
        ap.error("--out is required unless --check is given")
    path = site.build(args.out, args.inline)
    print(f"wrote {path} ({os.path.getsize(path) // 1024} KB)" + (f" and {len(site.images)} images" if site.images else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
