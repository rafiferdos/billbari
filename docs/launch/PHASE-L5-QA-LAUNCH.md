# Phase L5 — Full QA & launch checklist

> Read `docs/launch/MASTER-PLAN.md` (decisions, hazards, rules) first. Finish with the green gate
> `pnpm typecheck && pnpm test && pnpm lint && pnpm build`, a `PROGRESS.md` entry, and
> commits `feat(launch-l5): …`. Never push.

- [ ] **L5.1 Test pass** on local SQLite with throwaway accounts, deleted afterwards.
  Record each check in a QA table in PROGRESS.
  - Every route × {signed out, free, Pro, admin} × {bn, en} × {360, 768, 1280}.
  - All 9 themes × light/dark on `/` (sample).
  - Meter input edge cases: Bangla digits, dashes, labels, 7 and 12 digits.
  - Bridge offline (L2).
  - Rate limit hit.
  - Purchase → pending → approve/reject.
  - Google sign-in on the **production** URL is the user's job, listed in the
    checklist.
  - Print and CSV.
  - Keyboard-only run of the newcomer flow.
  - Screen reader smoke test (names on landmarks, buttons and dialogs).
  - No console errors or hydration warnings anywhere.
  - Pro leakage: search the locked page DOM text for the real values.
- [ ] **L5.2 Performance.** `pnpm build` and check the client bundle: only the active
  theme's fonts load, and no chart code loads on `/help`. Lighthouse mobile on 4 pages
  with throttling: LCP < 2.5 s, CLS < 0.1, TBT < 200 ms. Fix regressions; route-level
  lazy loading of Recharts if needed.
- [ ] **L5.3 Dependencies.** Pin the `latest` specs (`@tanstack/react-router`,
  `react-start`, devtools, eslint-config) to the versions currently in the lockfile.
  Run `pnpm audit --prod` and report high/critical issues to the user without
  auto-upgrading.
- [ ] **L5.4 CI.** Add `.github/workflows/ci.yml`: pnpm install → typecheck, test,
  lint, build on push/PR. It is a safety net (Vercel still deploys independently);
  tell the user they can enable "required checks" on GitHub.
- [ ] **L5.5 Env + docs.**
  - Rewrite `.env.example` with every variable actually read: `TURSO_*`, `GOOGLE_*`,
    `CRON_SECRET`, `BKASH_PERSONAL_NUMBER`, `ADMIN_EMAILS`, `NESCO_PORTAL_URL` and
    `NESCO_USE_BRIDGE`. Remove the unused `SESSION_SECRET`, `DATABASE_PATH` and `PORT`.
  - Update the README deploy section and the bridge section.
  - Update `docs/v2/PROGRESS.md` with a pointer to the 4 bridge commits and the fixed
    meter-number logging.
- [ ] **L5.6 Launch checklist** (write it to `docs/launch/LAUNCH-CHECKLIST.md`, for
  the user to do):
  1. Vercel env: `ADMIN_EMAILS`, `BKASH_PERSONAL_NUMBER`, `CRON_SECRET` (random 32+
     chars), `GOOGLE_REDIRECT_URI=https://billbari.vercel.app/api/auth/callback/google`,
     `TURSO_*`.
  2. Google Cloud console: the authorised redirect URI matches, and the OAuth consent
     screen is published (not "testing").
  3. Push `feat/launch` → merge to `master`.
  4. After deploy: run the smoke checks (`curl -I` headers, `/sitemap.xml`, a sample
     meter, one live meter, Google sign-in, a ৳20 test purchase → approve in `/admin`,
     Vercel cron listed in the dashboard).
  5. The PC bridge: keep the PC on and signed in at Bangladesh midnight for the cron.
     If live lookups fail, check `data/bridge.log` first.
  6. Optional cleanup: remove the old test rows from Turso (Phase 2 note). The real
     meter number remains in git history: decide whether to rewrite history.
- [ ] **L5.7 Final.** Run an independent review (`/code-review` or a fresh-context
  reviewer subagent) over `master..feat/launch`, fix real findings, green gate, final
  PROGRESS entry. Don't push.
