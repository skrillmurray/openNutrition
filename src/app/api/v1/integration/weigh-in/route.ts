import { addWeighIn, weighInSchema } from '@/modules/integration/weighIn'
import { withUser } from '@/server/api'
import { body, json, limit, route } from '@/server/http'
import { LIMITS } from '@/server/ratelimit'

/**
 * A smart scale's weigh-in from Home Assistant, a Shortcut or a script: weight and/or body fat.
 * Needs a token with the body:write scope (or a session). See docs/integration-weigh-in.md.
 */
export const POST = route(async (req) => {
  const { db, user } = await withUser(req, 'body:write')
  limit('weighIn', user.id, LIMITS.weighIn)
  return json(await addWeighIn(db, user, await body(req, weighInSchema)))
})
