// load-daily-test.mjs — loads a checked 7 AM test file (content/daily-tests/<YYYY-MM-DD>.json) into the site.
//
//   node scripts/load-daily-test.mjs 2026-12-20                      load as a draft (not served)
//   node scripts/load-daily-test.mjs 2026-12-20 --approve-for-dev    also mark it approved — dev database only
//   node scripts/load-daily-test.mjs 2026-12-20 --as 2026-12-19 --approve-for-dev
//        testing only: load the same questions under another date (ids get a "T" prefix)
//   node scripts/load-daily-test.mjs --remove 2026-12-19             delete one date's questions (testing clean-up)
//
// It refuses any database except the dev project. Loading to production is a separate, deliberate step
// that comes after the owner has reviewed the questions. Re-runnable: questions are matched by id.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { checkDailyFile } from './check-question-sets.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEV = 'ggtfvjturypxkmgyxazg'
const args = process.argv.slice(2)
const approve = args.includes('--approve-for-dev')
const asIdx = args.indexOf('--as'), asDate = asIdx >= 0 ? args[asIdx + 1] : null
const remove = args.includes('--remove')
const date = args.find((a, i) => /^\d{4}-\d{2}-\d{2}$/.test(a) && args[i - 1] !== '--as')
if (!date) { console.log('usage: node scripts/load-daily-test.mjs <YYYY-MM-DD> [--approve-for-dev] [--as <YYYY-MM-DD>] | --remove <YYYY-MM-DD>'); process.exit(2) }

const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')] }))
if (!env.NEXT_PUBLIC_SUPABASE_URL?.includes(DEV)) throw new Error('This is not the dev database. Refusing to load.')
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const must = async (fn) => { for (let i = 0; ; i++) { try { const r = await fn(); if (r.error) throw r.error; return r } catch (e) { if (i >= 4) throw e; await new Promise((r) => setTimeout(r, 1500)) } } }

if (remove) {
  await must(() => db.from('tournament_daily_questions').delete().eq('test_date', date))
  console.log(`${date}: questions removed`)
  process.exit(0)
}

const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'daily-tests', `${date}.json`), 'utf8').replace(/^\uFEFF/, ''))
const errs = checkDailyFile(doc, date)
if (errs.length) { console.log(`SKIP ${date}: the file fails the checker (${errs.length} problems). Run: node scripts/check-question-sets.mjs daily ${date}`); process.exit(1) }

const target = asDate ?? date
// Paper II first, then Paper I, in file order within each.
const ordered = [...doc.questions.filter((q) => q.paper === 'p2'), ...doc.questions.filter((q) => q.paper === 'p1')]
const rows = ordered.map((q, i) => ({
  id: asDate ? `T${q.id}` : q.id, test_date: target, position: i + 1, paper: q.paper, topic: q.topic, qtype: q.qtype,
  question: q.question, options: q.options, correct: q.correct, explanation: q.explanation, source_ref: q.source_ref ?? null,
  label: q.label === 'pyq' ? 'pyq' : 'practice', is_approved: approve, updated_at: new Date().toISOString(),
}))
// Replace that date's set so a question dropped from the file does not linger.
await must(() => db.from('tournament_daily_questions').delete().eq('test_date', target))
await must(() => db.from('tournament_daily_questions').insert(rows))
console.log(`${target}: ${rows.length} questions (${rows.filter((r) => r.paper === 'p2').length} Paper II, ${rows.filter((r) => r.paper === 'p1').length} Paper I)${asDate ? ` from ${date} (testing copy)` : ''}, ${approve ? 'APPROVED FOR DEV' : 'draft, not served'}`)
