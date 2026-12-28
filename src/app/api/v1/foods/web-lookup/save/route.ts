import { z } from 'zod'
import { foodDto } from '@/modules/foods/service'
import { checkedItemSchema, saveWebFood } from '@/modules/foods/web'
import { withUser } from '@/server/api'
import { body, json, route } from '@/server/http'

/** Keep a picked menu item as your own food. It comes from the client: same trust as a food typed in. */
export const POST = route(async (req) => {
  const { db, user } = await withUser(req)
  const { item } = await body(req, z.object({ item: checkedItemSchema }))
  return json({ food: foodDto(await saveWebFood(db, user, item)) }, { status: 201 })
})
