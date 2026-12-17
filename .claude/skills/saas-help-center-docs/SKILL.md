---
name: saas-help-center-docs
description: Create world-class product documentation for a SaaS or any other application, modelled on the Ahrefs Help Center - a searchable help center of collections, sections and single-question articles (tutorials, feature overviews, terminology, error references, troubleshooting, FAQs) in a clear answer-first voice, with real product screenshots captured, cropped and annotated with highlight boxes, arrows and numbered markers. Use this skill whenever the user asks for documentation, docs, a help center, knowledge base, user guide, user manual, support articles, how-to guides, onboarding guides or feature walkthroughs for an app, website, dashboard or tool - including "document this feature", "write a help article for this screen" or "make docs with screenshots" - and when they want screenshots annotated or existing docs restructured. Works with browser tools, uploaded screenshots, a codebase or specs.
---

# SaaS Help Center Docs

Produce documentation the way a mature SaaS product company does: a help center where
every article answers one question, every screen a reader must find is shown and marked,
and hundreds of articles read as one voice. The model is the Ahrefs Help Center; the
patterns were taken from how it organises collections, titles articles, writes steps and
annotates screenshots.

The deliverable is a **docs folder** (Markdown articles, annotated images, one config
file) plus a **built help center** (a single searchable page with collections, article
pages, table of contents and related articles). The folder is the source of truth; the
same content can also go to Notion, Confluence, Intercom, a Word or PDF manual.

## Ground rules

These matter more than any formatting rule, because wrong documentation is worse than
missing documentation.

1. **Document what exists.** Every label, path, limit and behaviour comes from the live
   product, the codebase, or material the user provided. Quote UI text exactly. When
   something cannot be verified, write `[VERIFY: what is unknown]` in the draft and list
   it for the user. Never fill a gap with a plausible guess.
2. **Screenshots are real.** They come from the actual product (or the user's own
   design files). When the product cannot be reached, use `[SCREENSHOT: ...]`
   placeholders and a shot list. Never draw, mock or borrow a UI and present it as the
   product.
3. **One question per article.** If a draft answers two questions, split it and
   cross-link.
4. **Protect what is on screen.** Hide personal data, cover secrets, and follow the
   session's browsing rules (ask before anything that submits, changes or deletes;
   never type passwords). See `references/screenshots.md`, section 9.

## Workflow

Work through these phases in order. For a small request (one article, one feature) the
phases still apply; they just take minutes.

### 1. Scope

Establish, from the request and what is already available, before asking anything:

- **Product and audience**: what the app is, who reads the docs (end users, admins,
  developers, internal staff), and their skill level.
- **Coverage**: whole product, one area, one feature, or one article.
- **Access**: is the app open in a browser tool, reachable by URL, available as a
  codebase, or only described through uploads?
- **Brand**: product name, accent colour, tone preferences, existing docs to match.
- **Destination**: built help center (default), or Notion / Confluence / Word / PDF /
  Markdown for another platform.

Ask only for what blocks the work, in one round. Sensible defaults: end-user audience,
built help center, accent taken from the product's primary colour, mark colour
`#FF8A00` unless it clashes with the UI.

### 2. Learn the product

Build a **feature inventory** before planning any article. Sources, best first:

- **The live app** through browser tools: walk the navigation top to bottom. For each
  page record its name, purpose, primary actions, secondary actions (menus, bulk
  actions, filters, exports), settings, states (empty, loading, error, success) and any
  messages shown. Read page text or the accessibility tree for exact labels instead of
  reading them off pixels.
- **The codebase**, when available: routes, navigation config, permission checks,
  validation and error strings, plan or feature flags. This is the fastest way to find
  every error message and limit.
- **Specs, PRDs, design files, release notes, support tickets** the user shares or that
  sit in connected tools (search them before asking the user to paste anything).

Save the inventory as `inventory.md` in the docs folder: one row per screen or
capability with where it was verified. Anything seen in one source but not confirmed
(for example a flag in code with no visible UI) goes in an "open questions" list.

### 3. Plan the help center

Read `references/information-architecture.md`. Then:

1. Map product areas to **collections**, add Getting Started and Account collections
   when the scope is the whole product.
2. Split each collection into **sections** by kind of article.
3. List **articles**: one per task, concept, error message and common question, each
   with a title in the right pattern, a type, a slug, the screens it needs and its
   source of truth.
4. Choose 6-8 articles for the home page F.A.Q. block.

Write this as `content-plan.md`. For anything larger than about ten articles, show the
plan to the user and get a go-ahead before writing, and deliver one collection first so
tone and screenshot style can be corrected early. For a handful of articles, proceed
and show the plan alongside the result.

### 4. Capture and annotate screenshots

Read `references/screenshots.md`. Pick the capture route from what is available:

| Situation | Route |
| --- | --- |
| Browser tools are present and the app opens there | **A**: navigate, paste `assets/dom-annotate.js`, add marks, capture the region to a file |
| App reachable from where scripts run (local server, prototype, open staging URL) | **B**: `scripts/capture.py` with a `shots.json` shot list |
| User supplied images or design exports; desktop or mobile app | **C**: `scripts/annotate.py` on the files |
| No access and no images | **D**: placeholders plus `shot-list.md`; say clearly that screenshots are pending |

Work from the content plan's "screens needed" column so each image is captured once and
reused. For every image: set up realistic data and the right state, mark the one thing
the step is about, crop to it with some surrounding UI, hide personal data, then **look
at the saved file** before using it. Name files `<area>-<state>.png`.

The house style in one breath: accent-coloured rounded highlight on the target, an
arrow only when the target is small, numbered badges only for "anatomy" shots with a
matching numbered list underneath, no text drawn on images, one idea per image.

### 5. Write the articles

Read `references/article-templates.md` and `references/writing-style.md`. For each
article in the plan:

1. Pick the template for its type and keep its skeleton. The fixed skeletons (three
   headings for an error reference, numbered causes for troubleshooting, numbered steps
   for a tutorial) are what make a large help center feel consistent.
2. Open with the answer, definition or outcome. No preamble.
3. Introduce every screenshot with a sentence ending in a colon, placed directly above
   the image.
4. Write UI labels in bold exactly as shown; messages and values in quotes; paths as
   **A > B > C**.
5. Put limits, plan requirements and irreversible consequences in callouts or an
   "Important points" list where the reader meets them.
6. Fill in front matter: title, one-sentence description, type, updated date, and 3-5
   related articles.

Write one file per article at `articles/<collection-id>/<slug>.md`.

### 6. Assemble and deliver

The docs folder:

```
docs/
  help-center.json        product, title, tagline, accent, featured, links, collections > sections > article slugs
  articles/<collection>/<slug>.md
  images/<area>-<state>.png
  capture/shots.json      (route B) how each image was made
  inventory.md  content-plan.md  shot-list.md (if any shots are pending)
```

`assets/example-docs/` is a complete small example (config, five articles of different
types, annotated images, capture spec). Copy its `help-center.json` as a starting point.

Build and lint:

```bash
pip install markdown pillow          # once per environment
python scripts/build_help_center.py docs --check            # lint only
python scripts/build_help_center.py docs --out site         # index.html + images/
python scripts/build_help_center.py docs --out site --inline   # one self-contained file
```

Then deliver according to the destination:

- **Help center page (default).** Publish `site/index.html` together with its `images/`
  files as an artifact when artifact publishing is available (publish from files so
  images stay separate); otherwise send the `--inline` single file. Routes are plain
  hashes (`#a-<slug>`, `#c-<collection>`), so links to individual articles can be shared.
- **Markdown for another platform.** The `articles/` and `images/` folders are the
  deliverable; zip the docs folder.
- **Notion, Confluence or another connected tool**, when the user names it: create one
  page per article under a parent per collection, in the same order, using the
  connector. Upload images through the connector where it supports that; where it does
  not, say which images need attaching by hand.
- **A single manual (Word, PDF, Docs).** Concatenate by collection and section order,
  with each article as a chapter, using the session's document skill for that format.

### 7. Check before handing over

Run the linter and fix every error and warning it reports (missing files, orphan
articles, images without a lead-in or alt text, missing descriptions or related
articles, unresolved `[VERIFY]` or `[SCREENSHOT]` markers, overlong paragraphs). Then
check what a linter cannot:

- Follow two or three tutorials in the product exactly as written. Every label and
  step must match.
- Open the built page and look at a few articles: images sharp, marks on the right
  elements, nothing sensitive visible.
- Titles alone tell an article's type; searching for a UI label or an error message
  finds the right article.

In the hand-over, state what was covered, how many articles and images, and list
anything unverified or pending (open questions, shots still to capture) rather than
leaving it for the user to discover.

## Bundled tools

| File | Purpose |
| --- | --- |
| `assets/dom-annotate.js` | Paste into a page to draw highlight, arrow, badge, spotlight and blur overlays before capturing; `frame()` returns the region to capture; `clear()` removes everything |
| `scripts/capture.py` | Headless capture from a `shots.json` shot list: steps, marks, region, 2x output (needs Playwright and a Chrome/Chromium) |
| `scripts/annotate.py` | Annotate existing image files: highlight, arrow, badge, pixelate, redact, spotlight, crop around marks, neutral frame, multi-image composites (needs Pillow) |
| `scripts/build_help_center.py` | Lint the docs folder and build the searchable help center page (needs the `markdown` package) |
| `assets/example-docs/` | A complete worked example to copy from |

Each script documents its options in its header; run it with `--help` or read the first
lines rather than guessing.

## Reference guides

- `references/information-architecture.md`: collections, sections, title patterns, page
  frame, cross-linking, content plan format. Read in phase 3.
- `references/screenshots.md`: framings, annotation style, the four capture routes,
  privacy, naming, review checklist. Read in phase 4.
- `references/article-templates.md`: skeletons for the eight article types and the
  front matter format. Read in phase 5.
- `references/writing-style.md`: voice, openings, naming UI elements, callouts, lists
  and tables, words to avoid. Read in phase 5.

## Working at scale

A full product can mean a hundred or more articles. Keep quality even by working one
collection at a time: inventory, plan, capture, write, lint, then the next. Reuse the
same viewport, accent and demo data throughout. Update `content-plan.md` as articles are
finished so a later session can pick up where this one stopped. When the UI changes,
rerun the shot list (route B) or recapture only the affected images, then rebuild.
