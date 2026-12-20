/**
 * Playback links for class videos.
 *
 * A lesson row stores where its video lives ("/day0-local/pol-01.mp4" on a
 * developer's machine). When the video host is configured, the student is
 * never given that permanent address: each lesson load gets a link signed on
 * the server that stops working after VIDEO_LINK_TTL_S. The signing key and
 * the storage password stay on the server.
 *
 * Host: Bunny CDN pull zone with URL token authentication (SHA-256 form:
 * token = base64url(sha256(key + path + expires))). Set in the environment:
 *   BUNNY_CDN_HOST     e.g. centumania.b-cdn.net   (no scheme)
 *   BUNNY_TOKEN_KEY    the pull zone's URL token authentication key
 *   BUNNY_VIDEO_PREFIX folder the classes are uploaded under (default "/classes")
 * With none set, the stored address is returned unchanged (local development).
 */
import { createHash } from 'node:crypto'

export const VIDEO_LINK_TTL_S = 6 * 3600   // long enough for the longest class with pauses; a reload issues a new link

export function signedBunnyUrl(host: string, key: string, path: string, expires: number): string {
  const token = createHash('sha256').update(key + path + expires).digest('base64').replace(/\n/g, '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
  return `https://${host}${path}?token=${token}&expires=${expires}`
}

/** The host's settings as pasted into the environment, forgiving a stray space, quote, "https://" or trailing slash. */
function bunnyEnv(): { host: string; key: string } {
  const clean = (v: string | undefined) => (v ?? '').trim().replace(/^["']|["']$/g, '').trim()
  return { host: clean(process.env.BUNNY_CDN_HOST).replace(/^https?:\/\//i, '').replace(/\/.*$/, ''), key: clean(process.env.BUNNY_TOKEN_KEY) }
}

/** Whether the host actually serves this signed link (one byte asked for). Remembered for ten minutes per file. */
const served = new Map<string, { ok: boolean; at: number }>()
async function bunnyServes(url: string): Promise<boolean> {
  const file = url.split('?')[0], hit = served.get(file)
  if (hit && Date.now() - hit.at < 600_000) return hit.ok
  let ok = false
  try {
    const r = await fetch(url, { headers: { Range: 'bytes=0-0' }, signal: AbortSignal.timeout(4000), cache: 'no-store' })
    ok = r.status === 200 || r.status === 206
    if (!ok) console.error(`[video] Bunny refused ${file} with ${r.status}; check BUNNY_TOKEN_KEY and BUNNY_CDN_HOST`)
    void r.body?.cancel()
  } catch (e) { console.error(`[video] Bunny not reachable for ${file}: ${String(e)}`) }
  served.set(file, { ok, at: Date.now() })
  return ok
}

/** The address the player is given for a stored video. */
export function playbackUrl(stored: string, nowMs: number = Date.now()): string {
  const { host, key } = bunnyEnv()
  if (!stored || !host || !key) return stored
  const file = stored.split('?')[0].split('/').pop() ?? ''
  if (!/^[A-Za-z0-9._-]+\.mp4$/.test(file)) return stored
  const prefix = (process.env.BUNNY_VIDEO_PREFIX ?? '/classes').replace(/\/+$/, '')
  return signedBunnyUrl(host, key, `${prefix}/${file}`, Math.floor(nowMs / 1000) + VIDEO_LINK_TTL_S)
}

/**
 * The address the player is given, including videos kept in a private Supabase
 * storage bucket (stored as "supabase://<bucket>/<file>"): those get a link
 * signed by the server that stops working after VIDEO_LINK_TTL_S. The bucket
 * has no public address, so the stored value is useless to a student.
 */
export async function resolvePlaybackUrl(stored: string): Promise<string> {
  const m = /^supabase:\/\/([a-z0-9-]+)\/([A-Za-z0-9._/-]+)$/.exec(stored ?? '')
  if (!m) return playbackUrl(stored)
  // When Bunny is configured it serves every class, including rows that still name the bucket.
  // If Bunny refuses the link (a wrong key or host in the settings), the class still plays from the bucket copy.
  const viaBunny = playbackUrl(stored)
  if (viaBunny !== stored && await bunnyServes(viaBunny)) return viaBunny
  const { getSupabaseAdminClient } = await import('@/src/lib/supabase/server')
  const { data, error } = await getSupabaseAdminClient().storage.from(m[1]).createSignedUrl(m[2], VIDEO_LINK_TTL_S)
  return error || !data ? '' : data.signedUrl
}

/** The text laid over the video for one student: name, their id on our records, and the last four digits of the registered mobile. */
export function watermarkFor(p: { id: string; name?: string | null; phone?: string | null; registration_number?: string | null }): string[] {
  const digits = (p.phone ?? '').replace(/\D/g, '')
  const id = (p.registration_number ?? '').trim() || `ID ${p.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`
  return [(p.name ?? '').trim().slice(0, 40), id, digits.length >= 4 ? `Mobile ••••••${digits.slice(-4)}` : ''].filter(Boolean)
}
