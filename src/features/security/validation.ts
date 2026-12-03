import { z } from "zod"
import { normalizeMeterInput } from "../meter/meter-input"

/**
 * Server-function validator from a zod schema. It throws the first issue's own message,
 * so the client toast shows a sentence instead of zod's JSON.
 */
export function parseWith<T extends z.ZodType>(schema: T) {
  // Typed by the schema's input, so callers are still checked by tsc.
  return (input: z.input<T>): z.output<T> => {
    const result = schema.safeParse(input)
    if (!result.success) throw new Error(result.error.issues[0]?.message ?? "Invalid input")
    return result.data
  }
}

export const meterNumberSchema = z
  .string({ error: "মিটার নম্বর দিন। / Enter a meter number." })
  .max(40, "৮ থেকে ১১ ডিজিটের মিটার বা গ্রাহক নম্বর দিন। / Enter an 8 to 11 digit meter or customer number.")
  .transform((raw) => normalizeMeterInput(raw))
  .refine((m) => m.error === null, "৮ থেকে ১১ ডিজিটের মিটার বা গ্রাহক নম্বর দিন। / Enter an 8 to 11 digit meter or customer number.")
  .transform((m) => m.digits)

/**
 * A saved meter's number as NESCO's page printed it. Unlike search input it is not
 * normalized (favorite and delete match the stored value exactly), and its length is
 * looser because NESCO's meter field is not proven to be 8 to 11 digits.
 */
export const savedMeterNumberSchema = z
  .string()
  .trim()
  .regex(/^\d{6,20}$/, "মিটার নম্বরটি সঠিক নয়। / That meter number is not valid.")

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("সঠিক ইমেইল দিন। / Enter a valid email address.").max(254))

const PASSWORD_LENGTH = "পাসওয়ার্ড ৮ থেকে ১২৮ অক্ষরের হতে হবে। / The password must be 8 to 128 characters."
/** New passwords only: accounts registered before the 8-character rule still log in with their 6-character ones. */
export const newPasswordSchema = z.string().min(8, PASSWORD_LENGTH).max(128, PASSWORD_LENGTH)
export const passwordSchema = z
  .string()
  .min(1, "পাসওয়ার্ড দিন। / Enter your password.")
  .max(128, PASSWORD_LENGTH)

export const nameSchema = z
  .string()
  .trim()
  .min(1, "নাম দিন। / Enter your name.")
  .max(80, "নাম ৮০ অক্ষরের মধ্যে রাখুন। / Keep the name within 80 characters.")

export const aliasSchema = z.string().trim().max(40, "নাম ৪০ অক্ষরের মধ্যে রাখুন। / Keep the name within 40 characters.")

/** Free-text fields copied from NESCO's page (customer name, address, tariff). */
export const shortTextSchema = z.string().trim().max(300)

export const idSchema = z.string().min(1).max(64)
