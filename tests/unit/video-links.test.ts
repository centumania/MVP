import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { playbackUrl, signedBunnyUrl, VIDEO_LINK_TTL_S, watermarkFor } from '@/src/lib/video-links'

const ENV = ['BUNNY_CDN_HOST', 'BUNNY_TOKEN_KEY', 'BUNNY_VIDEO_PREFIX'] as const
afterEach(() => { for (const k of ENV) delete process.env[k] })

describe('class video links', () => {
  it('leaves the stored address alone when no host is configured', () => {
    expect(playbackUrl('/day0-local/pol-01.mp4')).toBe('/day0-local/pol-01.mp4')
  })
  it('signs a short-lived link and never hands out the stored address', () => {
    process.env.BUNNY_CDN_HOST = 'example.b-cdn.net'; process.env.BUNNY_TOKEN_KEY = 'k3y'
    const now = 1_800_000_000_000, exp = now / 1000 + VIDEO_LINK_TTL_S
    const want = createHash('sha256').update(`k3y/classes/pol-01.mp4${exp}`).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
    expect(playbackUrl('/day0-local/pol-01.mp4', now)).toBe(`https://example.b-cdn.net/classes/pol-01.mp4?token=${want}&expires=${exp}`)
    expect(playbackUrl('/day0-local/pol-01.mp4', now)).not.toContain('k3y')
    expect(signedBunnyUrl('h', 'a', '/x.mp4', 1)).not.toBe(signedBunnyUrl('h', 'b', '/x.mp4', 1))
  })
  it('refuses to sign anything that is not a plain mp4 file name', () => {
    process.env.BUNNY_CDN_HOST = 'example.b-cdn.net'; process.env.BUNNY_TOKEN_KEY = 'k3y'
    expect(playbackUrl('/day0-local/../secret')).toBe('/day0-local/../secret')
  })
  it('builds the watermark with the mobile number masked', () => {
    expect(watermarkFor({ id: 'ab12cd34-0000-0000-0000-000000000000', name: 'Test Student', phone: '+91 98765 43210' })).toEqual(['Test Student', 'ID AB12CD34', 'Mobile ••••••3210'])
    expect(watermarkFor({ id: 'ab12cd34-0000', name: null, phone: null, registration_number: 'CM-0042' })).toEqual(['CM-0042'])
  })
})
