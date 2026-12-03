# BillBari launch — Progress log

Each phase appends its section when it finishes. The next phase reads this first.
Never paste personal data (meter numbers, names, tokens, emails, TrxIDs) here.

| Phase | Status | Commit range | Date |
| --- | --- | --- | --- |
| L1 — Security & payments | done | `76802e5`..`f422dff` + docs | 2026-12-04 |
| L2 — Reliability around the PC bridge | todo | | |
| L3 — Publish basics, a11y & correctness | todo | | |
| L4 — Newcomer UX & navigation | todo | | |
| L5 — Full QA & launch checklist | todo | | |

Plan baseline: commit `c7215af` (= `origin/master`), branch `feat/launch`, 2026-12-03.

## Phase L1 — Security & payments (done 2026-12-04)

**Deviations from the plan:**
- TanStack Start 1.169 has `.validator`, not `.inputValidator`. Every server function uses
  `.validator(parseWith(zodSchema))` (`src/features/security/validation.ts`). `parseWith`
  throws the first issue's own bilingual message, so toasts never show zod JSON.
- `payments.status` already existed (`NOT NULL`, no default; old rows `'completed'`). The
  migration (`migrate()` in `server-db.ts`) adds `reviewed_at/reviewed_by/amount_expected`
  and runs `UPDATE … SET status='approved'` for any status outside pending|approved|rejected.
  `verified_at` stays `NOT NULL`, so a pending row stores its submit time there; approval
  overwrites it.
- `getGoogleAuthUrlFn` was removed: it built the Google URL without `state` and took
  `redirect_uri` from a client-supplied origin. The client now navigates to `/api/auth/google`.
- **Account-takeover fix (recorded as the plan asks):** when a verified Google sign-in matches
  an existing account only by email, the account is linked, its `password_hash` is set to
  NULL, **and all its sessions are deleted**. Otherwise a pre-registered attacker's open
  session would survive and, for an admin email, become an admin session. An email already
  linked to a different Google ID is refused (`?auth_error=account_conflict`).
- Password 8–128 applies to **register only**. Login accepts 1–128, so accounts made under
  the old 6-character rule still sign in.
- No BillBari support contact exists (the footer helpline is NESCO's 16603). The rejected
  notice tells the buyer to re-check the TrxID or contact us on the bKash number in the
  payment dialog. L4/L5 may want a real support channel.
- FAQ: the payment explanation was folded into the existing "free vs Pro" answer, because
  `tests/help.test.ts` pins six entries with one pricing link.
- Meter-lookup rate limit lives in `getMeterDataFn` (samples exempt) and the PDF route, not
  in `fetchNescoData`: the cron and daily pulse call that one and have no client IP.
- Approval and rejection only act on `pending`; a rejected payment can't later be approved
  (the buyer resubmits). A monthly approval for a lifetime user keeps `lifetime`.
- In Bangla, "Reject" was renamed প্রত্যাখ্যান: it was বাতিল, the same word as Cancel,
  which gave the confirm dialog two identical buttons (caught in the browser check).
- `.claude/launch.json` gained `billbari-dev-local-db` (port 3100): it blanks `TURSO_*`, sets
  a fake `BKASH_PERSONAL_NUMBER` and `ADMIN_EMAILS=l1-admin@example.test`. This session's
  environment does carry `TURSO_*`, so the plain `billbari-dev` config would write to production.
- Tests: `tests/helpers/start-mock.ts` makes mocked server functions run their validator
  (async, like the RPC). `tests/billbari.test.ts` and `tests/nesco-downloads.test.ts` now use
  `:memory:`. The first one used to insert `user_pay_*` users and payments into the local
  `data/billbari.db` on every run, and the second now rate-limits through the DB.

**Numbers:** tests 241 → 266 (new `tests/launch-l1.test.ts`); lint 0 errors, 65 warnings
(71 before); build green. `curl -I` on `vite preview`: nosniff, Referrer-Policy,
X-Frame-Options DENY and Permissions-Policy appear on `/` and on `/api/nesco/download`. A
`VERCEL=1` build's `.vercel/output/config.json` carries the same headers plus HSTS.

**Checked in the browser** (dev on port 3100, local SQLite; the dialog showed the fake bKash
number, and the test row was found in `data/billbari.db`):
- Register → submit a made-up TrxID → the dialog shows "যাচাই চলছে — সাধারণত ২৪ ঘণ্টার
  মধ্যে", the menu shows the pending badge, Pro stays locked, and `/admin` returns 404.
- An admin email on a password-only account → `/admin` 404.
- The same account with `google_id` set in the local DB → `/admin` lists the pending payment
  first → Approve (confirm dialog) → status approved, buyer `detective_monthly` active.
- Buyer login shows Pro immediately (no reload).
- Second TrxID → admin Reject → the buyer's menu shows "পেমেন্ট যাচাই হয়নি — যোগাযোগ করুন".
- The test accounts and their rows were deleted from the local DB afterwards.

**Not checked:** the real Google OAuth round trip (state cookie, `email_verified`, linking).
That is covered only by unit tests with a stubbed `fetch`. Also unchecked: live headers on
Vercel itself, and `/admin` at phone width. The table scrolls sideways and the Reject button
sits past the edge at 1024 px.

**For the next phase:**
- `rowToUser()`/`USER_COLUMNS` in `auth-server.ts` are the one source of the client `User`
  (now with `isAdmin`).
- `clientIp`, `isSecureRequest` and `rateLimit` live in `src/features/security/server-security.ts`.
- Any test that reaches `getDatabase()` must hoist `TURSO_DATABASE_URL=":memory:"`.
- `getMeterDataFn` throws the bilingual rate-limit message after 30 live lookups per 10 min per IP.
- The root route still has no `errorComponent` (L3); dev logged one uncaught
  `useMeter must be used within a MeterProvider` after an HMR update.

**For the user:** push `feat/launch` now (the free-Pro hole is live). Set these in Vercel
**before** the deploy:
- `ADMIN_EMAILS`: your Google email (comma-separated for more).
- `BKASH_PERSONAL_NUMBER`: without it, payments show as unavailable.
- Approve on `/admin` while signed in **with Google**.

---

<!-- Template for each phase:

## Phase LN — <name> (done YYYY-MM-DD)

**Deviations from the plan:** what changed and why.
**Numbers:** test count, lint warnings, Lighthouse scores, anything measured.
**Checked in the browser:** what, on which DB (must be local SQLite for writes).
**Not checked:** what was skipped and why.
**For the next phase:** facts the next phase needs.
**For the user:** env vars to set, things to push, decisions needed.

-->
