# Phase L1 — Security & payments (URGENT; user pushes as soon as green)

> Read `docs/launch/MASTER-PLAN.md` (decisions, hazards, rules) first. Finish with the green gate
> `pnpm typecheck && pnpm test && pnpm lint && pnpm build`, a `PROGRESS.md` entry, and
> commits `feat(launch-l1): …`. Never push.

Files: `src/features/payments/bkash-server.ts`, `src/features/payments/*` (dialog),
`src/features/db/server-db.ts`, `src/features/auth/auth-server.ts`,
`src/routes/api/auth/google.ts`, `src/routes/api/auth/callback/google.ts`,
`src/features/nesco/nesco-service.ts` (fetchNescoData), `src/routes/api/nesco/download.ts`,
new `src/routes/admin.tsx`, new `src/features/admin/*`, `vite.config.ts` (headers), tests.

- [x] **L1.1 Payment schema.** **This task explicitly authorises a schema change.** Use
  the existing `ALTER` migration pattern in `server-db.ts` to add `status TEXT NOT NULL
  DEFAULT 'approved'` (values `pending|approved|rejected`), `reviewed_at`,
  `reviewed_by` and `amount_expected` to the payments table. Existing rows become
  `approved` (decision 5). Make the migration idempotent and test it on an in-memory DB.
- [x] **L1.2 Verify flow → pending.** Rewrite `verifyBkashTrxFn`:
  - zod-validate `planType ∈ PAYMENT_PLANS` and `trxId` (/^[A-Z0-9]{8,14}$/i,
    uppercased).
  - Require a signed-in user.
  - Insert the payment as `pending` with the plan's price. Do **not** touch the user's
    tier.
  - Reject a duplicate TrxID. Limit each user to 3 pending payments.
  - Return `{status:'pending'}`.
  - Remove the hard-coded bKash fallback number in the server and the dialog. If
    `BKASH_PERSONAL_NUMBER` is unset, the dialog shows "payments temporarily
    unavailable" and the server refuses.
- [x] **L1.3 Approve/reject (server).** `approvePaymentFn` and `rejectPaymentFn`:
  - Require `isAdmin(user)`, which means the email is in comma-separated
    `ADMIN_EMAILS` (case-insensitive) **and** the account is a Google account (verified
    email).
  - Approval runs in one `db.batch([...], 'write')` or transaction: update the payment
    status and extend `subscription_tier/expires_at`, the same expiry maths the old
    code used.
  - Both are idempotent: re-approving does nothing.
  - Add `listPaymentsFn` (admin only): pending first, then the last 100.
- [x] **L1.4 `/admin` page.**
  - Server-gated: non-admins get the 404 component, so the route's existence doesn't leak.
  - Shows a table/list of payments (TrxID, plan, amount, user email, created, status)
    with Approve and Reject buttons, each behind a confirm dialog.
  - Not in `NAV_ITEMS`. Add an "Admin" item to `AccountMenu` only when `isAdmin`.
  - Strings go in translations.
- [x] **L1.5 Buyer UX.**
  - After submitting, the payment dialog shows a pending state: "যাচাই চলছে — সাধারণত
    ২৪ ঘণ্টার মধ্যে" / "Verifying — usually within 24 hours". The account menu shows a
    "Payment pending" badge.
  - On reject, the menu shows "Payment not verified — contact support" with the
    footer helpline/contact.
  - Add a `getMyPaymentsFn`.
  - Update the FAQ entry on payment.
- [x] **L1.6 `isPremium` on login/register.** Return the same user shape as
  `getCurrentUserFn`, so Pro doesn't look free until reload.
- [x] **L1.7 OAuth hardening.**
  - `/api/auth/google`: generate a random `state`, store it in a short-lived HttpOnly
    `Secure` `SameSite=Lax` cookie, and send it.
  - Callback: reject (redirect `/?auth_error=state`) when it doesn't match, then clear
    the cookie.
  - In the callback, require `email_verified === true` from Google's profile.
  - When an existing account matches only by email and has a password but no
    `google_id`: link it, **and null the password hash** (account-takeover fix), and
    record this in PROGRESS.
- [x] **L1.8 Cookies.** Set `Secure` on every session cookie when `process.env.VERCEL`
  or the request is https (password login included). Keep HttpOnly and Lax.
- [x] **L1.9 Validation.** Give every `createServerFn` a zod `.inputValidator`. Meter
  number: digits only, **8–11** after `normalizeMeterInput` (also fix
  `fetchNescoData`'s missing upper bound). Email, password length 8–128, names ≤ 80,
  alias ≤ 40.
- [x] **L1.10 Rate limits (DB-backed, no new deps).**
  - Add a `rate_limits(key TEXT PRIMARY KEY, count INT, window_start INT)` table and a
    `rateLimit(key, max, windowMs)` helper with one upsert per call.
  - Limits: login/register 10 per 15 min per IP+email; meter lookup (non-sample) 30 per
    10 min per IP; PDF proxy 20 per 10 min per IP; payment submit 5 per hour per user.
  - IP comes from `x-forwarded-for` (first entry), or `x-real-ip`.
  - Over the limit, return a bilingual "too many requests, try again in N minutes".
  - These limits also protect the user's home connection, which carries every live
    request. Unit-test the helper.
- [x] **L1.11 Security headers.**
  - Set `X-Content-Type-Options: nosniff`, `Referrer-Policy:
    strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy:
    camera=(), microphone=(), geolocation=()`, and HSTS on Vercel.
  - Use Nitro `routeRules` in `vite.config.ts`, or a server middleware if routeRules
    doesn't apply to SSR responses. Verify with `curl -I` on `pnpm preview`.
  - No enforcing CSP.
- [x] **L1.12 Tests.** bkash (pending, duplicate, bad plan, unset number), approve
  atomic + idempotent + admin-only, OAuth state mismatch, email_verified false, takeover
  link nulls the password, rate limiter, login returns isPremium.
- [x] **L1.13 Verify + commit.** Green gate. Browser check on **local SQLite**: buy →
  pending → admin approve → Pro unlocks; reject path. Update PROGRESS. Then tell the
  user: "L1 is ready; push it now, and set `ADMIN_EMAILS` and `BKASH_PERSONAL_NUMBER` in
  Vercel first."
