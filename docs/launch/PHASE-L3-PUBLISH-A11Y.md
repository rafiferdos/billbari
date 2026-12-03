# Phase L3 — Publish basics, a11y & correctness

> Read `docs/launch/MASTER-PLAN.md` (decisions, hazards, rules) first. Finish with the green gate
> `pnpm typecheck && pnpm test && pnpm lint && pnpm build`, a `PROGRESS.md` entry, and
> commits `feat(launch-l3): …`. Never push.

Files: `src/routes/__root.tsx`, `src/router.tsx`, `public/*`, new
`src/routes/sitemap[.]xml.ts`, `src/features/i18n/language-context.tsx`,
`src/features/auth/auth-context.tsx`, `src/components/ui/{spinner,dialog,sheet,pagination}.tsx`,
`src/features/theme/themes.ts`, `tests/theme.test.ts`, `src/lib/*` (parseNescoDate), client-db.

- [ ] **L3.1 Error + 404.**
  - `defaultErrorComponent` and `defaultNotFoundComponent` in `src/router.tsx`, using
    the `Empty` component.
  - Bilingual title and description.
  - "Go home" and "Try again" (`router.invalidate()`) buttons.
  - In production, no stack traces.
  - Replace the inline root 404.
- [ ] **L3.2 `lang` fix.** `LanguageProvider` sets `document.documentElement.lang` on
  mount from the stored preference. Also add the stored language to the head init
  script beside the theme, to avoid a flash.
- [ ] **L3.3 Head/SEO.**
  - Add `SITE_URL = 'https://billbari.vercel.app'` in `src/lib/site.ts`.
  - Root head: `<link rel=icon>` (favicon.ico + an SVG icon), `apple-touch-icon`,
    `manifest`, `theme-color`, canonical, `og:title/description/url/image/type/locale`
    (`bn_BD`, alternate `en_US`), and `twitter:card=summary_large_image`.
  - Per-route `head` titles: `"ইতিহাস · বিলবাড়ি"` and so on, Bangla, because SSR
    has no language preference.
  - Create `public/og.png` (1200×630, brand + Bangla tagline) and app icons
    `icon-192.png`, `icon-512.png` and `icon-maskable-512.png`. Generate them with a
    one-off script, an existing tool or the image-generation skill, keep the source
    SVG in `public/`, and don't add a dependency.
- [ ] **L3.4 Manifest.**
  - Rewrite `public/manifest.json`: name "বিলবাড়ি — BillBari", short_name, bn
    description, `lang:"bn"`, start_url `/`, display `standalone`, theme/background
    colours from the `bidyut` theme, and real icons.
  - No service worker (out of scope; record it).
- [ ] **L3.5 Sitemap + robots.** Add a server route `/sitemap.xml` listing `/`,
  `/history`, `/tariffs`, `/help`, `/insights` and `/snapshots`. Do not list `/admin`.
  `robots.txt` adds `Sitemap:` and `Disallow: /admin` and `/api/`.
- [ ] **L3.6 Skip link + route focus.**
  - "মূল অংশে যান / Skip to content" as the first focusable element, targeting
    `<main id="main" tabIndex={-1}>`.
  - On route change (not on first load), move focus to `#main` and announce the page
    title in an `aria-live="polite"` region.
- [ ] **L3.7 i18n gaps.**
  - The English-only sr strings in spinner ("Loading"), dialog/sheet close ("Close")
    and pagination go to translations (`common.loading`, `common.close`,
    `pagination.*`).
  - The 12 Bangla-only toasts in `auth-context.tsx`, `title="Switch to English"` in
    `language-toggle.tsx`, the 404/meta strings and the API errors in `downloads.ts`.
  - Inline EN dictionaries in `appliance-simulator.tsx` / `bill-saving-section.tsx`
    may stay as data.
- [ ] **L3.8 Parity test.** `tests/i18n-parity.test.ts` walks `translations.bn` and
  `.en` recursively and asserts identical key sets, with no empty strings in either.
  Fix what it finds.
- [ ] **L3.9 Contrast.**
  - Extend `tests/theme.test.ts`: `success`, `warning` and `destructive` text on
    `--background` **and** `--card` must reach ≥ 4.5:1 in all 8 themes × 2 modes.
  - Adjust the theme values that fail; prefer lightness tweaks only.
  - Spot-check `UrgencyBadge` and the MoM badge in the browser.
- [ ] **L3.10 Correctness bugs.**
  - `parseNescoDate`: for all-numeric input, read `DD-MM-YYYY` (day first), with a test.
  - The offline snapshot cache in `client-db` is keyed by user id, and cleared on logout.
  - The Bangla snapshot-dialog year shows Bangla digits.
  - The Recharts zero-size warning: give the chart container a min height.
  - CLS 0.10: reserve skeleton heights equal to the loaded regions on `/`.
- [ ] **L3.11 Verify.** Green gate. Lighthouse (mobile) on `/`, `/help` and `/tariffs`:
  Accessibility 100, Best Practices 100, **SEO ≥ 95**, CLS < 0.1. `curl` the HTML for
  OG tags. Open `/nope` to see the 404, and a forced throw (temporary) to see the
  error page. Commit, PROGRESS.
