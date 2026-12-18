# Screenshots: capture, annotate, place

Screenshots carry about half the explanation in a good help article. Read this before
capturing or annotating anything.

## Contents
1. When a screenshot earns its place
2. The three framings
3. Annotation style
4. Preparing the screen
5. Capture route A: the user's browser (browser tools)
6. Capture route B: headless capture with capture.py
7. Capture route C: images the user supplies
8. Capture route D: no access to the product
9. Privacy and redaction
10. Naming, alt text and placement
11. Review checklist

## 1. When a screenshot earns its place

Add one when the reader has to **find** something (a button, a menu, a setting), has to
**recognise** something (a state, a result, a report), or the screen **changes** as a
result of a step. Skip it when the text is unambiguous without it (an error reference
with a one-line fix) or when it would repeat the previous image.

Rhythm to aim for in a tutorial: lead-in sentence, screenshot, at most one or two short
paragraphs, next lead-in, next screenshot. Tutorials in the model help center run at
roughly one screenshot per 60-90 words.

## 2. The three framings

| Framing | What it shows | Use it for |
| --- | --- | --- |
| **Context shot** | The whole page with app navigation visible, one area marked | The first image of an article or section: "where am I?" |
| **Tight crop** | One panel, menu or form with a little surrounding UI, the target marked | Most steps: "what do I click?" |
| **Component composite** | Several states of one component side by side on a neutral canvas | Statuses, variants, before/after |

Start an article with a context shot, then use tight crops. A tight crop keeps enough
surrounding UI (a heading, a neighbouring button) that the reader can tell where on the
page it is; `frame()` and `crop.margin` default to 140 px of context for this reason.

Crops are at least about 720 CSS px wide so that UI text in the image appears close to
its real size when the image fills the article column. Capture at 2x device scale.

## 3. Annotation style

One accent colour for every mark in the help center. Default `#FF8A00` (orange), which
stands out on most blue, white and grey interfaces. If the product's UI is orange or red,
choose a contrasting accent (for example `#7C3AED` violet or `#00A3A3` teal) and use it
everywhere. Set it in one place per route: `accent` in a capture.py spec or annotate.py job,
or `__docshot.accent` in the browser.

| Mark | Looks like | Use for | Limit |
| --- | --- | --- | --- |
| **Highlight** | Rounded rectangle, 3 px accent stroke, 8 px radius, 6 px outside the element, optional 12% accent fill | The element the step is about | 1 per image, 2 if both are named in the lead-in |
| **Arrow** | Thin accent arrow from outside, pointing at the highlight | A small target on a busy screen | 1 per image |
| **Numbered badge** | Accent circle, white number, white ring | "Anatomy" shots explaining several areas | Up to 5; a numbered list under the image explains each |
| **Spotlight** | Everything except the target dimmed | A dense screen where a box is not enough | Instead of a highlight, not with one |
| **Blur / pixelate / redact** | Softened or covered region | Personal data and secrets | As needed |

Rules that keep it clean:

- **No text inside the image.** Explanations belong in the article so they can be
  searched, translated and updated without recapturing.
- **One idea per screenshot.** If two things need marking for different reasons, that is
  two screenshots.
- Use fill on small targets (buttons, menu items, rows) and outline-only on large
  regions (tables, panels) so the content stays readable.
- Arrows point from empty space toward the target and never cross other controls.
- Badges sit on the top-left corner of their box and are numbered in reading order.
- Marks never cover the label of the thing they mark.

## 4. Preparing the screen

- **Realistic demo data.** Plausible names, amounts and dates; several rows; a mix of
  statuses. Empty states and "test test 123" rows make docs look unfinished. If the
  environment has no data, ask the user for a demo workspace or seed data rather than
  documenting an empty product.
- **Consistent window.** One viewport for the whole help center (1440 x 900 is a good
  default; 1280 wide minimum). Same theme, same zoom, same language.
- **Clean chrome.** Capture the page, not the browser frame. Close unrelated popups,
  chat widgets, cookie banners and dev toolbars (hide them, do not accept anything on
  the user's behalf without asking).
- **Stable state.** Wait for loaders and animations to finish. Open the menu or modal the
  step refers to before capturing.
- **Pointer.** If a mouse pointer shows up in a capture and is not part of the point,
  move it over an empty area first.

## 5. Capture route A: the user's browser (browser tools)

Use when browser tools are available (Claude in Chrome, the built-in browser) and the
product is open or reachable there. This is the usual route for a signed-in SaaS app.

1. Read the page first (page text or accessibility tree) so you know the exact labels.
2. Navigate and click to the state the screenshot should show. Follow the browsing
   safety rules of the session: ask before submitting forms, changing settings, or
   creating or deleting anything; never type passwords. Documentation is read-mostly;
   when a flow can only be shown by creating real data, ask the user first or stop at
   the last screen before the irreversible click.
3. Paste the whole of `assets/dom-annotate.js` into the JavaScript tool once per page
   load. It answers `docshot ready` with the viewport size and device pixel ratio.
4. Add marks, for example:
   ```js
   __docshot.blur(".user-email");
   __docshot.highlight("text=Export", {fill: true});
   __docshot.arrow("text=Export", {side: "left"});
   JSON.stringify(__docshot.frame(140));
   ```
   Targets are CSS selectors, `text=Exact label`, or `[x, y, w, h]`. `frame()` returns
   `{region: [x0, y0, x1, y1], clipped}` in viewport pixels. If `clipped` is true, a
   mark is off screen: scroll, enlarge the window, or use fewer marks.
5. Capture the region with the browser tool's zoom/region screenshot (or a full
   screenshot for a context shot) with its save-to-disk option on. The result names the
   saved image file; copy it into `images/` under a meaningful name. Viewport pixels
   map 1:1 to the tool's coordinate frame when the frame size equals the reported
   viewport size; if they differ, scale the region by frame width / viewport width.
6. Look at the saved image before using it. Then `__docshot.clear()` before the next
   shot and when finished, so the user's tab is left as it was.

If the tool cannot save images to disk in this session, say so and fall back to route D
for the affected shots; do not describe a screenshot as captured when no file exists.

Marks follow their targets when the page or an inner panel scrolls, but all marks for
one shot must fit in the viewport together.

## 6. Capture route B: headless capture with capture.py

Use when the product is reachable from where scripts run: a local dev server, a built
front-end, an HTML prototype, a staging URL that needs no interactive login. Best for
large help centers because the shot list is a file and every image can be regenerated
after a UI change.

```bash
python scripts/capture.py docs/capture/shots.json
```

See the header of `scripts/capture.py` for the shot format and
`assets/example-docs/capture/shots.json` for a working example. Each shot is: a URL,
optional steps (click, fill, hover, press, wait), marks, and a region
(`marks`, `viewport`, `full`, or a selector). Sign-in, when needed, comes from a
Playwright storage-state file the user provides; the script never handles passwords.

Keep `shots.json` in the docs folder (`capture/shots.json`). It is the record of how
every image was made.

## 7. Capture route C: images the user supplies

Use for uploaded screenshots, Figma exports, or captures from desktop apps and mobile.

1. Open the image and identify the target's bounding box in pixels. Check the result
   visually; do not trust a guessed box.
2. Annotate with `scripts/annotate.py`:
   ```bash
   python scripts/annotate.py --input raw/settings.png --output images/settings-team-invite.png \
       --highlight 1180,96,132,40 --fill --arrow-side left --crop-margin 160
   ```
   or a JSON spec for several marks, badges, redaction, cropping and framing (see the
   script header). Set `"scale"` when coordinates are in CSS pixels but the image is a
   2x capture.
3. View the output. Adjust the box and rerun until the mark sits exactly on the element.

`annotate.py` also builds component composites (`"compose": [...]`) and can place any
shot on a neutral canvas (`"frame": {}`), which suits cropped components and mobile
screens.

## 8. Capture route D: no access to the product

When the product cannot be reached and no images were supplied, write the articles with
placeholders and deliver a shot list. Do not fabricate screenshots, redraw the UI from
imagination, or use images of a different product.

Placeholder format, on its own line where the image belongs:

```
[SCREENSHOT: shipments-export-menu | Shipments page with the Export menu open | highlight "Export as CSV"]
```

Collect all placeholders into `shot-list.md` (file name, screen, state, what to mark) so
the user or a later session can capture them. The linter reports every unresolved
placeholder.

## 9. Privacy and redaction

Documentation gets shared widely. Before any image is used:

- Hide real personal data: names of real customers, emails, phone numbers, addresses,
  avatars, payment details. Prefer demo data over hiding; hide what remains.
- **Secrets are covered, not blurred**: API keys, tokens, passwords, webhook URLs and
  invoice or account numbers get a solid `redact` box (annotate.py), because blur and
  pixelation can sometimes be reversed. If a secret appeared in a capture, tell the user
  so they can rotate it if the raw image was shared.
- In the browser, `__docshot.blur(selector)` hides matching elements before capture.
  In files, use `pixelate` for personal data and `redact` for secrets.
- Internal URLs, staging banners, feature flags and unreleased features stay out of the
  frame unless the user wants them documented.
- Delete raw captures that contain sensitive data once the cleaned images exist.

## 10. Naming, alt text and placement

- File names: `<area>-<screen-or-state>[-<detail>].png`, lowercase with hyphens:
  `shipments-export-menu.png`, `settings-team-invite-modal.png`. Never `image1.png`.
- One `images/` folder per help center; reuse an image across articles when it shows the
  same thing.
- Alt text says what the image shows and what is marked: "The Export menu open, with
  Export as CSV highlighted". Not "screenshot".
- Placement: directly after the sentence that introduces it; that sentence ends with a
  colon. Never two images in a row without a sentence between them, and never an image
  directly under a heading.
- PNG for UI. Keep each image under about 400 KB (max width 1600 px after cropping).

## 11. Review checklist

For every image, before it goes into an article:

- [ ] Shows the exact state the step describes, with the labels the text uses
- [ ] One clear focus; marks in the accent colour only; no text added to the image
- [ ] Mark sits on the right element and does not cover its label
- [ ] Enough surrounding UI to locate it; not a full page when a crop would do
- [ ] Realistic data; no personal data or secrets visible
- [ ] Same viewport, theme and language as the other images
- [ ] Sharp at article width; file named for its content; alt text written
