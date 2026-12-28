import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchPageText, htmlToText, isPublicAddress } from '@/modules/sources/webpage'
import { resetConfig } from '@/server/config'

const html = readFileSync(new URL('../fixtures/web/fastfood-bmt.html', import.meta.url), 'utf8')
const ok = (body: string, type = 'text/html; charset=utf-8', status = 200, location?: string) =>
  (async () => new Response(status >= 300 && status < 400 ? null : body, { status, headers: { 'content-type': type, ...(location ? { location } : {}) } })) as unknown as typeof fetch
const publicDns = async () => ['93.184.216.34']

afterEach(() => {
  delete process.env.WEB_LOOKUP_ALLOW_PRIVATE
  resetConfig()
})

describe('isPublicAddress', () => {
  it('refuses private, loopback, link-local and unique-local addresses', () => {
    for (const ip of ['10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.50', '127.0.0.1', '169.254.1.1', '0.0.0.0', '100.64.0.1', '::1', 'fc00::1', 'fd12::1', 'fe80::1', '::ffff:192.168.1.1', '::'])
      expect(isPublicAddress(ip), ip).toBe(false)
  })
  it('allows public addresses', () => {
    for (const ip of ['93.184.216.34', '172.32.0.1', '8.8.8.8', '2606:4700::1111']) expect(isPublicAddress(ip), ip).toBe(true)
  })
})

describe('htmlToText', () => {
  it('drops scripts, styles and nav, keeps table cells apart', () => {
    const t = htmlToText(html)
    expect(t).not.toContain('9999')
    expect(t).not.toContain('Login')
    expect(t).toMatch(/Calories\s+720/)
    expect(t).toMatch(/Sodium\s+2,600mg/)
  })
})

describe('fetchPageText', () => {
  it('returns the text of a public html page', async () => {
    const p = await fetchPageText('https://fastfoodnutrition.org/x', { lookup: publicDns, fetchImpl: ok(html) })
    expect(p?.url).toBe('https://fastfoodnutrition.org/x')
    expect(p?.text).toContain('720 calories')
  })
  it('refuses a host that resolves to a private address', async () => {
    expect(await fetchPageText('https://evil.example/x', { lookup: async () => ['192.168.1.1'], fetchImpl: ok(html) })).toBeNull()
  })
  it('refuses an IP literal on the LAN and non-http schemes', async () => {
    expect(await fetchPageText('http://192.168.1.51:8123/', { lookup: publicDns, fetchImpl: ok(html) })).toBeNull()
    expect(await fetchPageText('file:///etc/passwd', { lookup: publicDns, fetchImpl: ok(html) })).toBeNull()
  })
  it('refuses a redirect to a private address', async () => {
    let n = 0
    const f = (async () => (n++ === 0 ? new Response(null, { status: 302, headers: { location: 'http://10.0.0.1/' } }) : new Response(html, { headers: { 'content-type': 'text/html' } }))) as unknown as typeof fetch
    const lookup = async (h: string) => (h === '10.0.0.1' ? ['10.0.0.1'] : ['93.184.216.34'])
    expect(await fetchPageText('https://a.example/', { lookup, fetchImpl: f })).toBeNull()
  })
  it('refuses PDFs and other types', async () => {
    expect(await fetchPageText('https://a.example/x.pdf', { lookup: publicDns, fetchImpl: ok('%PDF', 'application/pdf') })).toBeNull()
  })
  it('allows private addresses only when the test setting says so', async () => {
    process.env.WEB_LOOKUP_ALLOW_PRIVATE = 'true'
    resetConfig()
    expect(await fetchPageText('http://localhost:3297/p', { lookup: async () => ['127.0.0.1'], fetchImpl: ok(html) })).not.toBeNull()
  })
})
