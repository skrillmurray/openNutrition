import { z } from 'zod'
import { researchMeal } from '@/modules/ai/research'
import { withUser } from '@/server/api'
import { config } from '@/server/config'
import { body, HttpError, json, limit, route } from '@/server/http'
import { LIMITS } from '@/server/ratelimit'

/** "Find on the web": menu items with published numbers, each checked against its page. Nothing saved. */
export const POST = route(async (req) => {
  const { db, user } = await withUser(req)
  if (!config().WEB_SEARCH_URL) throw new HttpError(503, 'search_unavailable', 'No search engine is set up on this server')
  limit('web-lookup', user.id, LIMITS.webLookup)
  const { query } = await body(req, z.object({ query: z.string().trim().min(3).max(120) }))
  return json(await researchMeal(db, user, query))
})
