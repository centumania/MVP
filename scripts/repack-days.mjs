// repack-days.mjs — re-flows one paper's study days so no day holds more than a set amount of class video.
// Owner, 26 Dec 2026: one day covers both papers, 4 to 5 hours of watching (Paper II up to 3 h, Paper I up to 1.5 h)
// plus 1 hour of revision from the notes and questions under each class.
//
//   node scripts/repack-days.mjs p2 --cap 3 --from 4          rewrite content/schedule.json
//   node scripts/repack-days.mjs p2 --cap 3 --from 4 --dry    print the new days, write nothing
//
// The order of classes is never changed and no class is dropped, trimmed, joined or split: classes only move
// to an earlier or later day. Days before --from are left as they are. Test, mock and revision days stay whole
// and follow the study days. A class with no measured video (content/video-durations.json) is counted as
// --guess minutes (default 15) and listed, so the guess is visible.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const C = (f) => path.join(ROOT, 'content', f)
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1] }
const course = args[0], cap = Number(opt('cap', 3)) * 3600, from = Number(opt('from', 4)), guess = Number(opt('guess', 15)) * 60, dry = args.includes('--dry')
if (!['p1', 'p2'].includes(course)) { console.log('usage: node scripts/repack-days.mjs <p1|p2> --cap <hours> --from <day> [--guess <minutes>] [--dry]'); process.exit(2) }

const plan = JSON.parse(fs.readFileSync(C('schedule.json'), 'utf8'))
const dur = JSON.parse(fs.readFileSync(C('video-durations.json'), 'utf8'))
const SUBJECT = { POL: 'Polity', GEO: 'Geography', ANC: 'Ancient history', MV: 'Medieval history', MED: 'Medieval history', V: 'Modern history', M: 'Modern history',
  ECON: 'Economics', WLD: 'World history', BIO: 'Biology', CHM: 'Chemistry', PHY: 'Physics', PUD: 'Puducherry special', PI: 'India after 1947', STAT: 'Statistics',
  ENV: 'Environment', COM: 'Commerce', MATH: 'Degree maths', SCI: 'Science revision', CA: 'Current affairs' }
const subjectOf = (t) => { const p = (t.code ?? '').match(/^[A-Z]+/)?.[0]; return p ? SUBJECT[p] ?? p : null }
const isLesson = (t) => t.kind === 'class' || t.kind === 'science'
const secs = (t) => (isLesson(t) ? dur[t.code] ?? guess : 0)

const mine = (x) => x.course_key === course
const days = plan.days.filter(mine).sort((a, b) => a.day_no - b.day_no)
const tasks = plan.tasks.filter(mine).sort((a, b) => a.day_no - b.day_no || a.position - b.position)
const kindOf = Object.fromEntries(days.map((d) => [d.day_no, d]))
const keep = tasks.filter((t) => t.day_no < from)
const flow = tasks.filter((t) => t.day_no >= from && kindOf[t.day_no].kind === 'study')
const tailDays = days.filter((d) => d.day_no >= from && d.kind !== 'study')

const packed = [] // [{ tasks, s }]
for (const t of flow) {
  const s = secs(t); let d = packed.at(-1)
  if (!d || (s > 0 && d.s + s > cap && d.s > 0)) packed.push((d = { tasks: [], s: 0 }))
  d.tasks.push(t); d.s += s
}
const title = (ts) => { const names = [...new Set(ts.map(subjectOf).filter(Boolean))]; return names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0] ?? ts[0].title }

const newDays = days.filter((d) => d.day_no < from).map((d) => ({ ...d })), newTasks = keep.map((t) => ({ ...t }))
let n = from - 1
for (const d of packed) { n++; newDays.push({ course_key: course, day_no: n, title: title(d.tasks), kind: 'study' }); d.tasks.forEach((t, i) => newTasks.push({ ...t, day_no: n, position: i + 1 })) }
for (const td of tailDays) { n++; newDays.push({ ...td, day_no: n }); tasks.filter((t) => t.day_no === td.day_no).forEach((t, i) => newTasks.push({ ...t, day_no: n, position: i + 1 })) }
if (newTasks.length !== tasks.length) throw new Error(`task count changed: ${tasks.length} -> ${newTasks.length}`)

const h = (s) => (s / 3600).toFixed(1) + ' h'
for (const d of newDays.filter((x) => x.day_no >= from)) {
  const ts = newTasks.filter((t) => t.day_no === d.day_no)
  console.log(`Day ${String(d.day_no).padStart(2)}  ${h(ts.reduce((a, t) => a + secs(t), 0)).padStart(5)}  ${d.title}: ${ts.map((t) => t.code || t.kind).join(' ')}`)
}
const guessed = flow.filter((t) => isLesson(t) && !dur[t.code])
console.log(`${course}: ${days.length} days -> ${newDays.length} days. ${tasks.length} tasks kept. Counted as ${guess / 60} min each (no video measured): ${guessed.map((t) => t.code).join(' ') || 'none'}`)
if (dry) process.exit(0)
plan.days = [...plan.days.filter((x) => !mine(x)), ...newDays].sort((a, b) => a.course_key.localeCompare(b.course_key) || a.day_no - b.day_no)
plan.tasks = [...plan.tasks.filter((x) => !mine(x)), ...newTasks].sort((a, b) => a.course_key.localeCompare(b.course_key) || a.day_no - b.day_no || a.position - b.position)
fs.writeFileSync(C('schedule.json'), JSON.stringify(plan))
console.log('content/schedule.json written')
