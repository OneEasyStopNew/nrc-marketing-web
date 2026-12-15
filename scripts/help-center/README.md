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
