// load-segments.mjs — loads checked segment files (content/segments/<CODE>.json) into the site's lesson engine.
//
//   node scripts/load-segments.mjs POL-01 POL-02            load as drafts (questions not served, task stays closed)
//   node scripts/load-segments.mjs POL-01 --approve-for-dev also mark the questions approved and open the task — dev database only
//
// It refuses any database except the dev project. Loading to production is a separate, deliberate step
// that comes after the owner has reviewed the questions.
// Re-runnable: segments and questions are matched by their keys/ids and updated in place.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { checkSegmentFile } from './check-question-sets.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEV = 'ggtfvjturypxkmgyxazg'
const LIBRARY = 'D:/CentuMania_Content_Library'
const args = process.argv.slice(2), approve = args.includes('--approve-for-dev'), codes = args.filter((a) => !a.startsWith('--'))
if (codes.length === 0) { console.log('usage: node scripts/load-segments.mjs <CODE> [<CODE>…] [--approve-for-dev]'); process.exit(2) }

const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')] }))
if (!env.NEXT_PUBLIC_SUPABASE_URL?.includes(DEV)) throw new Error('This is not the dev database. Refusing to load.')
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const must = async (fn) => { for (let i = 0; ; i++) { try { const r = await fn(); if (r.error) throw r.error; return r } catch (e) { if (i >= 4) throw e; await new Promise((r) => setTimeout(r, 1500)) } } }

function findVideo(code, file) {
  for (const subject of fs.readdirSync(LIBRARY, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    const dir = path.join(LIBRARY, subject.name)
    for (const topic of fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && (d.name.startsWith(code + '_') || d.name.startsWith(code.replace(/[A-Z]$/, '') + '_')))) {
      const f = path.join(dir, topic.name, 'Videos', file)
      if (fs.existsSync(f)) return f
    }
  }
  return null
}

for (const code of codes) {
  const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'segments', `${code}.json`), 'utf8').replace(/^\uFEFF/, ''))
  const errs = checkSegmentFile(doc, code)
  if (errs.length) { console.log(`SKIP ${code}: the file fails the checker (${errs.length} problems). Run: node scripts/check-question-sets.mjs segment ${code}`); process.exitCode = 1; continue }

  // The video: a local copy served by the dev site only (public/day0-local is git-ignored). Nothing is uploaded.
  const local = path.join(ROOT, 'public', 'day0-local', `${code.toLowerCase()}.mp4`)
  if (!fs.existsSync(local)) {
    const src = findVideo(code, doc.video_file)
    if (!src) { console.log(`SKIP ${code}: video file "${doc.video_file}" not found in the content library`); process.exitCode = 1; continue }
    fs.mkdirSync(path.dirname(local), { recursive: true }); fs.copyFileSync(src, local)
  }
  // A class already uploaded to the private bucket (scripts/upload-videos.mjs) keeps that address.
  const { data: had } = await must(() => db.from('day0_segments').select('video_url').eq('lesson_group', code).limit(1))
  const videoUrl = had?.[0]?.video_url?.startsWith('supabase://') ? had[0].video_url : `/day0-local/${code.toLowerCase()}.mp4`

  const segRows = doc.parts.map((p, i) => ({
    key: p.key, lesson_group: code, position: i + 1, lesson_code: code, title: p.title, summary: '',
    video_url: videoUrl, video_start_s: p.start_s, video_end_s: p.end_s, pdf_url: '',
    concepts: p.concepts.map((c) => ({ key: c.key, title: c.title, revisit: { startS: c.start_s, endS: c.end_s }, noteSheet: '', questions: p.questions.filter((q) => q.concept === c.key).length })),
    notes: [], updated_at: new Date().toISOString(),
  }))
  await must(() => db.from('day0_segments').upsert(segRows, { onConflict: 'key' }))
  // A part that is no longer in the file (a lesson that used to be split) is removed, so the lesson is exactly what the file says.
  await must(() => db.from('day0_segments').delete().eq('lesson_group', code).not('key', 'in', `(${segRows.map((r) => r.key).join(',')})`))

  const all = doc.parts.flatMap((p) => p.questions.map((q) => ({ p, q })))
  const { data: existing } = await must(() => db.from('day0_questions').select('id, source_code').in('source_code', all.map((x) => x.q.id)))
  const have = new Map((existing ?? []).map((r) => [r.source_code, r.id]))
  const row = ({ p, q }) => ({
    origin: 'test-setter', qtype: q.qtype, subtopic: (p.concepts.find((c) => c.key === q.concept)?.title ?? code).slice(0, 200),
    question_text: q.question, option_a: q.options[0], option_b: q.options[1], option_c: q.options[2], option_d: q.options[3],
    correct_option: q.correct, explanation: q.explanation, use_in: 'segment', is_approved: approve, approved_at: approve ? new Date().toISOString() : null,
    segment_key: p.key, concept_key: q.concept, source_code: q.id, exam_label: q.label === 'pyq' ? q.pyq_id : 'Practice question',
  })
  const fresh = all.filter((x) => !have.has(x.q.id)).map(row)
  for (let i = 0; i < fresh.length; i += 50) await must(() => db.from('day0_questions').insert(fresh.slice(i, i + 50)))
  for (const x of all.filter((x) => have.has(x.q.id))) await must(() => db.from('day0_questions').update(row(x)).eq('id', have.get(x.q.id)))

  // The task opens only when its questions are approved.
  await must(() => db.from('tournament_tasks').update({ status: approve ? 'ready' : 'draft' }).eq('code', code))
  console.log(`${code}: ${segRows.length} part(s), ${all.length} questions (${fresh.length} new, ${all.length - fresh.length} updated), ${approve ? 'APPROVED FOR DEV, task open' : 'draft, task closed'}`)
}
