# Phase L4 — Newcomer UX & navigation

> Read `docs/launch/MASTER-PLAN.md` (decisions, hazards, rules) first. Finish with the green gate
> `pnpm typecheck && pnpm test && pnpm lint && pnpm build`, a `PROGRESS.md` entry, and
> commits `feat(launch-l4): …`. Never push.

Files: new `src/features/help/glossary.ts`, new `src/components/term.tsx`, new
`src/features/onboarding/*`, `src/features/dashboard/{landing.tsx,regions/*}`,
`src/features/nesco/source-badge.tsx`, `src/features/meter/{saved-meters-menu.tsx,recent-searches*}`,
`src/features/auth/auth-server.ts` (rename), `src/routes/help.tsx`, `src/features/theme/themes.ts`.

- [ ] **L4.1 Glossary data.**
  - `GLOSSARY` with bilingual `{ term, short, long }` for: balance, token, vending, slab/ধাপ,
    lifeline, unit/kWh, demand charge, meter rent, PFC, VAT, rebate, arrear, net
    energy, runway/days left, estimate (হিসাব), sanctioned load, tariff (LT-A),
    certificate.
  - Write the definitions from the tariff data already in `src/lib` (`NESCO_LTA_SLABS`,
    `LIFELINE_RATE`), not from invented numbers.
  - Test that both languages are filled.
- [ ] **L4.2 `<Term id>` component.**
  - The label gets a dotted underline and opens a **Popover** (works on touch, unlike
    Tooltip) with `short` and a "more in Help" link to `/help#glossary-<id>`.
  - Keyboard-focusable with an aria label.
  - Use it on the labels in BalanceRegion, ThisMonthRegion (slab, lifeline, MoM),
    RunwayRegion, LastRechargeRegion, ReceiptDialog rows and the History deduction
    totals.
- [ ] **L4.3 Help page.**
  - Add a "শব্দকোষ / Glossary" section (an accordion with anchors), before the FAQ.
  - Add a "কীভাবে কাজ করে / How it works" 3-step strip: enter your meter number → see
    balance & history → (optional) sign in to save & track.
  - Add 4+ FAQ entries: "Is my data safe?", "Why is live data sometimes unavailable?",
    "How do I pay for Pro?" (manual verification), "How do I recharge?".
- [ ] **L4.4 Receipt sign fix.** Show the rebate as a credit (`−৳x` in success colour,
  labelled), and deductions as charges.
- [ ] **L4.5 First-run guide.**
  - On the first visit (localStorage `billbari_onboarded`), the landing page shows a
    dismissible "নতুন? / New here?" card with 3 numbered steps, a "Try the sample"
    button and "Where is my meter number?". That last one opens a Dialog explaining
    where the meter and customer numbers are (meter display, token receipt, NESCO
    SMS), with an illustrative SVG made of tokens only.
  - After the first dashboard load, show a 4-stop coach-mark tour (balance → last
    recharge/token → usage chart → nav/More). Each stop is a Popover anchored to the
    region, with Next/Skip; Esc closes it and focus is managed. It runs once, and
    "Replay the tour" is available in Help and the More sheet.
  - Respect reduced motion. Don't add a dependency.
- [ ] **L4.6 Demo mode.**
  - Rename the sample banner to "নমুনা ডেটা — এটি একটি উদাহরণ মিটার" / "Sample data — an
    example meter" and add an "Exit sample" button (it clears the meter and goes back
    to the landing page).
  - Unlock Pro regions **for sample data only**, with a "Pro preview" badge. This
    obeys the locked-content rule because sample data is not a user's real values.
    Confirm the gate checks `source === 'sample'` **on the data**, not a URL flag, and
    add a test that a real meter stays locked.
  - Offer the second sample meter `11019842510` only if its data is synthetic; check
    `sample-data.ts` first, otherwise leave it out.
- [ ] **L4.7 Recent searches.** Mask the chips with `maskMeter` (show the customer
  name as visible text, not only in `title`). Add an ✕ to remove each chip and a "Clear
  all" button. Strings go in translations.
- [ ] **L4.8 Saved meters.**
  - Add `renameSavedMeterFn` (zod, ≤ 40 chars, owner-only) and an inline rename in
    `SavedMetersMenu`.
  - "Save current meter" is always shown when the loaded meter isn't saved, including
    when the list isn't empty, and respects `FREE_SAVED_METER_LIMIT` with the
    existing upgrade CTA.
  - Make the favourite the default: after sign-in with no meter loaded, offer a
    one-tap "Open <alias>" chip (no auto-fetch, which would cost bridge traffic).
- [ ] **L4.9 Navigation.**
  - Add the page title and a one-line description under it on every page (History,
    Tools, Insights, Tracking, Help), using a shared `PageHeader` if one doesn't
    already exist; grep first.
  - Footer: add links to every nav page and "Privacy" (a short section in Help: what is
    stored, the cookie, the cache, how to delete your account → contact).
  - The `/` keyboard shortcut is shown as a `Kbd` hint in the search placeholder on
    desktop.
- [ ] **L4.10 One new theme: "স্পষ্ট / Clear" (high contrast).**
  - Pure black-on-white and white-on-black, 2px borders, no shadows, no
    gradients/blur, larger base font (`--bb-control-h` +0.25rem), stack layout, top
    nav.
  - All 9 themes must pass the extended contrast test (aim for ≥ 7:1 text in this one).
  - Register it in `THEMES` and `THEME_IDS`, add translations and a preview tile.
- [ ] **L4.11 Verify.** Test glossary/term, sample-unlock gating, the rename server fn
  and the recent-search removal. Browser, as a newcomer on a fresh profile at 360 and
  1280: first-run card → sample → tour → term popovers → exit sample → Help glossary
  anchors. Green gate, commit, PROGRESS.
