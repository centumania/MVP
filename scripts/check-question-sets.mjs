// check-question-sets.mjs — the gate for the test-setter agent. No file reaches the site unless this passes.
//
//   node scripts/check-question-sets.mjs coverage              what every 7 AM test must cover, and what is ready
//   node scripts/check-question-sets.mjs segment <CODE>        check content/segments/<CODE>.json
//   node scripts/check-question-sets.mjs daily <YYYY-MM-DD>    check content/daily-tests/<date>.json (the test on that morning)
//   node scripts/check-question-sets.mjs all                   check every file that exists
//
// Rules it enforces (owner, 18 Dec 2026):
//   segment : one part = the whole masterclass, start to end (owner, 19 Dec 2026: no splitting), at least 1 question a minute
//   daily   : 25 questions = 15 from Paper II (statement or assertion-reason only) + 10 from Paper I,
//             all on the PREVIOUS day's topics of that paper
//   both    : four different options, one correct, an explanation, a source; nothing is called a PYQ
//             unless its id is in the PYQ master database with a verified official key
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const C = (...p) => path.join(ROOT, 'content', ...p)
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))
const pad = (n) => String(n).padStart(2, '0')

export const DAILY = { p2: 15, p1: 10 }
export const P2_TYPES = ['statement', 'assertion_reason']
const TYPES = ['standard', 'statement', 'assertion_reason', 'conceptual', 'application', 'tricky']
// No minimum length (owner, 19 Dec 2026): a masterclass is never trimmed, joined or split.
// The whole class is one task, however long it runs; a short class still needs 1 question a minute.
// Phrases left by the old auto-generator: an option built this way is not a real distractor.
const JUNK = [/the exact inverse of/i, /^neither .* nor .* govern/i, /only holds under zero-energy/i, /which of the following statements accurately describes a verified/i]

const schedule = fs.existsSync(C('schedule.json')) ? read(C('schedule.json')) : { days: [], tasks: [] }
const calendar = fs.existsSync(C('calendar.json')) ? read(C('calendar.json')) : {}
const topicsOn = (paper, day) => schedule.tasks.filter((t) => t.course_key === paper && t.day_no === day && t.kind !== 'mock' && t.kind !== 'drill' && t.status !== 'to_build' && t.code).map((t) => t.code)
const addDays = (date, n) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
// The two papers start on different dates, so the test is keyed by calendar date, not by day number.
export function dayNoOn(paper, date) {
  const c = calendar[paper]; if (!c || date < c.starts_on) return 0
  if ((c.pause_dates ?? []).includes(date)) return 0
  let n = 0
  for (let d = c.starts_on; d <= date; d = addDays(d, 1)) if (!(c.pause_dates ?? []).includes(d)) n++
  return n <= lastDay(paper) ? n : 0
}
/** What the test on the morning of `date` asks about: the topics each paper taught the day before. */
export const coversOn = (date) => Object.fromEntries(['p1', 'p2'].map((p) => [p, topicsOn(p, dayNoOn(p, addDays(date, -1)))]))
function lastDay(paper) { return lastDayOf(paper) }
const lastDayOf = (paper) => Math.max(0, ...schedule.days.filter((d) => d.course_key === paper).map((d) => d.day_no))

// PYQ ids whose official key is published, read from the audit document.
let pyqIds = null
function verifiedPyq(id) {
  if (!pyqIds) {
    pyqIds = new Map()
    const f = path.join(ROOT, 'docs', 'PYQ-MASTER-DATABASE-2024-2026.md')
    if (fs.existsSync(f)) for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      const m = line.match(/^\| `(PYQ-[A-Z0-9-]+-Q\d{3})` \|(.*)$/)
      if (!m) continue
      const cells = m[2].split('|').map((x) => x.trim())
      pyqIds.set(m[1], { key: /\*\*[A-D]\*\*/.test(cells[3] ?? ''), gap: /OCR_SPLIT_GAP/.test(line) })
    }
  }
  return pyqIds.get(id)
}

export function checkQuestion(q, where) {
  const e = [], at = `${where} ${q?.id ?? '(no id)'}`
  if (!q || typeof q !== 'object') return [`${where}: not a question object`]
  if (!q.id) e.push(`${at}: no id`)
  if (!TYPES.includes(q.qtype)) e.push(`${at}: qtype "${q.qtype}" is not one of ${TYPES.join(', ')}`)
  if (typeof q.question !== 'string' || q.question.trim().length < 15) e.push(`${at}: question text missing or too short`)
  if (!Array.isArray(q.options) || q.options.length !== 4) e.push(`${at}: needs exactly 4 options`)
  else {
    const o = q.options.map((x) => String(x).trim().toLowerCase())
    if (o.some((x) => !x)) e.push(`${at}: an option is empty`)
    if (new Set(o).size !== 4) e.push(`${at}: two options are the same`)
    for (const x of q.options) if (JUNK.some((r) => r.test(String(x)))) e.push(`${at}: an option is auto-generator filler ("${String(x).slice(0, 40)}…")`)
  }
  if (JUNK.some((r) => r.test(String(q.question ?? '')))) e.push(`${at}: the question is auto-generator filler`)
  if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct > 3) e.push(`${at}: correct must be 0, 1, 2 or 3`)
  if (typeof q.explanation !== 'string' || q.explanation.trim().length < 20) e.push(`${at}: explanation missing or too short`)
  if (typeof q.source_ref !== 'string' || !q.source_ref.trim()) e.push(`${at}: no source_ref`)
  if (/\([a-dA-D]\)/.test(String(q.explanation ?? ''))) e.push(`${at}: the explanation names an option by letter; the site shuffles options, so say what the option says`)
  if (!q.topic) e.push(`${at}: no topic code`)
  if (q.label === 'pyq') {
    const hit = q.pyq_id ? verifiedPyq(q.pyq_id) : null
    if (!q.pyq_id) e.push(`${at}: labelled pyq without a pyq_id`)
    else if (!hit) e.push(`${at}: pyq_id ${q.pyq_id} is not in the PYQ master database`)
    else if (!hit.key) e.push(`${at}: ${q.pyq_id} has no published official key, so it cannot be called a PYQ`)
    else if (hit.gap) e.push(`${at}: ${q.pyq_id} is an OCR gap; its wording has not been read from the paper`)
    else if (q.wording_checked !== true) e.push(`${at}: ${q.pyq_id} wording not checked against the paper image (wording_checked must be true)`)
  } else if (q.label !== 'practice') e.push(`${at}: label must be "practice" or "pyq"`)
  if (q.qtype === 'assertion_reason' && !/assertion/i.test(q.question ?? '')) e.push(`${at}: assertion_reason question does not state an Assertion and a Reason`)
  if (q.qtype === 'statement' && !/(statement|\b1\.|\(1\)|\bI\.)/i.test(q.question ?? '')) e.push(`${at}: statement question does not list numbered statements`)
  return e
}

export function checkSegmentFile(doc, code) {
  const e = []
  if (doc.code !== code) e.push(`code is "${doc.code}", expected "${code}"`)
  if (!Number.isFinite(doc.video_seconds) || doc.video_seconds <= 0) e.push('video_seconds missing: the real length of the video must be measured, not guessed')
  if (!Array.isArray(doc.parts) || !doc.parts.length) return [...e, 'no parts']
  if (doc.parts.length !== 1) e.push(`${doc.parts.length} parts: a masterclass is one task, start to end, not split (owner, 19 Dec 2026)`)
  const ids = new Set()
  let cursor = 0
  doc.parts.forEach((p, i) => {
    const at = `part ${i + 1}`, len = p.end_s - p.start_s
    if (!(len > 0)) e.push(`${at}: end_s must be after start_s`)
    if (p.start_s > cursor) e.push(`${at}: gap in the video between ${cursor}s and ${p.start_s}s`)
    cursor = Math.max(cursor, p.end_s)
    const need = Math.ceil(len / 60), have = (p.questions ?? []).length
    if (have < need) e.push(`${at}: ${have} questions for ${need} minutes, needs at least ${need}`)
    if (!Array.isArray(p.concepts) || !p.concepts.length) e.push(`${at}: no concepts`)
    // Where each concept is taught: a student who misses it is sent back to these seconds.
    for (const c of p.concepts ?? []) {
      if (!Number.isInteger(c.start_s) || !Number.isInteger(c.end_s)) e.push(`${at} concept "${c.key}": needs whole-second start_s and end_s`)
      else if (c.start_s < p.start_s || c.end_s > p.end_s || c.end_s - c.start_s < 30) e.push(`${at} concept "${c.key}": its range ${c.start_s}–${c.end_s} must lie inside the part and be at least 30 seconds`)
    }
    for (const q of p.questions ?? []) {
      e.push(...checkQuestion(q, at))
      if (ids.has(q.id)) e.push(`${at} ${q.id}: id used twice`)
      ids.add(q.id)
      if (q.topic !== code) e.push(`${at} ${q.id}: topic "${q.topic}" does not match ${code}`)
      if (p.concepts && !p.concepts.some((c) => c.key === q.concept)) e.push(`${at} ${q.id}: concept "${q.concept}" is not one of this part's concepts`)
    }
  })
  if (Number.isFinite(doc.video_seconds) && cursor < doc.video_seconds - 5) e.push(`the parts stop at ${cursor}s but the video is ${doc.video_seconds}s long`)
  return e
}

export function checkDailyFile(doc, day, topics = coversOn(day)) {
  const e = []
  if (doc.date !== day) e.push(`date is ${doc.date}, expected ${day}`)
  const qs = Array.isArray(doc.questions) ? doc.questions : []
  const ids = new Set()
  for (const paper of ['p2', 'p1']) {
    const mine = qs.filter((q) => q.paper === paper), want = topics[paper].length ? DAILY[paper] : 0
    if (mine.length !== want) e.push(`${paper === 'p2' ? 'Paper II' : 'Paper I'}: ${mine.length} questions, needs exactly ${want}${want ? '' : ' (no topics were taught the day before)'}`)
    for (const q of mine) {
      if (!topics[paper].includes(q.topic)) e.push(`${q.id}: topic ${q.topic} was not taught the day before in ${paper} (${topics[paper].join(', ') || 'nothing'})`)
      if (paper === 'p2' && !P2_TYPES.includes(q.qtype)) e.push(`${q.id}: Paper II questions must be statement or assertion-reason, this is "${q.qtype}"`)
    }
    const used = new Set(mine.map((q) => q.topic))
    for (const t of topics[paper]) if (want && !used.has(t)) e.push(`${paper}: no question on ${t}, every topic of the day before needs at least one`)
  }
  for (const q of qs) {
    e.push(...checkQuestion(q, day))
    if (ids.has(q.id)) e.push(`${q.id}: id used twice`)
    ids.add(q.id)
    if (q.paper !== 'p1' && q.paper !== 'p2') e.push(`${q.id}: paper must be p1 or p2`)
  }
  return e
}

function coverage() {
  const codes = [...new Set(schedule.tasks.filter((t) => t.kind !== 'mock' && t.kind !== 'drill' && t.code).map((t) => t.code))]
  const have = new Set(fs.existsSync(C('segments')) ? fs.readdirSync(C('segments')).map((f) => f.replace(/\.json$/, '')) : [])
  const start = Object.values(calendar).map((c) => c.starts_on).sort()[0]
  console.log(`Paper I: ${lastDay('p1')} days from ${calendar.p1?.starts_on}. Paper II: ${lastDay('p2')} days from ${calendar.p2?.starts_on}. ${codes.length} topics. Segment files ready: ${codes.filter((c) => have.has(c)).length}/${codes.length}.\n`)
  console.log('Test date  | P2 day | Paper II topics of the day before (15 Q)         | P1 day | Paper I topics of the day before (10 Q) | File')
  for (let date = addDays(start, 1), idle = 0; idle < 3; date = addDays(date, 1)) {
    const y = addDays(date, -1), d2 = dayNoOn('p2', y), d1 = dayNoOn('p1', y), t = coversOn(date)
    if (!d1 && !d2) { idle++; continue }
    idle = 0
    const f = C('daily-tests', `${date}.json`)
    console.log(`${date} | ${d2 ? 'D' + pad(d2) : ' — '}    | ${(t.p2.join(', ') || '— none —').padEnd(48)} | ${d1 ? 'D' + pad(d1) : ' — '}    | ${(t.p1.join(', ') || '— none —').padEnd(39)} | ${fs.existsSync(f) ? 'written' : 'not written'}`)
  }
}

function report(name, errs) {
  if (errs.length) { console.log(`FAIL ${name} (${errs.length})`); for (const x of errs) console.log('  - ' + x) } else console.log(`PASS ${name}`)
  return errs.length
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const [mode, arg] = process.argv.slice(2)
  let bad = 0
  if (mode === 'coverage') coverage()
  else if (mode === 'segment') bad += report(`segment ${arg}`, checkSegmentFile(read(C('segments', `${arg}.json`)), arg))
  else if (mode === 'daily') bad += report(`daily test, ${arg}`, checkDailyFile(read(C('daily-tests', `${arg}.json`)), arg))
  else if (mode === 'all') {
    for (const f of fs.existsSync(C('segments')) ? fs.readdirSync(C('segments')).filter((x) => x.endsWith('.json')) : []) { const code = f.replace(/\.json$/, ''); bad += report(`segment ${code}`, checkSegmentFile(read(C('segments', f)), code)) }
    for (const f of fs.existsSync(C('daily-tests')) ? fs.readdirSync(C('daily-tests')).filter((x) => /^\d{4}-\d\d-\d\d\.json$/.test(x)) : []) { const day = f.slice(0, 10); bad += report(`daily test, ${day}`, checkDailyFile(read(C('daily-tests', f)), day)) }
  } else { console.log('usage: coverage | segment <CODE> | daily <N> | all'); process.exit(2) }
  process.exit(bad ? 1 : 0)
}
