# Phase L2 — Reliability around the PC bridge

> Read `docs/launch/MASTER-PLAN.md` (decisions, hazards, rules) first. Finish with the green gate
> `pnpm typecheck && pnpm test && pnpm lint && pnpm build`, a `PROGRESS.md` entry, and
> commits `feat(launch-l2): …`. Never push.

Files: `src/features/nesco/nesco-session.ts`, `nesco-service.ts`, `source-badge.tsx`,
`src/features/meter/meter-context.tsx`, `src/routes/api/nesco/download.ts`,
`src/routes/api/cron/daily-pulse.ts`, `server-db.ts`, new `vercel.json` (crons only).

- [ ] **L2.1 Fast offline.** When a tunnel call fails (network error, DNS, 5xx,
  timeout), mark the bridge row `down_until = now + 3 min`. While it is down, `send()`
  fails at once with `BRIDGE_OFFLINE`, with no 25 s wait. A fresh registration clears
  it. Also lower the per-request timeout to ~15 s if the real ~300 KB page still fits
  (check `data/bridge.log` timings, not the dummy number).
- [ ] **L2.2 Cached fallback.**
  - On every successful live fetch, upsert the parsed result into
    `cached_meter_data` (meter, json, fetched_at).
  - When a live fetch fails with a network/bridge error, return the cached result with
    `source:'cached'` and `fetchedAt`. `SourceBanner` then shows "NESCO is unreachable
    right now; showing data from <time>" with a Retry button.
  - Don't cache sample meters. Customer data in cache is the same data NESCO shows to
    anyone with the number. Keep it server-side, and never in logs.
- [ ] **L2.3 Status banner.** Add `getBridgeStatusFn` (cheap DB read: online, offline or
  unknown). If it is offline, landing and dashboard show a dismissible warning:
  "লাইভ ডেটা সাময়িকভাবে বন্ধ — নমুনা বা আগের ডেটা দেখুন" / "Live data is temporarily
  unavailable — try the sample or cached data". Strings go in translations.
- [ ] **L2.4 PDF failures** in `/api/nesco/download` return a small bilingual HTML page
  (status 502/404/429) with a "back to BillBari" link, not raw JSON.
- [ ] **L2.5 Cron that works (decision 4).**
  - Add `vercel.json` with `{"crons":[{"path":"/api/cron/daily-pulse","schedule":"0 18 * * *"}]}`
    (00:00 Asia/Dhaka). Vercel sends `Authorization: Bearer $CRON_SECRET`, which
    the route already accepts. Remove the `?secret=` query option, because it leaks
    into logs.
  - Use a constant-time compare.
  - Rewrite the loop:
    - Pro users' meters only, ordered by `last_pulse_at ASC`.
    - Concurrency 3, a 50 s time budget, then stop.
    - Persist `last_pulse_at` per meter, so the next nights continue where this one
      stopped.
    - If the bridge is offline, exit early with 200 `{skipped:'bridge_offline'}`.
  - Remove the invented 48.5 daily cost: when there is no earlier snapshot, store
    `null` and show "—".
  - Check what the user's Vercel plan allows (Hobby: daily crons only). If more Pro
    meters exist than one run can cover (measure it), **ask the user** before changing
    the promise.
  - Update the FAQ text ("can" → "does, nightly").
- [ ] **L2.6 Error copy.** In `meter-context`, store an error **code**, not the
  translated message, so `MeterError` re-renders in the current language and its dead
  403/502 mapping works. Codes: `invalid`, `not_found`, `bridge_offline`,
  `rate_limited`, `timeout`, `unknown`.
- [ ] **L2.7 `?meter=` URL param.** It contradicts master-plan §4 (meter numbers in
  URLs leak name and address). Keep reading it so old links work, then immediately
  `router.navigate({ search: {} , replace: true })` to strip it. Record this.
- [ ] **L2.8 Tests + verify.** Offline short-circuit, cache fallback, cron batching
  with fake time, error codes. Browser: stop the bridge locally, or set
  `NESCO_USE_BRIDGE` to an unreachable URL in local dev → banner, cached data, instant
  failure. Green gate, commit, PROGRESS.
