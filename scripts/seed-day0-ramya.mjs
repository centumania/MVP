// Seeds the Day 0 "Nila" segments from the finished Polity lesson POL-05
// (Fundamental Rights) and maps the already-approved Day 0 questions to them.
//
// Nothing is invented here:
//   • segment and concept timestamps come from the lesson's own narration timing
//     file (POL-05_master_timing.json: block start/end and word-level times);
//   • notes are the note sheets already in day0_config (from the site lesson);
//   • questions are the approved day0_questions rows (same site lesson).
// The only editorial step is the table below that says which block teaches
// which concept and which questions test it.
//
// Run:  node scripts/seed-day0-ramya.mjs [path-to-master-timing.json] [--video-url <url>] [--sql-only]
// Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local
// (the project they point at is the one that gets seeded).
import fs from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const args = process.argv.slice(2)
const flag = (name) => { const i = args.indexOf(name); return i > -1 ? args[i + 1] : undefined }
const timingPath = args.find((a) => a.endsWith('.json')) ??
  'C:/Users/SUPER/.gemini/antigravity/scratch/centumania-polity/topics/POL-05-fundamental-rights/audio_timing/POL-05_master_timing.json'
const videoUrl = flag('--video-url') ?? ''

const timing = JSON.parse(fs.readFileSync(timingPath, 'utf8'))
const block = (id) => { const b = timing.blocks.find((x) => x.block_id === id); if (!b) throw new Error(`no ${id}`); return b }
const wordStart = (id, re) => { const w = block(id).words.find((x) => re.test(x.word)); if (!w) throw new Error(`no word ${re} in ${id}`); return w.start }

// concept → the stretch of video that teaches it, the note sheet that covers it,
// and the questions (matched by an unmistakable phrase) that test it.
const PLAN = [
  { key: 's1', title: 'Part III, the State and the Right to Equality', summary: 'What Part III guarantees and to whom, Articles 12–13, and the Right to Equality (Articles 14–18).',
    from: 'block_001', to: 'block_004', noteSheets: [0, 1],
    concepts: [
      { title: 'Part III at a glance: six rights, citizens and foreigners, emergency', range: ['block_001'], sheet: 0,
        q: ['Magna Carta of India', 'still enforceable in Indian courts', 'spans Articles 14-18', 'available to foreigners include', 'suspended during a National Emergency', 'Originally the Constitution had seven', 'six Fundamental Rights, not seven', 'Article 31 today guarantees'] },
      { title: 'Article 12 (the State) and Article 13 (judicial review)', range: ['block_002'], sheet: 0,
        q: ['Article 13 declares laws inconsistent', 'Judicial review of legislation flows'] },
      { title: 'Articles 14 and 15: equality before law and non-discrimination', range: ['block_003'], sheet: 1,
        q: ['Article 14 protects foreigners', 'forbids discrimination on five grounds', 'is borrowed from the USA'] },
      { title: 'Articles 16, 17 and 18: public employment, untouchability, titles', range: ['block_004'], sheet: 1,
        q: ['Article 17 binds even private', 'Rai Bahadur'] },
    ] },
  { key: 's2', title: 'Right to Freedom and personal liberty', summary: 'Article 19 freedoms, the Article 20 and 22 safeguards, and Articles 21 and 21A.',
    from: 'block_005', to: 'block_007', noteSheets: [1],
    concepts: [
      { title: 'Article 19: the six freedoms and their restrictions', range: ['block_005'], sheet: 1,
        q: ['Reasonable restrictions on Article 19', 'presently guarantees seven freedoms', 'freedom deleted from Article 19'] },
      { title: 'Articles 20 and 22: conviction safeguards, arrest and preventive detention', range: ['block_006'], sheet: 1,
        q: ['double jeopardy', 'bars retrospective criminal legislation', 'produced before a magistrate within 24 hours', 'Under preventive detention'] },
      { title: 'Articles 21 and 21A: life, liberty, privacy and education', range: ['block_007'], sheet: 1,
        q: ['Article 21A came through', 'became the most expansive', 'right to privacy is today'] },
    ] },
  { key: 's3', title: 'Constitutional remedies and the five writs', summary: 'Article 32, the five writs, and the Supreme Court versus High Court writ jurisdiction.',
    from: 'block_011', to: 'block_012', noteSheets: [3, 2],
    concepts: [
      { title: 'Article 32: the right to constitutional remedies', range: ['block_011'], endAt: ['block_011', /^Habeas/], sheet: 2,
        q: ['guarantor of Fundamental Rights', 'Ambedkar called Article 32', 'by Jawaharlal Nehru', 'Article 32 is itself a Fundamental Right. /', 'go straight to the Supreme Court'] },
      { title: 'The five writs: what each one does', range: ['block_011'], startAt: ['block_011', /^Habeas/], sheet: 3,
        q: ['greatest safeguard of personal liberty', 'Mandamus means', 'QUASHES an order', 'cannot be issued against administrative', 'By what authority', 'ministerial or clerical office', 'preventive while Certiorari is curative', 'borrowed from Britain', 'lies even against private individuals', 'production of a detained person', 'Certiorari means "to forbid"'] },
      { title: 'Supreme Court (Article 32) versus High Court (Article 226); Articles 33–34', range: ['block_012'], sheet: 3,
        q: ['only for FR violations', 'wider than the Supreme Court', 'narrower than a civilian', 'Martial law is dealt with'] },
    ] },
]

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l))
  .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]))
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const { data: cfg } = await db.from('day0_config').select('data').eq('id', 1).single()
const sheets = cfg?.data?.notes?.sections ?? []
if (sheets.length < 4) throw new Error('Note sheets are not seeded (run migration 037 first).')
const { data: allQ, error: qErr } = await db.from('day0_questions').select('id, question_text').eq('origin', 'lesson:polity-constitution-rights')
if (qErr) throw qErr
const flat = (s) => s.replace(/\n/g, ' / ').replace(/(Assertion \(A\)|Reason \(R\)|Statement (?:I{1,2}|A|B)):\s*/g, '')

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const segments = [], qUpdates = []
PLAN.forEach((seg, si) => {
  const startS = Math.floor(block(seg.from).start_sec), endS = Math.ceil(block(seg.to).end_sec)
  const concepts = seg.concepts.map((c, ci) => {
    const key = `${seg.key}-c${ci + 1}`
    const s = c.startAt ? wordStart(...c.startAt) : block(c.range[0]).start_sec
    const e = c.endAt ? wordStart(...c.endAt) : block(c.range[c.range.length - 1]).end_sec
    for (const phrase of c.q) {
      const hits = allQ.filter((q) => flat(q.question_text).includes(phrase))
      if (hits.length !== 1) throw new Error(`"${phrase}" matches ${hits.length} questions`)
      if (qUpdates.some((u) => u.id === hits[0].id)) throw new Error(`"${phrase}" question mapped twice`)
      qUpdates.push({ id: hits[0].id, text: hits[0].question_text, segment_key: seg.key, concept_key: key })
    }
    return { key, title: c.title, revisit: { startS: Math.floor(s), endS: Math.ceil(e) }, noteSheet: sheets[c.sheet].name, questions: c.q.length }
  })
  segments.push({
    key: seg.key, position: si + 1, lesson_code: timing.topic_id, title: seg.title, summary: seg.summary,
    video_url: videoUrl, video_start_s: startS, video_end_s: endS, pdf_url: '',
    concepts, notes: seg.noteSheets.map((i) => sheets[i]),
  })
  console.log(`\n${seg.key} ${seg.title}  ${clock(startS)}–${clock(endS)}`)
  for (const c of concepts) console.log(`  ${c.key} ${clock(c.revisit.startS)}–${clock(c.revisit.endS)}  ${c.questions} q  ${c.title}  [notes: ${c.noteSheet}]`)
})
console.log(`\n${qUpdates.length} of ${allQ.length} questions mapped to segments`)

// SQL copy for production (applied only on the owner's go-ahead).
const lit = (v) => `'${String(v).replace(/'/g, "''")}'`
const sql = [
  '-- 039_day0_ramya_seed.sql — generated by scripts/seed-day0-ramya.mjs. Do not edit by hand.',
  '-- Day 0 segments for POL-05 (Fundamental Rights) and the question → concept mapping.',
  ...segments.map((s) => `INSERT INTO public.day0_segments (key, position, lesson_code, title, summary, video_start_s, video_end_s, concepts, notes)
VALUES (${lit(s.key)}, ${s.position}, ${lit(s.lesson_code)}, ${lit(s.title)}, ${lit(s.summary)}, ${s.video_start_s}, ${s.video_end_s}, ${lit(JSON.stringify(s.concepts))}::jsonb,
  (SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM public.day0_config c, jsonb_array_elements(c.data->'notes'->'sections') WITH ORDINALITY t(e, ord) WHERE c.id = 1 AND e->>'name' IN (${s.notes.map((n) => lit(n.name)).join(', ')}))
) ON CONFLICT (key) DO UPDATE SET position = EXCLUDED.position, lesson_code = EXCLUDED.lesson_code, title = EXCLUDED.title, summary = EXCLUDED.summary,
  video_start_s = EXCLUDED.video_start_s, video_end_s = EXCLUDED.video_end_s, concepts = EXCLUDED.concepts, notes = EXCLUDED.notes, updated_at = now();`),
  ...qUpdates.map((u) => `UPDATE public.day0_questions SET segment_key = ${lit(u.segment_key)}, concept_key = ${lit(u.concept_key)} WHERE origin = 'lesson:polity-constitution-rights' AND question_text = ${lit(u.text)};`),
  '',
].join('\n')
fs.writeFileSync('supabase/migrations/039_day0_ramya_seed.sql', sql)
console.log('wrote supabase/migrations/039_day0_ramya_seed.sql')

if (!args.includes('--sql-only')) {
  for (const s of segments) {
    const row = { ...s, updated_at: new Date().toISOString() }
    if (!videoUrl) delete row.video_url // keep whatever the admin has set
    const { error } = await db.from('day0_segments').upsert(row, { onConflict: 'key' })
    if (error) throw error
  }
  await db.from('day0_questions').update({ segment_key: null, concept_key: null }).not('segment_key', 'is', null)
  for (const u of qUpdates) {
    const { error } = await db.from('day0_questions').update({ segment_key: u.segment_key, concept_key: u.concept_key }).eq('id', u.id)
    if (error) throw error
  }
  console.log(`seeded ${new URL(env.NEXT_PUBLIC_SUPABASE_URL).host}`)
}
