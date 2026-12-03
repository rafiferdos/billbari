# BillBari — Launch readiness master plan

> **For agentic workers:** read this whole file once, then `PROGRESS.md`, then the
> phase file you were asked to run (`docs/launch/PHASE-LN-*.md`). Execute it task by
> task, ticking `- [ ]` boxes in the phase file as you go. Never start a phase whose
> predecessor is not marked done in `PROGRESS.md` (L1 has no prerequisite).
> Written 2026-12-03 against commit `c7215af`.

| Phase | File |
| --- | --- |
| L1 — Security & payments (URGENT) | `PHASE-L1-SECURITY-PAYMENTS.md` |
| L2 — Reliability around the PC bridge | `PHASE-L2-BRIDGE-RELIABILITY.md` |
| L3 — Publish basics, a11y & correctness | `PHASE-L3-PUBLISH-A11Y.md` |
| L4 — Newcomer UX & navigation | `PHASE-L4-NEWCOMER-UX.md` |
| L5 — Full QA & launch checklist | `PHASE-L5-QA-LAUNCH.md` |


## Context

BillBari v2 (docs/v2, phases 1–5) is finished and already deployed: `origin/master`
= `c7215af` → billbari.vercel.app (Vercel Git integration, every push to `master`
deploys production; there is no CI). The user wants to publicise the site and asked for:
a thorough test of everything, fixes so publishing goes smoothly, and features that
help newcomers navigate and understand the site.

A read-only audit on 2026-12-03 found one live critical hole and a list of launch blockers:

- **CRITICAL, live now:** `verifyBkashTrxFn` (`src/features/payments/bkash-server.ts`)
  grants Pro for any unused 8–14 character transaction ID. It makes no bKash call, checks
  no amount, does not validate `planType` ("lifetime" for free), and writes the
  payment and the user update as two separate non-atomic writes.
- Auth: Google OAuth has no `state` (login CSRF). The callback links accounts by email
  without checking `email_verified`, so someone can pre-register a victim's email and
  take over the account. The password-login cookie has no `Secure` flag. Login and meter
  lookup have no rate limit, and validators pass input straight through even though zod
  is installed.
- Reliability: every live lookup goes through the bridge on the user's PC. When the
  tunnel dies, users wait through 25 s timeouts for up to 15 min. The
  `cached_meter_data` table exists but is unused. PDF failures show raw JSON. The
  `autoDailyPulse` feature is sold as Pro, but nothing schedules
  `/api/cron/daily-pulse`, its loop cannot finish more than a few meters in 60 s, and
  it stores an invented daily cost of 48.5.
- Publish basics: no error boundary, and the 404 page has no link home. `<html lang>`
  stays `bn` for returning English users. `manifest.json` is still the TanStack
  template and points to icons that don't exist. The favicon isn't linked. There are
  no OG or canonical tags, no sitemap, no skip link, and focus doesn't move on route
  change. Some screen-reader strings are English-only and auth toasts are Bangla-only.
  Success and warning colours are only tested at 3:1 but are used as small text.
  Login and register responses omit `isPremium`. `parseNescoDate` reads `DD-MM`
  month-first. No test checks that bn and en have the same keys.
- Newcomer UX: nothing explains the terms (slab, lifeline, demand charge, PFC, VAT,
  rebate, runway). There is no first-run guidance. The demo banner says "টেস্ট রেফারেন্স
  ডেটা" (jargon), has no "leave sample" button, and keeps Pro locked. Recent-search
  chips show unmasked meter numbers and cannot be removed. Saved meters cannot be
  renamed, and "save current" only appears when the list is empty.

## Decisions the user made (2026-12-03): binding, do not re-ask

1. **Bridge:** keep the bridge on the user's PC. Make the site handle its downtime
   well: fast offline detection, a cached fallback, a status banner. No VPS.
2. **Domain:** `https://billbari.vercel.app`, used as the canonical/OG/sitemap base.
   Put it in one constant so a future custom domain is a one-line change.
3. **Scope:** launch-ready fixes plus newcomer UX. At most one new theme. No
   multi-meter compare, no push notifications, no broad redesign.
4. **Pro is live:** bKash payments are verified by **manual approval**. The buyer
   submits a TrxID and the payment becomes `pending`. The owner approves or rejects
   it on `/admin`, which is gated by the `ADMIN_EMAILS` env var on the server, and Pro
   starts on approval. `autoDailyPulse` must really work, or else the executor asks
   the user before removing it from the matrix.
5. **Existing Pro users stay as they are.** Existing payment rows are migrated as
   `approved`, and no one is revoked.

## Hazards (state these in the repo master doc, in bold)

- **Never check out local `master`** (4 commits behind, without the bridge) or
  `test/nesco-bom1`. The bridge scheduled task runs from this folder, so a checkout of
  either breaks the next bridge start. Work on a new branch `feat/launch` cut from
  `feat/v2-redesign` (= `origin/master` = `c7215af`).
- **Never push.** Pushing to `master` deploys production. Exception: when L1 is green,
  tell the user to push it right away, because the free-Pro hole is live.
- **Never push `refs/backup/pre-scramble`** (`--mirror` is forbidden). Never read or
  commit `data/bridge-key.pem`, `data/*.db` or `data/bridge.log` content.
- **The dev server talks to the REMOTE Turso DB.** Before any browser test that creates
  accounts, payments, snapshots or approvals, start dev with `TURSO_DATABASE_URL` and
  `TURSO_AUTH_TOKEN` blanked so it uses local SQLite (`./data/billbari.db`, or better a
  temp copy). Never create test rows in production.
- **No new runtime dependencies** without asking. Rate limiting uses the existing DB.
  The tour is built from existing Popover/Dialog/Sheet components. Browser QA uses the
  built-in browser or Playwright MCP, not a new devDependency. `zod` is already installed.
- **Strict CSP would break first paint:** the theme init script and `<style id="bb-themes">`
  are inline. Ship only the basic headers. CSP may be added `Report-Only` at most.

## Project rules (from CLAUDE.md / docs/v2/MASTER-PLAN.md §7; still apply)

pnpm; TanStack Start; Tailwind v4; shadcn `base-rhea` (Base UI). Never add
`@radix-ui/*` or `vaul`. No raw HTML controls (`pnpm check:controls`); no palette, hex
or fixed shadows (`pnpm check:tokens`). Every string is in `bn` and `en` in
`src/features/i18n/translations.ts`. NESCO parity features stay free. Locked Pro
content never renders real values. No personal data in commits. Commit format
`feat(launch-lN): …` / `fix(launch-lN): …`. Each phase ends with `pnpm typecheck && pnpm
test && pnpm lint && pnpm build` green and a `docs/launch/PROGRESS.md` entry. If the
code differs from this plan, do the closest correct thing and record the deviation.


---

## Verification (whole plan)

- Gate per phase: `pnpm typecheck && pnpm test && pnpm lint && pnpm build`.
- Browser checks use `.claude/launch.json` dev server with **`TURSO_*` blanked**.
- L1 done = a made-up TrxID no longer grants Pro (test plus browser), and an admin
  approval does.
- L2 done = with the bridge unreachable, a lookup fails in < 1 s or serves the cache
  with a clear banner.
- L3 done = Lighthouse A11y/BP 100, SEO ≥ 95, valid manifest, OG preview renders.
- L4 done = a fresh-profile newcomer can reach the sample, the tour, a term
  explanation and the glossary without help.
- L5 done = QA table complete, LAUNCH-CHECKLIST written, independent review clean.
