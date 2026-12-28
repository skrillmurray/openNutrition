// A weigh-in from a smart scale, sent by something other than this app: Home Assistant (its
// Withings, Garmin or Xiaomi integration), an iPhone Shortcut that reads Apple Health, a script.
// It needs a personal token with the body:write scope, which can add weigh-ins and nothing else.
// Rules: a weight you entered here yourself that day is never replaced (a scale's later reading
// is the one that changes); a scale's earlier reading the same day is replaced by the newer one.
// Body fat goes in as that day's measurement. See docs/integration-weigh-in.md.

import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '@/db'
import { bodyMeasurements, bodyWeights } from '@/db/schema'
import { HttpError } from '@/server/http'
import type { User } from '@/server/session'
import { isTimeZone, localNow } from '../push/service'

const LB = 0.45359237

// Home Assistant templates often send a sensor's state as text, and "unavailable" while the
// scale's cloud is away; a Shortcut may send "18.4%". Text that is a number (a % after it is fine)
// counts, anything else counts as not sent.
const reading = z.preprocess((v) => {
  if (typeof v === 'string') {
    const t = v.trim().replace(/\s*%$/, '').replace(',', '.')
    const n = Number(t)
    return t && Number.isFinite(n) ? n : undefined
  }
  return v ?? undefined
}, z.number().finite().positive().optional())

export const weighInSchema = z.object({
  weight: reading,
  unit: z.enum(['kg', 'lb']).default('kg'),
  /** percent; a fraction under 1 (0.184, as Apple Health keeps it) is read as 18.4 % */
  bodyFat: reading,
  /** in `unit`, for scales that send masses instead of a percentage */
  fatMass: reading,
  leanMass: reading,
  /** the day it belongs to; left out, today where the person lives */
  date: z.iso.date().optional(),
})

function today(user: User): string {
  const tz = user.settings.timezone && isTimeZone(user.settings.timezone) ? user.settings.timezone : 'UTC'
  return localNow(new Date(), tz, user.settings.dayStartHour ?? 0).date
}

export async function addWeighIn(db: Db, user: User, input: z.infer<typeof weighInSchema>) {
  const now = today(user)
  const date = input.date ?? now
  const ahead = new Date(Date.parse(now + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10)
  if (date > ahead) throw new HttpError(400, 'invalid_date', 'That day has not come yet')
  const toKg = (v: number | undefined) => (v === undefined ? undefined : input.unit === 'lb' ? v * LB : v)

  const kg = toKg(input.weight)
  if (kg !== undefined && (kg < 20 || kg > 400)) throw new HttpError(400, 'invalid_weight', 'A body weight is between 20 and 400 kg')

  const [day] = await db.select().from(bodyWeights).where(and(eq(bodyWeights.userId, user.id), eq(bodyWeights.date, date)))
  let weight: 'saved' | 'kept' | 'none' = 'none'
  if (kg !== undefined) {
    if (day?.source === 'manual') weight = 'kept'
    else {
      const weightKg = Math.round(kg * 100) / 100
      await db
        .insert(bodyWeights)
        .values({ userId: user.id, date, weightKg, source: 'device' })
        .onConflictDoUpdate({ target: [bodyWeights.userId, bodyWeights.date], set: { weightKg, source: 'device' } })
      weight = 'saved'
    }
  }

  // a percentage as sent, or worked out from a mass and the weight (this one, else the day's)
  const base = kg ?? day?.weightKg
  const fatKg = toKg(input.fatMass)
  const leanKg = toKg(input.leanMass)
  const sent = input.bodyFat !== undefined && input.bodyFat < 1 ? input.bodyFat * 100 : input.bodyFat
  const pct = sent ?? (base && fatKg !== undefined ? (fatKg / base) * 100 : base && leanKg !== undefined ? (1 - leanKg / base) * 100 : undefined)
  if (pct === undefined && kg === undefined) throw new HttpError(400, 'nothing_to_save', 'Send a weight, a body fat percentage, or a fat or lean mass with a weight')
  let bodyFat: number | null = null
  if (pct !== undefined) {
    if (!(pct >= 2 && pct <= 75)) throw new HttpError(400, 'invalid_body_fat', 'Body fat is a percentage between 2 and 75')
    bodyFat = Math.round(pct * 10) / 10
    await db
      .insert(bodyMeasurements)
      .values({ userId: user.id, date, kind: 'bodyFat', value: bodyFat })
      .onConflictDoUpdate({ target: [bodyMeasurements.userId, bodyMeasurements.date, bodyMeasurements.kind], set: { value: bodyFat } })
  }
  return { date, weight, weightKg: weight === 'kept' ? day!.weightKg : weight === 'saved' ? Math.round(kg! * 100) / 100 : null, bodyFat }
}
