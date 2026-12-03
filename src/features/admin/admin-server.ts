import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { getDatabase } from "../db/server-db"
import { getCurrentUserFn } from "../auth/auth-server"
import { idSchema, parseWith } from "../security/validation"
import type { User } from "../auth/types"
import type { PaymentPlan, PaymentStatus } from "../payments/types"

export interface AdminPayment {
  id: string
  trxId: string
  planType: PaymentPlan["id"]
  amountBdt: number
  senderNumber: string
  userEmail: string
  status: PaymentStatus
  createdAt: string
  reviewedAt: string | null
}

const MONTH_MS = 30 * 24 * 60 * 60 * 1000

async function requireAdmin(): Promise<User> {
  const user = await getCurrentUserFn()
  // Same answer as a missing page, so the route's existence doesn't leak.
  if (!user?.isAdmin) throw new Error("Not found")
  return user
}

/** The subscription an approved payment gives, extending what the user already has. Lifetime never shrinks. */
export function extendSubscription(
  current: { tier: string | null; expiresAt: string | null },
  planType: PaymentPlan["id"],
  now: Date
): { tier: PaymentPlan["id"]; expiresAt: string | null } {
  if (planType === "lifetime" || current.tier === "lifetime") return { tier: "lifetime", expiresAt: null }
  const expiry = current.expiresAt ? new Date(current.expiresAt) : null
  const base = expiry && expiry > now ? expiry : now
  return { tier: "detective_monthly", expiresAt: new Date(base.getTime() + MONTH_MS).toISOString() }
}

/** Pending payments first, then the latest 100. Null for anyone who isn't an admin. */
export const listPaymentsFn = createServerFn({ method: "GET" }).handler(async (): Promise<AdminPayment[] | null> => {
  const user = await getCurrentUserFn()
  if (!user?.isAdmin) return null
  const db = await getDatabase()
  const res = await db.execute(`
    SELECT p.id, p.trx_id, p.plan_type, p.amount_bdt, p.sender_number, p.status, p.created_at, p.reviewed_at, u.email
    FROM payments p JOIN users u ON u.id = p.user_id
    WHERE p.status = 'pending' OR p.id IN (SELECT id FROM payments ORDER BY created_at DESC LIMIT 100)
    ORDER BY p.status = 'pending' DESC, p.created_at DESC
  `)
  return res.rows.map((r) => ({
    id: String(r.id),
    trxId: String(r.trx_id),
    planType: String(r.plan_type) as AdminPayment["planType"],
    amountBdt: Number(r.amount_bdt),
    senderNumber: r.sender_number ? String(r.sender_number) : "",
    userEmail: String(r.email),
    status: String(r.status) as PaymentStatus,
    createdAt: String(r.created_at),
    reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
  }))
})

const reviewInput = parseWith(z.object({ id: idSchema }))

/** Approves a pending payment and starts Pro in one write. Approving twice changes nothing. */
export const approvePaymentFn = createServerFn({ method: "POST" })
  .validator(reviewInput)
  .handler(async ({ data }): Promise<{ changed: boolean }> => {
    const admin = await requireAdmin()
    const db = await getDatabase()
    const found = await db.execute({
      sql: `
        SELECT p.plan_type, u.id AS user_id, u.subscription_tier, u.subscription_expires_at, u.subscription_started_at
        FROM payments p JOIN users u ON u.id = p.user_id
        WHERE p.id = ? AND p.status = 'pending'
      `,
      args: [data.id],
    })
    if (found.rows.length === 0) return { changed: false }
    const row = found.rows[0]

    const now = new Date()
    const nowIso = now.toISOString()
    const next = extendSubscription(
      {
        tier: row.subscription_tier ? String(row.subscription_tier) : null,
        expiresAt: row.subscription_expires_at ? String(row.subscription_expires_at) : null,
      },
      String(row.plan_type) as PaymentPlan["id"],
      now
    )
    // Both statements re-check 'pending', so a concurrent second approval updates nothing.
    const [, payment] = await db.batch(
      [
        {
          sql: `
            UPDATE users
            SET subscription_tier = ?, subscription_expires_at = ?, subscription_started_at = COALESCE(subscription_started_at, ?), updated_at = ?
            WHERE id = ? AND EXISTS (SELECT 1 FROM payments WHERE id = ? AND status = 'pending')
          `,
          args: [next.tier, next.expiresAt, nowIso, nowIso, String(row.user_id), data.id],
        },
        {
          sql: "UPDATE payments SET status = 'approved', reviewed_at = ?, reviewed_by = ?, verified_at = ? WHERE id = ? AND status = 'pending'",
          args: [nowIso, admin.email, nowIso, data.id],
        },
      ],
      "write"
    )
    return { changed: payment.rowsAffected > 0 }
  })

export const rejectPaymentFn = createServerFn({ method: "POST" })
  .validator(reviewInput)
  .handler(async ({ data }): Promise<{ changed: boolean }> => {
    const admin = await requireAdmin()
    const db = await getDatabase()
    const res = await db.execute({
      sql: "UPDATE payments SET status = 'rejected', reviewed_at = ?, reviewed_by = ? WHERE id = ? AND status = 'pending'",
      args: [new Date().toISOString(), admin.email, data.id],
    })
    return { changed: res.rowsAffected > 0 }
  })
