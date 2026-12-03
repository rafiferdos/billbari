import { createClient } from "@libsql/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { getDatabase, migrate } from "../src/features/db/server-db"
import { loginFn, registerFn } from "../src/features/auth/auth-server"
import { getMyPaymentsFn, verifyBkashTrxFn } from "../src/features/payments/bkash-server"
import { approvePaymentFn, extendSubscription, listPaymentsFn, rejectPaymentFn } from "../src/features/admin/admin-server"
import { getMeterDataFn } from "../src/features/nesco/nesco-server"
import { rateLimit } from "../src/features/security/server-security"
import { Route as callbackRoute } from "../src/routes/api/auth/callback/google"
import { Route as startRoute } from "../src/routes/api/auth/google"

const session = vi.hoisted(() => {
  process.env.TURSO_DATABASE_URL = ":memory:" // never touch a real database
  return { token: undefined as string | undefined }
})

vi.mock("@tanstack/react-start", () => import("./helpers/start-mock"))
vi.mock("@tanstack/react-start/server", () => ({
  getCookie: () => session.token,
  setCookie: () => {},
  deleteCookie: () => {},
  getRequest: () => new Request("http://localhost/"),
}))

const past = new Date(Date.now() - 86_400_000).toISOString()
const future = new Date(Date.now() + 86_400_000).toISOString()
const db = () => getDatabase()
const one = async (sql: string, args: (string | null)[] = []) => (await (await db()).execute({ sql, args })).rows[0]

async function addUser(id: string, opts: { googleId?: string; tier?: string; expires?: string | null; email?: string } = {}) {
  await (await db()).batch([
    {
      sql: "INSERT INTO users (id, email, name, google_id, subscription_tier, subscription_expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      args: [id, opts.email ?? `${id}@example.test`, id, opts.googleId ?? null, opts.tier ?? "free", opts.expires ?? null, past, past],
    },
    { sql: "INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)", args: [`token-${id}`, id, future, past] },
  ])
}
const as = (id: string | null) => {
  session.token = id ? `token-${id}` : undefined
}

beforeAll(async () => {
  await addUser("buyer")
  await addUser("admin", { googleId: "g-admin" })
  await addUser("fakeadmin", { email: "owner@example.test" }) // admin email, but a password account
  await addUser("lifer", { tier: "lifetime" })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("payments migration", () => {
  it("keeps old completed payments granted, adds review columns, and can run twice", async () => {
    const old = createClient({ url: ":memory:" })
    await old.executeMultiple(`
      CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT, name TEXT NOT NULL, google_id TEXT UNIQUE, avatar_url TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE payments (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'bkash', plan_type TEXT NOT NULL, amount_bdt REAL NOT NULL, sender_number TEXT, trx_id TEXT UNIQUE NOT NULL, status TEXT NOT NULL, verified_at TEXT NOT NULL, created_at TEXT NOT NULL);
      INSERT INTO payments VALUES ('p1', 'u1', 'bkash', 'lifetime', 100, '', 'OLDTRX0001', 'completed', 'x', 'x');
    `)
    await migrate(old)
    await migrate(old)
    const row = (await old.execute("SELECT status, reviewed_at, reviewed_by, amount_expected FROM payments")).rows[0]
    expect(row).toMatchObject({ status: "approved", reviewed_at: null, reviewed_by: null, amount_expected: null })
    expect((await old.execute("SELECT COUNT(*) AS n FROM rate_limits")).rows[0].n).toBe(0)
  })
})

describe("submitting a bKash payment", () => {
  const submit = (trxId: string, planType = "lifetime") => verifyBkashTrxFn({ data: { planType, trxId } } as never)

  it("refuses when no bKash number is configured", async () => {
    vi.stubEnv("BKASH_PERSONAL_NUMBER", "")
    as("buyer")
    await expect(submit("NOPAYNUM01")).rejects.toThrow("Payments are temporarily unavailable")
  })

  it("rejects an unknown plan and a malformed TrxID before touching the database", async () => {
    vi.stubEnv("BKASH_PERSONAL_NUMBER", "01700000000")
    as("buyer")
    await expect(submit("GOODTRX001", "forever_free")).rejects.toThrow("Unknown plan")
    await expect(submit("SHORT")).rejects.toThrow("8 to 14")
    await expect(submit("BAD-TRX-0001")).rejects.toThrow("8 to 14")
  })

  it("asks a signed-out buyer to sign in", async () => {
    vi.stubEnv("BKASH_PERSONAL_NUMBER", "01700000000")
    as(null)
    await expect(submit("SIGNEDOUT1")).rejects.toThrow("লগইন")
  })

  it("records a made-up TrxID as pending, priced by the plan, without granting Pro", async () => {
    vi.stubEnv("BKASH_PERSONAL_NUMBER", "01700000000")
    as("buyer")
    expect(await submit("madeup0001")).toEqual({ status: "pending" })
    expect(await one("SELECT status, amount_bdt, amount_expected FROM payments WHERE trx_id = 'MADEUP0001'")).toMatchObject({
      status: "pending",
      amount_bdt: 100,
      amount_expected: 100,
    })
    expect((await one("SELECT subscription_tier FROM users WHERE id = 'buyer'")).subscription_tier).toBe("free")
    expect(await getMyPaymentsFn()).toMatchObject([{ status: "pending", planType: "lifetime" }])
  })

  it("rejects a TrxID that was already used, and a fourth pending payment", async () => {
    vi.stubEnv("BKASH_PERSONAL_NUMBER", "01700000000")
    as("buyer")
    await expect(submit("MADEUP0001")).rejects.toThrow("already been used")
    await submit("MADEUP0002", "detective_monthly")
    await submit("MADEUP0003")
    await expect(submit("MADEUP0004")).rejects.toThrow("still being verified")
  })
})

describe("reviewing payments", () => {
  const paymentId = async (trx: string) => String((await one("SELECT id FROM payments WHERE trx_id = ?", [trx])).id)

  it("is only for a Google-verified account listed in ADMIN_EMAILS", async () => {
    vi.stubEnv("ADMIN_EMAILS", " Someone@x.test , ADMIN@example.test,owner@example.test")
    const id = await paymentId("MADEUP0001")
    for (const user of ["buyer", "fakeadmin", null]) {
      as(user)
      expect(await listPaymentsFn()).toBeNull()
      await expect(approvePaymentFn({ data: { id } })).rejects.toThrow("Not found")
      await expect(rejectPaymentFn({ data: { id } })).rejects.toThrow("Not found")
    }
    vi.stubEnv("ADMIN_EMAILS", "")
    as("admin")
    expect(await listPaymentsFn()).toBeNull()
    expect((await one("SELECT status FROM payments WHERE id = ?", [id])).status).toBe("pending")
  })

  it("lists pending payments first with the buyer's email", async () => {
    vi.stubEnv("ADMIN_EMAILS", "admin@example.test")
    as("admin")
    const list = await listPaymentsFn()
    expect(list?.slice(0, 3).map((p) => p.status)).toEqual(["pending", "pending", "pending"])
    expect(list?.[0].userEmail).toBe("buyer@example.test")
  })

  it("approves in one write, starting Pro, and a second approval changes nothing", async () => {
    vi.stubEnv("ADMIN_EMAILS", "admin@example.test")
    as("admin")
    const id = await paymentId("MADEUP0002") // monthly
    expect(await approvePaymentFn({ data: { id } })).toEqual({ changed: true })
    const user = await one("SELECT subscription_tier, subscription_expires_at FROM users WHERE id = 'buyer'")
    expect(user.subscription_tier).toBe("detective_monthly")
    expect(await one("SELECT status, reviewed_by FROM payments WHERE id = ?", [id])).toMatchObject({
      status: "approved",
      reviewed_by: "admin@example.test",
    })

    expect(await approvePaymentFn({ data: { id } })).toEqual({ changed: false })
    expect((await one("SELECT subscription_expires_at FROM users WHERE id = 'buyer'")).subscription_expires_at).toBe(
      user.subscription_expires_at
    )
    as("buyer")
    expect((await loginOrCurrent()).isPremium).toBe(true)
  })

  it("rejects once; a rejected payment can't then be approved", async () => {
    vi.stubEnv("ADMIN_EMAILS", "admin@example.test")
    as("admin")
    const id = await paymentId("MADEUP0003")
    expect(await rejectPaymentFn({ data: { id } })).toEqual({ changed: true })
    expect(await rejectPaymentFn({ data: { id } })).toEqual({ changed: false })
    expect(await approvePaymentFn({ data: { id } })).toEqual({ changed: false })
    expect((await one("SELECT subscription_tier FROM users WHERE id = 'buyer'")).subscription_tier).toBe("detective_monthly")
  })

  it("extends a running month, starts a lapsed one from now, and never shrinks lifetime", () => {
    const now = new Date("2026-12-01T00:00:00.000Z")
    expect(extendSubscription({ tier: "detective_monthly", expiresAt: "2026-12-11T00:00:00.000Z" }, "detective_monthly", now)).toEqual({
      tier: "detective_monthly",
      expiresAt: "2027-01-10T00:00:00.000Z",
    })
    expect(extendSubscription({ tier: "detective_monthly", expiresAt: "2026-11-01T00:00:00.000Z" }, "detective_monthly", now)).toEqual({
      tier: "detective_monthly",
      expiresAt: "2026-12-31T00:00:00.000Z",
    })
    expect(extendSubscription({ tier: "lifetime", expiresAt: null }, "detective_monthly", now)).toEqual({ tier: "lifetime", expiresAt: null })
    expect(extendSubscription({ tier: "free", expiresAt: null }, "lifetime", now)).toEqual({ tier: "lifetime", expiresAt: null })
  })
})

// getCurrentUserFn through the public login-free path: the session cookie under test control.
async function loginOrCurrent() {
  const { getCurrentUserFn } = await import("../src/features/auth/auth-server")
  return (await getCurrentUserFn())!
}

describe("password sign-in", () => {
  it("registers with 8+ characters only, and returns the full user shape", async () => {
    await expect(registerFn({ data: { name: "New", email: "new@example.test", password: "short1" } })).rejects.toThrow("8 to 128")
    const res = await registerFn({ data: { name: " New ", email: " NEW@example.test ", password: "longenough" } })
    expect(res.user).toMatchObject({ email: "new@example.test", name: "New", isPremium: false, subscriptionTier: "free", isAdmin: false })
  })

  it("lets an older 6-character password log in, and reports Pro straight away", async () => {
    const { default: crypto } = await import("node:crypto")
    const salt = "00112233445566778899aabbccddeeff"
    const hash = `${salt}:${crypto.scryptSync("abc123", salt, 64).toString("hex")}`
    await (await db()).execute({
      sql: "UPDATE users SET password_hash = ?, email = 'lifer@example.test' WHERE id = 'lifer'",
      args: [hash],
    })
    const res = await loginFn({ data: { email: "lifer@example.test", password: "abc123" } })
    expect(res.user).toMatchObject({ isPremium: true, subscriptionTier: "lifetime", tierNameBangla: "প্রিমিয়াম আনলিমিটেড" })
    expect((await loginFn({ data: { email: "lifer@example.test", password: "wrong" } })).success).toBe(false)
  })
})

describe("meter lookup input", () => {
  it.each(["1234567", "123456789012", "12a"])("refuses %s before reaching NESCO", async (meterNumber) => {
    await expect(getMeterDataFn({ data: { meterNumber } })).rejects.toThrow("8 to 11")
  })
})

describe("rate limiter", () => {
  it("allows max calls per window, names the wait, then resets", async () => {
    const t0 = 1_000_000_000_000
    for (let i = 0; i < 3; i++) expect(await rateLimit("test:a", 3, 600_000, t0 + i)).toEqual({ ok: true })
    const blocked = await rateLimit("test:a", 3, 600_000, t0 + 60_000)
    expect(blocked).toMatchObject({ ok: false, retryAfterMinutes: 9 })
    expect(blocked.ok === false && blocked.message).toContain("Try again in 9 minutes")
    expect(await rateLimit("test:b", 3, 600_000, t0 + 60_000)).toEqual({ ok: true }) // keys are separate
    expect(await rateLimit("test:a", 3, 600_000, t0 + 600_000)).toEqual({ ok: true })
  })

  it("stops the 11th sign-in attempt for one address", async () => {
    for (let i = 0; i < 10; i++) await loginFn({ data: { email: "victim@example.test", password: "guess" } })
    expect((await loginFn({ data: { email: "victim@example.test", password: "guess" } })).error).toContain("Too many requests")
  })
})

describe("Google sign-in", () => {
  type Handler = (c: { request: Request }) => Promise<Response>
  const callback = (query: string, cookie?: string) =>
    (callbackRoute.options.server!.handlers as Record<string, Handler>).GET({
      request: new Request(`http://localhost/api/auth/callback/google?${query}`, { headers: cookie ? { cookie } : {} }),
    })
  const googleSays = (profile: object) => {
    const fetchMock = vi.fn(async (url: string) =>
      Response.json(String(url).includes("token") ? { access_token: "at" } : profile)
    )
    vi.stubGlobal("fetch", fetchMock)
    return fetchMock
  }
  const configure = () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "cid")
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret")
  }

  it("starts with a random state, in a cookie and in Google's URL", async () => {
    configure()
    const res = await (startRoute.options.server!.handlers as Record<string, Handler>).GET({
      request: new Request("http://localhost/api/auth/google"),
    })
    const state = new URL(res.headers.get("location")!).searchParams.get("state")
    expect(state).toMatch(/^[0-9a-f]{48}$/)
    expect(res.headers.get("set-cookie")).toContain(`billbari_oauth_state=${state}; Path=/api/auth; HttpOnly; SameSite=Lax`)
  })

  it.each([
    ["no cookie", "state=abc&code=c", undefined],
    ["a different state", "state=abd&code=c", "billbari_oauth_state=abc"],
    ["no state", "code=c", "billbari_oauth_state=abc"],
  ])("rejects a callback with %s without calling Google", async (_, query, cookie) => {
    configure()
    const fetchMock = googleSays({})
    const res = await callback(query, cookie)
    expect(res.headers.get("location")).toBe("/?auth_error=state")
    expect(res.headers.get("set-cookie")).toContain("billbari_oauth_state=; Path=/api/auth")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("refuses an unverified Google email", async () => {
    configure()
    googleSays({ sub: "g-x", email: "buyer@example.test", email_verified: false })
    const res = await callback("state=abc&code=c", "billbari_oauth_state=abc")
    expect(res.headers.get("location")).toBe("/?auth_error=email_unverified")
    expect((await one("SELECT google_id FROM users WHERE id = 'buyer'")).google_id).toBeNull()
  })

  it("links a password account to its verified owner, removing the password and old sessions", async () => {
    configure()
    await (await db()).execute("UPDATE users SET password_hash = 'salt:key' WHERE id = 'buyer'")
    googleSays({ sub: "g-buyer", email: "Buyer@example.test", email_verified: true, name: "Real Buyer" })
    const res = await callback("state=abc&code=c", "billbari_oauth_state=abc")
    expect(res.headers.get("location")).toBe("/?auth_success=google")
    expect(res.headers.get("set-cookie")).toMatch(/billbari_oauth_state=;.*billbari_session=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Lax/)
    expect(await one("SELECT google_id, password_hash FROM users WHERE id = 'buyer'")).toMatchObject({
      google_id: "g-buyer",
      password_hash: null,
    })
    // the pre-existing session is gone; only the one just issued remains
    expect((await one("SELECT COUNT(*) AS n FROM sessions WHERE user_id = 'buyer'")).n).toBe(1)
    expect(await one("SELECT token FROM sessions WHERE token = 'token-buyer'")).toBeUndefined()
  })

  it("won't attach an email already linked to another Google account", async () => {
    configure()
    googleSays({ sub: "g-someone-else", email: "admin@example.test", email_verified: true })
    const res = await callback("state=abc&code=c", "billbari_oauth_state=abc")
    expect(res.headers.get("location")).toBe("/?auth_error=account_conflict")
  })
})
