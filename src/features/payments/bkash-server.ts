import { createServerFn } from "@tanstack/react-start"
import crypto from "node:crypto"
import { z } from "zod"
import { getDatabase } from "../db/server-db"
import { getCurrentUserFn } from "../auth/auth-server"
import { rateLimit } from "../security/server-security"
import { parseWith } from "../security/validation"
import { PAYMENT_PLANS, type PaymentPlan, type PaymentStatus } from "./types"

/** Payments wait for the owner's manual approval; a buyer may not pile up more than this. */
const MAX_PENDING = 3

export interface PaymentConfig {
  /** null when BKASH_PERSONAL_NUMBER is unset: the dialog then says payments are unavailable. */
  bkashNumber: string | null
  plans: PaymentPlan[]
}

export interface MyPayment {
  id: string
  planType: PaymentPlan["id"]
  amountBdt: number
  status: PaymentStatus
  createdAt: string
}

const bkashNumber = () => process.env.BKASH_PERSONAL_NUMBER?.trim() || null

export const getPaymentConfigFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<PaymentConfig> => ({ bkashNumber: bkashNumber(), plans: PAYMENT_PLANS })
)

const PLAN_IDS = PAYMENT_PLANS.map((p) => p.id) as [PaymentPlan["id"], ...PaymentPlan["id"][]]

export const submitPaymentSchema = z.object({
  planType: z.enum(PLAN_IDS, { error: "অজানা প্ল্যান। / Unknown plan." }),
  trxId: z
    .string()
    .trim()
    .regex(
      /^[A-Z0-9]{8,14}$/i,
      "বিকাশের Transaction ID ৮ থেকে ১৪ অক্ষরের, যেমন BL57A1X9K2। / A bKash Transaction ID has 8 to 14 letters and digits, like BL57A1X9K2."
    )
    .transform((t) => t.toUpperCase()),
  senderNumber: z.string().trim().max(20).optional(),
})

/** Records the buyer's TrxID as a pending payment. Pro starts only when the owner approves it on /admin. */
export const verifyBkashTrxFn = createServerFn({ method: "POST" })
  .validator(parseWith(submitPaymentSchema))
  .handler(async ({ data }): Promise<{ status: "pending" }> => {
    const { planType, trxId, senderNumber } = data

    if (!bkashNumber()) {
      throw new Error("পেমেন্ট সাময়িকভাবে বন্ধ আছে। / Payments are temporarily unavailable.")
    }

    const user = await getCurrentUserFn()
    if (!user) {
      throw new Error("সাবস্ক্রিপশন চালু করতে অনুগ্রহ করে প্রথমে আপনার বিলবাড়ি একাউন্টে লগইন করুন।")
    }

    const limit = await rateLimit(`payment:${user.id}`, 5, 60 * 60_000)
    if (!limit.ok) throw new Error(limit.message)

    const db = await getDatabase()
    const pending = await db.execute({
      sql: "SELECT COUNT(*) AS n FROM payments WHERE user_id = ? AND status = 'pending'",
      args: [user.id],
    })
    if (Number(pending.rows[0].n) >= MAX_PENDING) {
      throw new Error(
        "আপনার আগের পেমেন্টগুলো যাচাই চলছে। সেগুলো শেষ হলে আবার চেষ্টা করুন। / Your earlier payments are still being verified. Try again once they are done."
      )
    }

    const price = PAYMENT_PLANS.find((p) => p.id === planType)!.priceBdt
    const now = new Date().toISOString()
    try {
      // verified_at is NOT NULL in the old schema; for a pending row it holds the submit time until review.
      await db.execute({
        sql: `
          INSERT INTO payments (id, user_id, provider, plan_type, amount_bdt, amount_expected, sender_number, trx_id, status, verified_at, created_at)
          VALUES (?, ?, 'bkash', ?, ?, ?, ?, ?, 'pending', ?, ?)
        `,
        args: [crypto.randomUUID(), user.id, planType, price, price, senderNumber || "", trxId, now, now],
      })
    } catch (err) {
      if (String(err).includes("UNIQUE")) {
        throw new Error(
          "এই Transaction ID (TrxID) ইতিপূর্বে ব্যবহার করা হয়েছে! অনুগ্রহ করে আপনার নতুন লেনদেনের সঠিক ট্রানজেকশন আইডি দিন। / This Transaction ID has already been used."
        )
      }
      console.error("Payment insert failed:", err instanceof Error ? err.message : err)
      throw new Error("পেমেন্ট জমা দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন। / Could not submit the payment. Please try again.")
    }
    return { status: "pending" }
  })

/** The signed-in buyer's recent payments, so the menu can show pending or rejected ones. */
export const getMyPaymentsFn = createServerFn({ method: "GET" }).handler(async (): Promise<MyPayment[]> => {
  const user = await getCurrentUserFn()
  if (!user) return []
  const db = await getDatabase()
  const res = await db.execute({
    sql: "SELECT id, plan_type, amount_bdt, status, created_at FROM payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 10",
    args: [user.id],
  })
  return res.rows.map((r) => ({
    id: String(r.id),
    planType: String(r.plan_type) as MyPayment["planType"],
    amountBdt: Number(r.amount_bdt),
    status: String(r.status) as PaymentStatus,
    createdAt: String(r.created_at),
  }))
})
