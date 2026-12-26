/**
 * Copy the tournament content that was checked on dev to production, exactly as it is:
 * the two courses, the day and task schedule, the loaded classes (POL-…) with their
 * questions, and the 7 AM tests. Student records are never copied.
 *
 *   node scripts/go-live.mjs --production              copy the content
 *   node scripts/go-live.mjs --production --videos     also upload public/day0-small/*.mp4 to the private bucket
 *   node scripts/go-live.mjs --production --check      only compare the two databases
 *
 * Keys: dev from .env.local; production from .env.production.local
 * (PROD_SUPABASE_URL, PROD_SUPABASE_SERVICE_ROLE_KEY), which the owner creates. Never committed.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEV = 'ggtfvjturypxkmgyxazg', PROD = 'mcpabaluffbgezqvgrzs', BUCKET = 'class-videos', LIMIT = 50 * 1024 * 1024
const args = process.argv.slice(2)
if (!args.includes('--production')) { console.log('Nothing done. This writes to the production database: add --production.'); process.exit(0) }

const readEnv = (f) => {
  const p = path.join(ROOT, f)
  if (!fs.existsSync(p)) throw new Error(`${f} is missing.`)
  return Object.fromEntries(fs.readFileSync(p, 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')] }))
}
const d = readEnv('.env.local'), p = readEnv('.env.production.local')
if (!d.NEXT_PUBLIC_SUPABASE_URL?.includes(DEV)) throw new Error('.env.local is not the dev project.')
if (!p.PROD_SUPABASE_URL?.includes(PROD)) throw new Error('PROD_SUPABASE_URL is not the production project.')
if (!p.PROD_SUPABASE_SERVICE_ROLE_KEY) throw new Error('PROD_SUPABASE_SERVICE_ROLE_KEY is missing.')
const dev = createClient(d.NEXT_PUBLIC_SUPABASE_URL, d.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const prod = createClient(p.PROD_SUPABASE_URL, p.PROD_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const all = async (db, table, build = (q) => q) => {
  const out = []
  for (let from = 0; ; from += 500) {
    const { data, error } = await build(db.from(table).select('*')).range(from, from + 499)
    if (error) throw new Error(`${table}: ${error.message}`)
    out.push(...data)
    if (data.length < 500) return out
  }
}
const put = async (table, rows, onConflict) => {
  for (let i = 0; i < rows.length; i += 100) {
    const { error } = await prod.from(table).upsert(rows.slice(i, i + 100), { onConflict })
    if (error) throw new Error(`${table}: ${error.message}`)
  }
}

// What is copied, in dependency order.
const sets = [
  { table: 'tournament_courses', key: 'key', order: 'key' },
  { table: 'tournament_days', key: 'course_key,day_no', order: 'course_key' },
  { table: 'tournament_tasks', key: 'id', order: 'id' },
  { table: 'day0_segments', key: 'key', order: 'key', where: (q) => q.neq('lesson_group', 'day0') },
  { table: 'day0_questions', key: 'id', order: 'id', where: (q) => q.eq('use_in', 'segment').or('segment_key.like.POL-%,segment_key.like.GEO-%,segment_key.like.BIO-%'),
    clean: (r) => ({ ...r, source_question_id: null, approved_by: null, created_by: null }) },
  { table: 'tournament_daily_questions', key: 'id', order: 'id' },
]
const strip = (r) => { const { updated_at, approved_at, created_at, approved_by, created_by, source_question_id, ...x } = r; return x }
const same = (a, b) => JSON.stringify(a.map(strip)) === JSON.stringify(b.map(strip))

// The dev database must be in its normal state: a rehearsal moves the start date and the test slot.
// The real start dates live in content/calendar.json (owner moved Day 1 to 24 Dec 2026).
const START = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'calendar.json'), 'utf8'))).map(([k, v]) => [k, v.starts_on]))
const devCourses = await all(dev, 'tournament_courses')
for (const c of devCourses) {
  if (c.starts_on !== START[c.key] || !String(c.window_start).startsWith('07:00') || !String(c.window_end).startsWith('07:30'))
    throw new Error(`dev course ${c.key} is not at its real dates (starts ${c.starts_on}, slot ${c.window_start}–${c.window_end}). Put it back first.`)
}

if (!args.includes('--check')) {
  for (const s of sets) {
    let rows = await all(dev, s.table, (q) => (s.where ? s.where(q) : q).order(s.order))
    if (s.clean) rows = rows.map(s.clean)
    // Owner, 20 Dec 2026: the trial opens with Paper II only. Paper I stays hidden until its test screen exists.
    if (s.table === 'tournament_courses') rows = rows.map((r) => (r.key === 'p1' ? { ...r, is_published: false } : r))
    // Tasks taken out of the schedule on dev are taken out of production too, but never one a student has a result on.
    if (s.table === 'tournament_tasks') {
      const keep = new Set(rows.map((r) => r.id))
      const gone = (await all(prod, s.table)).filter((r) => !keep.has(r.id))
      if (gone.length) {
        const { count, error: e1 } = await prod.from('tournament_results').select('*', { count: 'exact', head: true }).in('task_id', gone.map((r) => r.id))
        if (e1) throw new Error(`tournament_results: ${e1.message}`)
        if (count) throw new Error(`${count} student result(s) sit on tasks removed from the schedule (${gone.map((r) => r.code).join(', ')}). Nothing deleted.`)
        const { error: e2 } = await prod.from(s.table).delete().in('id', gone.map((r) => r.id))
        if (e2) throw new Error(`${s.table}: ${e2.message}`)
        console.log(`removed from production: ${gone.map((r) => r.course_key + ' ' + (r.code || r.title)).join(', ')}`)
      }
    }
    // A class that moves to another day or door would collide with the one still sitting there: park every row first.
    if (s.table === 'tournament_tasks') await put(s.table, rows.map((r) => ({ ...r, position: r.position + 1000 })), s.key)
    await put(s.table, rows, s.key)
    console.log(`copied ${s.table}: ${rows.length}`)
    // Days taken out of the schedule on dev (a shorter course) are taken out of production once no task sits on them.
    if (s.table === 'tournament_tasks') {
      const want = new Set((await all(dev, 'tournament_days')).map((d) => d.course_key + ':' + d.day_no))
      for (const d of (await all(prod, 'tournament_days')).filter((d) => !want.has(d.course_key + ':' + d.day_no))) {
        const { error } = await prod.from('tournament_days').delete().eq('course_key', d.course_key).eq('day_no', d.day_no)
        if (error) throw new Error(`tournament_days: ${error.message}`)
        console.log(`removed day from production: ${d.course_key} day ${d.day_no}`)
      }
    }
  }
}

let ok = true
for (const s of sets) {
  const q = (db) => all(db, s.table, (x) => (s.where ? s.where(x) : x).order(s.order))
  let a = await q(dev), b = await q(prod)
  if (s.table === 'tournament_courses') { a = a.map((r) => ({ ...r, is_published: null })); b = b.map((r) => ({ ...r, is_published: null })) }
  const match = same(a, b)
  if (!match) ok = false
  console.log(`${match ? 'SAME' : 'DIFFERENT'} ${s.table}: dev ${a.length}, production ${b.length}`)
}
const { data: pub } = await prod.from('tournament_courses').select('key, is_published, starts_on').order('key')
console.log('production courses:', pub.map((c) => `${c.key} ${c.is_published ? 'open' : 'hidden'} from ${c.starts_on}`).join('; '))
if (!ok) process.exitCode = 1

if (args.includes('--videos')) {
  const dir = path.join(ROOT, 'public', 'day0-small')
  const { data: buckets, error: be } = await prod.storage.listBuckets()
  if (be) throw be
  if (!buckets.some((b) => b.name === BUCKET)) {
    const { error } = await prod.storage.createBucket(BUCKET, { public: false, fileSizeLimit: LIMIT, allowedMimeTypes: ['video/mp4'] })
    if (error) throw error
    console.log(`created private bucket ${BUCKET}`)
  }
  const { data: have } = await prod.storage.from(BUCKET).list('', { limit: 200 })
  const { data: segs } = await prod.from('day0_segments').select('lesson_group, video_url').neq('lesson_group', 'day0')
  for (const seg of segs) {
    const m = /^supabase:\/\/class-videos\/(.+)$/.exec(seg.video_url ?? '')
    if (!m) { console.log(`SKIP ${seg.lesson_group}: its video address is not in the bucket (${seg.video_url || 'empty'})`); process.exitCode = 1; continue }
    const full = path.join(dir, m[1])
    if (!fs.existsSync(full)) { console.log(`FAIL ${seg.lesson_group}: ${m[1]} is not in public/day0-small`); process.exitCode = 1; continue }
    const size = fs.statSync(full).size
    if (have?.some((f) => f.name === m[1] && f.metadata?.size === size)) { console.log(`HAVE ${seg.lesson_group}: already uploaded`); continue }
    const { error } = await prod.storage.from(BUCKET).upload(m[1], fs.readFileSync(full), { contentType: 'video/mp4', upsert: true, cacheControl: '3600' })
    console.log(error ? `FAIL ${seg.lesson_group}: ${error.message}` : `OK ${seg.lesson_group}: ${(size / 1048576).toFixed(1)} MB`)
    if (error) process.exitCode = 1
  }
}
