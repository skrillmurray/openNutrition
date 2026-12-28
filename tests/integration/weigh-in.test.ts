import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { resetRateLimits } from '@/server/ratelimit'
import { call, freshDb, signUp } from '../helpers'
import { POST as weighIn } from '@/app/api/v1/integration/weigh-in/route'
import { GET as weights, POST as addWeight } from '@/app/api/v1/body-weights/route'
import { GET as measurements } from '@/app/api/v1/measurements/route'
import { POST as newToken } from '@/app/api/v1/me/tokens/route'
import { GET as summary } from '@/app/api/v1/integration/summary/route'

let h: Awaited<ReturnType<typeof freshDb>>
beforeAll(async () => {
  h = await freshDb()
})
afterAll(() => h.close())
// each test signs up its own account, more than the sign-up limit allows in an hour
beforeEach(() => resetRateLimits())

const tokenFor = async (cookie: string, scopes: string[]) => (await call(newToken, 'POST', '/x', { cookie, body: { name: 'Home Assistant', scopes } })).json.token as string
const send = (token: string, body: unknown) => call(weighIn, 'POST', '/api/v1/integration/weigh-in', { headers: { authorization: `Bearer ${token}` }, body })
const weightsOf = async (cookie: string) => (await call(weights, 'GET', '/x?from=2026-01-01&to=2026-12-31', { cookie })).json.items as { date: string; weightKg: number; source: string }[]
const fatOf = async (cookie: string) => ((await call(measurements, 'GET', '/x?from=2026-01-01&to=2026-12-31', { cookie })).json.items as { date: string; kind: string; value: number }[]).filter((m) => m.kind === 'bodyFat')

describe('weigh-ins from a scale', () => {
  it('takes weight and body fat with a body:write token, as Home Assistant sends them', async () => {
    const u = await signUp('scale')
    const tk = await tokenFor(u.cookie, ['body:write'])
    // a template sends the sensor states as text
    const r = await send(tk, { weight: '181.6', unit: 'lb', bodyFat: '18.4', date: '2026-12-20' })
    expect(r.status).toBe(200)
    expect(r.json).toEqual({ date: '2026-12-20', weight: 'saved', weightKg: 82.37, bodyFat: 18.4 })
    expect(await weightsOf(u.cookie)).toEqual([expect.objectContaining({ date: '2026-12-20', weightKg: 82.37, source: 'device' })])
    expect(await fatOf(u.cookie)).toEqual([expect.objectContaining({ date: '2026-12-20', value: 18.4 })])
  })

  it('a later reading the same day replaces the scale\'s first, never a weight typed in', async () => {
    const u = await signUp('scale2')
    const tk = await tokenFor(u.cookie, ['body:write'])
    await send(tk, { weight: 82, date: '2026-12-21' })
    expect((await send(tk, { weight: 81.5, date: '2026-12-21' })).json.weight).toBe('saved')
    expect((await weightsOf(u.cookie))[0].weightKg).toBe(81.5)

    await call(addWeight, 'POST', '/x', { cookie: u.cookie, body: { date: '2026-12-22', weightKg: 80 } })
    const r = await send(tk, { weight: 83, bodyFat: 20, date: '2026-12-22' })
    expect(r.json).toMatchObject({ weight: 'kept', weightKg: 80, bodyFat: 20 })
    expect((await weightsOf(u.cookie)).find((w) => w.date === '2026-12-22')).toMatchObject({ weightKg: 80, source: 'manual' })
  })

  it('works out body fat from a fat or lean mass, with this weight or the day\'s', async () => {
    const u = await signUp('scale3')
    const tk = await tokenFor(u.cookie, ['body:write'])
    expect((await send(tk, { weight: 80, fatMass: 16, date: '2026-12-23' })).json.bodyFat).toBe(20)
    expect((await send(tk, { leanMass: 66, date: '2026-12-23' })).json).toMatchObject({ weight: 'none', weightKg: null, bodyFat: 17.5 })
    // no weight that day and none sent: a mass alone says nothing
    expect((await send(tk, { leanMass: 66, date: '2026-12-24' })).status).toBe(400)
  })

  it('reads body fat as a Shortcut sends it: with a % sign, or as a fraction', async () => {
    const u = await signUp('scale6')
    const tk = await tokenFor(u.cookie, ['body:write'])
    expect((await send(tk, { bodyFat: '18.4 %', weight: 80, date: '2026-12-26' })).json.bodyFat).toBe(18.4)
    expect((await send(tk, { bodyFat: 0.192, date: '2026-12-27' })).json.bodyFat).toBe(19.2)
  })

  it('leaves out what a sensor could not read, and refuses what is no body', async () => {
    const u = await signUp('scale4')
    const tk = await tokenFor(u.cookie, ['body:write'])
    expect((await send(tk, { weight: 79.9, bodyFat: 'unavailable', date: '2026-12-25' })).json).toMatchObject({ weight: 'saved', bodyFat: null })
    expect((await send(tk, { weight: 'unknown' })).status).toBe(400)
    expect((await send(tk, { weight: 4 })).status).toBe(400)
    expect((await send(tk, { weight: 80, bodyFat: 90 })).status).toBe(400)
    expect((await send(tk, { weight: 80, date: '2099-01-01' })).status).toBe(400)
    expect((await send(tk, { weight: 80, unit: 'stone' })).status).toBe(400)
  })

  it('a body:write token adds weigh-ins and reads nothing; other tokens cannot add them', async () => {
    const u = await signUp('scale5')
    const writer = await tokenFor(u.cookie, ['body:write'])
    const reader = await tokenFor(u.cookie, ['summary:read'])
    expect((await call(summary, 'GET', '/x?from=2026-12-01&to=2026-12-31', { headers: { authorization: `Bearer ${writer}` } })).status).toBe(403)
    expect((await call(weights, 'GET', '/x?from=2026-12-01&to=2026-12-31', { headers: { authorization: `Bearer ${writer}` } })).status).toBe(403)
    expect((await send(reader, { weight: 80 })).status).toBe(403)
    expect((await call(weighIn, 'POST', '/x', { body: { weight: 80 } })).status).toBe(401)
  })
})
