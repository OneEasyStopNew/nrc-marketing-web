# NRC Marketing web

React 19 + TypeScript + Vite. See README.md for commands and layout.

## The UI is built with Astryx

Every screen is composed from Astryx components (`@astryxdesign/core`, neutral theme) and laid out the way the Astryx page templates do it. Read a component before using it: `npx astryx component <Name>`; start a new screen from a template: `npx astryx template` lists them.

- No custom CSS, no utility classes and no `className` in `src/`. Layout is `VStack`, `HStack`, `Grid`, `Layout`; spacing, colour, radius and type come from Astryx props and theme tokens. The only exceptions are the evidence and diff marks in `src/index.css`, and the other rules documented there (such as the soft fade at the edge of a scroll area and the thin scrollbar of the page area and the Create post Post column, agreed 3 Dec 2026; and the Create post side panel slide-in, skeleton sheen and glassy image loading from the "Create post flow" prototype, agreed 3 Dec 2026; and the validation results "Suggested rewrite" animations (scan, crossed words, typing, word chips) from the "Create post and validation flow" prototype, agreed 3 Dec 2026; and the "Blur + shimmer" picture loading of the media grid, `[data-reveal]`, agreed 14 Dec 2026; and the Home page sections sliding up 10px as the page opens, `[data-rise]`, agreed 14 Dec 2026; and the title of a group's pop-out in the folded side menu, dark and semibold with a line under it, agreed 15 Dec 2026).
- The theme (`src/theme/nrcTheme.ts`) is Astryx neutral with the NRC brand blue as the accent, and a smaller tooltip bubble (supporting text size, 240px wide; agreed 3 Dec 2026), and a bolder selected menu item, tab and switch with the others at normal weight (agreed 3 Dec 2026), and 112px image tiles (Thumbnail) for the Check an existing post uploads (agreed 4 Dec 2026), and toasts without their own frame, so each shows only the neutral card from `src/components/ui/ToastCard.tsx`: white in light, dark in dark, with only the icon coloured (agreed 14 Dec 2026), and a clear border and shadow on dropdown menus so they stand apart from the card behind (agreed 14 Dec 2026), and the card shadow (`--shadow-low`) at half of Astryx's strength (agreed 14 Dec 2026). One nested theme, `src/theme/sideNavTheme.ts`, used only around the side menu: pointing at an item of the folded menu shows its name in the same white panel a group opens, not the black tooltip (agreed 15 Dec 2026). Do not add other overrides.
- Charts are Recharts, only through `src/components/charts/Charts.tsx` (agreed 14 Dec 2026: Astryx has no chart). One colour only, the brand blue (agreed 14 Dec 2026): several series in one bar are steps of that blue, never red, green, yellow or other hues, and every chart has a legend and a second view that gives every figure as text: a table, or for the Home "Work in progress" rings a list with links (agreed 14 Dec 2026). The one exception to blue-only is "Your drafts by check result" on Home: five soft colours, one per check result (`RESULT_COLORS`, agreed 14 Dec 2026). Charts draw in when they first come on screen and stat numbers count up (agreed 14 Dec 2026); with reduced motion nothing moves.
- Icons are Heroicons through `src/components/ui/Icon.tsx`.
- Pop-ups go through `Modal` in `src/components/ui/Overlay.tsx`: 24px of space on every side and under the heading, and fields inside fill the pop-up width (agreed 14 Dec 2026). Pick the size that fits the content; never leave an empty strip beside the fields.
- A social network is shown with its logo beside its name (`PlatformName` in `src/components/ui/PlatformLogo.tsx`), not as a bare word (agreed 14 Dec 2026).
- `src/components/ui` holds thin wrappers that keep the app's prop names; they render Astryx components only.
- One primary button per view. Status is a word plus a colour, never colour alone.
- Copy says what happened, what it blocks and what to do. No exclamation marks, no apologies, no emoji.
- `design-system/` is the earlier NRC Connect design system. It is kept for reference and no longer drives the UI.

## Auth and API rules (OR-102)

- Pages call the API only through `src/api/*`, never `fetch` directly.
- Never write tokens, signed URLs, prompts or patient data to localStorage, IndexedDB, logs, analytics or URLs.
- Hiding a menu item is not authorization: guard routes with `can(capability)`, and expect the API to refuse anyway.
- A 403 is a permission answer to show, not a sign-out. Only `http.ts` handles 401.
- Tenant-scoped query keys must include the tenant id, and the cache is cleared on organisation switch.
- Simulation mode is for development only. The sign-in page labels its identities as simulation, and a production build refuses the mode unless `VITE_ALLOW_SIMULATION=true`.
- All dummy data goes in `src/mocks/data.ts` (data only, git-ignored, never commit it); its shape is `MockData` in `src/mocks/types.ts`; fake endpoints go in `ROUTES` in `src/mocks/api.ts`. Pages never import from `src/mocks/`. Dummy values are visibly fake; never invent study facts.

## Help Center (agreed 17 Dec 2026, NRC-103)

The Help Center at `/help/` is built from `docs/help-center/` and is kept current with the app, in the same PR as the change. Nobody has to ask for it. Praneeth owns it.

- A change to a screen, a label, a button or a flow updates every article that describes it in `docs/help-center/articles/`, and its screenshots.
- A new feature gets its own article in the right collection of `docs/help-center/help-center.json`, written the way the current articles are: one question per article, the answer first, labels in bold exactly as on screen, paths as **A > B > C**, real staging screenshots marked like the existing ones, no personal data in images (pixelate emails, user ids and account ids). The rules are in `scripts/help-center/README.md`.
- The feature's row in `docs/help-center/inventory.md` is updated.
- Run `npm run help:build` and commit `public/help/` with the change.
- When Spanish articles exist (NRC-99), the Spanish article changes in the same PR as the English one.
- A change that alters nothing a person sees says so in the PR checklist.

## Done means

`npm run typecheck`, `npm test` and `npm run test:e2e` pass. A screen change is done when its layout audit passes at 1440, 1280 and 390 wide and in dark mode, and its Help Center articles are updated and `npm run help:build` passes with 0 errors and 0 warnings.
