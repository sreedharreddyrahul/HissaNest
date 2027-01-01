---
name: hissanest-ui-verify
description: >-
  Builds and verifies HissaNest React UI, Tailwind v4 styles, opening loader,
  accessibility, and CSP compliance. Use when editing src/client/, public/index.html,
  or styles/assets in HissaNest.
---

# HissaNest UI & Style Verification

## Rules

- Do not hand-edit generated outputs (`src/client/tailwind.generated.css`, `public/app.js`, `public/app.css`, `public/*.woff2`, `demo/public/app.*`).
- Respect `vercel.json` CSP (`default-src 'self'`; `img-src 'self' data:`): no external CDNs, fonts, or inline `<script>` tags.
- Support `prefers-reduced-motion` on all animations (including the opening loader in `public/index.html` and `src/client/loader.css`).
- Respect role-based UI visibility: guests must not see Nestmates, Nest Staff, Recurring bills, or Alerts.
- Keep `role="status"` and `aria-hidden` attributes accurate for loaders, skeletons, and icon buttons.

## Steps

1. Make edits in `src/client/*.tsx`, `src/client/*.css`, or `public/index.html`.
2. Rebuild and check compiled styles:
   ```sh
   npm run build && node scripts/check-styles.mjs
   ```
   `check-styles.mjs` confirms Tailwind scanned sources correctly, no raw `@apply`/`@theme` directives leaked, core tokens exist, and the local Inter `.woff2` asset is present.
3. For SVG animations, prefer normalized `pathLength="100"` for stroke-draw paths and `transform-box: fill-box; transform-origin: center;` on SVG `<g>` transforms so Safari, Chrome, and Firefox match.
4. When verifying visually, check:
   - Desktop and narrow mobile (~360px) layouts without clipping or horizontal overflow.
   - Keyboard focus and modal/sheet close behavior.
   - `prefers-reduced-motion: reduce` fallback.
   - Run `npm run offline` (local PGlite preview) rather than touching hosted data.
5. Run `npm run verify` before concluding if TypeScript or component behavior changed.
