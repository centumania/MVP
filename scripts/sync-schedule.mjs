// Brings the dev schedule (tournament_days, tournament_tasks) in line with content/schedule.json
// WITHOUT deleting rows that students' results hang off: a task that already exists (same course
// and code, or same title when it has no code) keeps its id and its 'ready' status and is only moved.
// Run: node scripts/sync-schedule.mjs            (dev only; production is filled by go-live.mjs)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEV = 'ggtfvjturypxkmgyxazg'
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')] }))
if (!env.NEXT_PUBLIC_SUPABASE_URL?.includes(DEV)) throw new Error('This is not the dev database. Refusing.')
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const ok = (r) => { if (r.error) throw new Error(r.error.message); return r.data }
const plan = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/schedule.json'), 'utf8'))
const keyOf = (t) => `${t.course_key}|${t.code || 'T:' + t.title}`

ok(await db.from('tournament_days').upsert(plan.days, { onConflict: 'course_key,day_no' }))
const old = ok(await db.from('tournament_tasks').select('*').in('course_key', ['p1', 'p2']))
for (const t of old) ok(await db.from('tournament_tasks').update({ position: t.position + 1000 }).eq('id', t.id))   // park, to free the (day, position) slots
const byKey = new Map(old.map((t) => [keyOf(t), t]))
let moved = 0, added = 0
for (const t of plan.tasks) {
  const was = byKey.get(keyOf(t))
  if (was) { byKey.delete(keyOf(t)); moved++
    ok(await db.from('tournament_tasks').update({ day_no: t.day_no, position: t.position, kind: t.kind, title: t.title, counts_as: t.counts_as, status: was.status === 'ready' ? 'ready' : t.status }).eq('id', was.id))
  } else { added++; ok(await db.from('tournament_tasks').insert(t)) }
}
let removed = 0
for (const t of byKey.values()) {
  const n = (await db.from('tournament_results').select('user_id', { count: 'exact', head: true }).eq('task_id', t.id)).count ?? 0
  if (n) { console.log(`KEPT (has ${n} results, no longer in the plan): ${t.course_key} ${t.code} ${t.title}`); continue }
  ok(await db.from('tournament_tasks').delete().eq('id', t.id)); removed++
}
const days = ok(await db.from('tournament_days').select('course_key,day_no'))
for (const d of days) if (!plan.days.some((x) => x.course_key === d.course_key && x.day_no === d.day_no)) ok(await db.from('tournament_days').delete().eq('course_key', d.course_key).eq('day_no', d.day_no))
const now = ok(await db.from('tournament_tasks').select('course_key,status'))
console.log(`kept ${moved}, added ${added}, removed ${removed}; now p2 ${now.filter((x) => x.course_key === 'p2').length}, p1 ${now.filter((x) => x.course_key === 'p1').length}, ready ${now.filter((x) => x.status === 'ready').length}`)
