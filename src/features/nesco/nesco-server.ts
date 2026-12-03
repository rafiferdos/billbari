import { createServerFn } from "@tanstack/react-start"
import { getRequest } from "@tanstack/react-start/server"
import { z } from "zod"
import { clientIp, rateLimit } from "../security/server-security"
import { meterNumberSchema, parseWith } from "../security/validation"
import { fetchNescoData } from "./nesco-service"
import { SAMPLE_METERS } from "./sample-data"
import type { NescoFetchResult } from "./types"

export const getMeterDataFn = createServerFn({ method: "POST" })
  .validator(parseWith(z.object({ meterNumber: meterNumberSchema, forceSample: z.boolean().optional() })))
  .handler(async ({ data }): Promise<NescoFetchResult> => {
    // Every live lookup goes through the owner's home connection; samples cost nothing.
    if (!data.forceSample && !(data.meterNumber in SAMPLE_METERS)) {
      const limit = await rateLimit(`meter:${clientIp(getRequest().headers)}`, 30, 10 * 60_000)
      if (!limit.ok) throw new Error(limit.message)
    }
    return await fetchNescoData(data.meterNumber, data.forceSample)
  })
