// measure-videos.mjs — reads the length of every finished class video on this computer and writes
// content/video-durations.json ({ CODE: seconds }). repack-days.mjs packs the days from it.
//   node scripts/measure-videos.mjs
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCRATCH = 'C:/Users/SUPER/.gemini/antigravity/scratch'
const walk = (dir, depth, out = []) => {
  if (depth < 0 || !fs.existsSync(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue
    const p = dir + '/' + e.name
    if (e.isDirectory()) walk(p, depth - 1, out); else if (/\.mp4$/i.test(e.name)) out.push(p)
  }
  return out
}
const seconds = (f) => { try { return Math.round(Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim())) } catch { return 0 } }

const found = [] // [code, file]
// 1. the content library: <Subject>/<CODE>_<name>/Videos/*.mp4 (a folder may hold parts: POL-12A, POL-12B)
for (const f of walk('D:/CentuMania_Content_Library', 3)) {
  const m = f.match(/\/([A-Za-z0-9]+(?:-[A-Za-z0-9]+)?)_[^/]*\/Videos\/([^/]+)$/); if (!m) continue
  const part = m[2].match(/^([A-Z]+-\d+[A-Z])-/)
  found.push([part ? part[1] : m[1], f])
}
// 2. science chapters and history renders: the code starts the file name
for (const f of [...walk(SCRATCH + '/centumania-science/outputs/chapters', 2), ...walk(SCRATCH + '/centumania-history/video-engine/out', 0)]) {
  const m = path.basename(f).match(/^([A-Z]+-\d+)-.*Masterclass.*1080p\.mp4$/); if (m) found.push([m[1], f])
}
// 3. Modern History: courses/modern-history/production/<V..>/render/<V..>-draft-full.mp4; V02A + V02B together are V02
const MH = path.join(ROOT, '..', '..', 'courses', 'modern-history', 'production').replace(/\\/g, '/')
const parts = {}
if (fs.existsSync(MH)) for (const d of fs.readdirSync(MH)) {
  const f = `${MH}/${d}/render/${d}-draft-full.mp4`; if (!fs.existsSync(f)) continue
  const code = d.replace(/^([VM]\d+)[A-Z]$/, '$1'); (parts[code] ??= []).push(f)
}
const dur = {}
for (const [code, f] of found) { const s = seconds(f); if (s > (dur[code] ?? 0)) dur[code] = s }
for (const [code, files] of Object.entries(parts)) dur[code] = files.reduce((n, f) => n + seconds(f), 0)
const sorted = Object.fromEntries(Object.entries(dur).filter(([, s]) => s > 0).sort(([a], [b]) => a.localeCompare(b)))
fs.writeFileSync(path.join(ROOT, 'content', 'video-durations.json'), JSON.stringify(sorted, null, 1) + '\n')
const plan = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'schedule.json'), 'utf8'))
const lessons = plan.tasks.filter((t) => t.code && (t.kind === 'class' || t.kind === 'science'))
const none = lessons.filter((t) => !sorted[t.code])
console.log(`${Object.keys(sorted).length} class videos measured, ${(Object.values(sorted).reduce((a, b) => a + b, 0) / 3600).toFixed(1)} hours`)
for (const ck of ['p2', 'p1']) console.log(`${ck}: ${lessons.filter((t) => t.course_key === ck && sorted[t.code]).length} of ${lessons.filter((t) => t.course_key === ck).length} lessons have a video; without: ${none.filter((t) => t.course_key === ck).map((t) => t.code).join(' ')}`)
