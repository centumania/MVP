/**
 * Upload the compressed class videos (public/day0-small/<code>.mp4, each under
 * 50 MB) to a PRIVATE storage bucket on the dev project and point each lesson
 * at it. Students never get the bucket address: the site signs a short-lived
 * link per lesson load (src/lib/video-links.ts).
 *
 *   node scripts/upload-videos.mjs --approve-for-dev [POL-01 POL-02 ...]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEV = 'ggtfvjturypxkmgyxazg', BUCKET = 'class-videos', LIMIT = 50 * 1024 * 1024
const args = process.argv.slice(2)
if (!args.includes('--approve-for-dev')) { console.log('Nothing uploaded. Add --approve-for-dev to upload to the dev project.'); process.exit(0) }
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')] }))
if (!env.NEXT_PUBLIC_SUPABASE_URL?.includes(DEV)) throw new Error('This is not the dev database. Refusing to upload.')
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const dir = path.join(ROOT, 'public', 'day0-small')
const want = args.filter((a) => !a.startsWith('--')).map((c) => c.toLowerCase())
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mp4') && (!want.length || want.includes(f.replace('.mp4', ''))))

const { data: buckets, error: be } = await db.storage.listBuckets()
if (be) throw be
if (!buckets.some((b) => b.name === BUCKET)) {
  const { error } = await db.storage.createBucket(BUCKET, { public: false, fileSizeLimit: LIMIT, allowedMimeTypes: ['video/mp4'] })
  if (error) throw error
  console.log(`created private bucket ${BUCKET}`)
}

for (const f of files) {
  const code = f.replace('.mp4', '').toUpperCase(), full = path.join(dir, f), size = fs.statSync(full).size
  if (size > LIMIT) { console.log(`SKIP ${code}: ${(size / 1048576).toFixed(1)} MB is over 50 MB`); process.exitCode = 1; continue }
  const { error } = await db.storage.from(BUCKET).upload(f, fs.readFileSync(full), { contentType: 'video/mp4', upsert: true, cacheControl: '3600' })
  if (error) { console.log(`FAIL ${code}: ${error.message}`); process.exitCode = 1; continue }
  const { data, error: ue } = await db.from('day0_segments').update({ video_url: `supabase://${BUCKET}/${f}`, updated_at: new Date().toISOString() }).eq('lesson_group', code).select('key')
  if (ue) { console.log(`FAIL ${code}: uploaded, but the lesson row was not updated: ${ue.message}`); process.exitCode = 1; continue }
  console.log(`OK ${code}: ${(size / 1048576).toFixed(1)} MB, ${data.length} lesson part(s) now point at the bucket`)
}
