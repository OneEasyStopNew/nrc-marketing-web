# Help center build

The help center at `/help/` (Help > Help center in the top bar) is built from `docs/help-center/`:
`help-center.json` (collections and their order), `articles/<collection>/<slug>.md` and `images/`.

Rebuild after changing an article or an image, and commit `public/help/` with it:

```bash
pip install markdown pillow   # once
npm run help:build            # lint, build public/help/, add the NRC logo bar
```

Rules for articles: document only what the app does on staging, one question per article, real
screenshots only, and no personal data in images (pixelate emails, user ids and account ids).

Keep it current (NRC-103, agreed 17 Dec 2026): every PR that changes a screen, a label, a button or a
flow updates its articles and screenshots in the same PR, a new feature gets its own article in the right
collection, `inventory.md` gets its row, and `public/help/` is rebuilt and committed. The `help-center` job
in `web-ci` lints the articles, fails a PR that changes `docs/help-center/` without rebuilding
`public/help/`, and warns on a PR that changes screens without touching `docs/help-center/`.
