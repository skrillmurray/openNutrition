import { afterEach, describe, expect, it, vi } from 'vitest'
import { searchWeb } from '@/modules/sources/websearch'
import { resetConfig } from '@/server/config'

afterEach(() => {
  delete process.env.WEB_SEARCH_URL
  resetConfig()
  vi.unstubAllGlobals()
})

describe('searchWeb', () => {
  it('says when no search engine is set', async () => {
    await expect(searchWeb('subway')).rejects.toMatchObject({ kind: 'not_configured' })
  })
  it('asks SearXNG for json with the language and maps results', async () => {
    process.env.WEB_SEARCH_URL = 'http://searx.test:8080/'
    resetConfig()
    let asked = ''
    vi.stubGlobal('fetch', async (u: string) => {
      asked = String(u)
      return new Response(JSON.stringify({ results: [{ url: 'https://a.example/x', title: 'A', content: '720 calories' }, { title: 'no url' }] }), { headers: { 'content-type': 'application/json' } })
    })
    const r = await searchWeb('subway footlong italian bmt', { language: 'en-US' })
    expect(asked).toBe('http://searx.test:8080/search?q=subway+footlong+italian+bmt+nutrition&format=json&language=en-US')
    expect(r).toEqual([{ url: 'https://a.example/x', title: 'A', snippet: '720 calories' }])
  })
})
