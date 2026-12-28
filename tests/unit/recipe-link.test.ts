import { describe, expect, it } from 'vitest'
import { sharedRecipeLink, unwrapRecipeLink } from '@/lib/import/recipeLink'

const YUMMLY = 'https://www.yummly.com/recipe/Beef-Barbacoa-2465719?prm-v1'
const JTR = 'https://www.justtherecipe.com/?url=https://www.yummly.com/recipe/Beef-Barbacoa-2465719?prm-v1'

describe('unwrapRecipeLink', () => {
  it('opens a JustTheRecipe link to the recipe it shows', () => {
    expect(unwrapRecipeLink(JTR)).toBe(YUMMLY)
    expect(unwrapRecipeLink('https://justtherecipe.com/?url=https%3A%2F%2Fwww.allrecipes.com%2Frecipe%2F223042%2F')).toBe('https://www.allrecipes.com/recipe/223042/')
  })
  it('leaves other links, and wrappers around something that is not a web page, as they are', () => {
    expect(unwrapRecipeLink(YUMMLY)).toBe(YUMMLY)
    expect(unwrapRecipeLink('https://www.justtherecipe.com/')).toBe('https://www.justtherecipe.com/')
    expect(unwrapRecipeLink('https://www.justtherecipe.com/?url=javascript:alert(1)')).toBe('https://www.justtherecipe.com/?url=javascript:alert(1)')
  })
})

describe('sharedRecipeLink', () => {
  it('finds the link in a share message and unwraps it', () => {
    const body = `Check out this recipe for "Beef Barbacoa Recipe (Slow Cooker or Instant Pot)" on JustTheRecipe! ${JTR}`
    expect(sharedRecipeLink(body)).toBe(YUMMLY)
    expect(sharedRecipeLink(`Beef Barbacoa\n\n${body}`)).toBe(YUMMLY)
  })
  it('reads a whole mailto: link the way the email would show it', () => {
    const mailto = 'mailto:?subject=Beef%20Barbacoa%20Recipe%20(Slow%20Cooker%20or%20Instant%20Pot)&body=Check%20out%20this%20recipe%20for%20%22Beef%20Barbacoa%20Recipe%20(Slow%20Cooker%20or%20Instant%20Pot)%22%20on%20JustTheRecipe!%20https%3A%2F%2Fwww.justtherecipe.com%2F%3Furl%3Dhttps%3A%2F%2Fwww.yummly.com%2Frecipe%2FBeef-Barbacoa-2465719%3Fprm-v1'
    expect(sharedRecipeLink(mailto)).toBe(YUMMLY)
  })
  it('takes a bare link, without the punctuation around it', () => {
    expect(sharedRecipeLink(`  ${YUMMLY}  `)).toBe(YUMMLY)
    expect(sharedRecipeLink('(https://www.allrecipes.com/recipe/223042/).')).toBe('https://www.allrecipes.com/recipe/223042/')
  })
  it('leaves an ingredient list alone, even with a link in it', () => {
    expect(sharedRecipeLink('2 eggs\n160 g oats\n300 ml milk\nfrom https://example.com/oats')).toBeNull()
    expect(sharedRecipeLink('2 eggs')).toBeNull()
  })
})
