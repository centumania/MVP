// load-notes.mjs — attaches the one-liners and MCQs made with a class (its lesson pack) to that class as its notes.
//
//   node scripts/load-notes.mjs POL-01 POL-02        dev database (.env.local)
//   node scripts/load-notes.mjs POL-01 --live        production (.env.production.local), after the owner has seen it on dev
//   node scripts/load-notes.mjs POL-01 --dry         write the HTML to the scratch folder given by --out=<dir>, load nothing
//
// Source: D:/CentuMania_Content_Library/<Subject>/<CODE>_*/One-Liners/<CODE>_COMPLETE_LESSON_PACK.md
// Kept: the teaching units and deep-dive sections (the one-liners) and the practice question bank (the MCQs).
// Left out: production sections (source maps, correction logs against other books, narration scripts).
// Only day0_segments.notes is written. Nothing else about the class changes. Re-runnable.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const LIBRARY = 'D:/CentuMania_Content_Library'
const args = process.argv.slice(2), live = args.includes('--live'), dry = args.includes('--dry')
const out = args.find((a) => a.startsWith('--out='))?.slice(6)
const codes = args.filter((a) => !a.startsWith('--'))
if (codes.length === 0) { console.log('usage: node scripts/load-notes.mjs <CODE> [<CODE>…] [--live] [--dry --out=<dir>]'); process.exit(2) }

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
// bold, italic, code; record ids in backticks inside brackets are production references and are dropped
const inline = (s) => esc(s)
  .replace(/\s*\((?:`[A-Z]{1,4}-?[0-9A-Z-]*`(?:,\s*|\s*[–-]\s*)?)+\)/g, '')
  .replace(/`([^`]+)`/g, '<b>$1</b>')
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<i>$2</i>')
const cleanHeading = (h) => h.replace(/\s*\([^)]*`[^)]*\)/g, '').replace(/\s*\((?:Direct Audio Audit|Ready for)[^)]*\)/gi, '').replace(/`/g, '').replace(/\s+:/g, ':').trim()

/** A small markdown-to-HTML pass for the shapes the lesson packs use: headings, lists, tables, quotes, paragraphs. */
function toHtml(lines) {
  const o = []; let i = 0
  const closeLists = (stack, depth) => { while (stack.length > depth) o.push(`</li></${stack.pop()}>`) }
  const stack = []   // open list tags by depth
  let openLi = false
  const endLists = () => { closeLists(stack, 0); openLi = false }
  while (i < lines.length) {
    const raw = lines[i], line = raw.trimEnd()
    if (!line.trim() || /^---+$/.test(line.trim())) { i++; continue }
    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    if (h) { endLists(); const t = cleanHeading(h[2]); o.push(h[1].length <= 2 ? `<div class="rd-h" style="font-size:15px;margin-top:16px">${inline(t)}</div>` : `<div class="rd-h" style="margin-top:12px">${inline(t)}</div>`); i++; continue }
    if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      endLists()
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
      const head = cells(line); i += 2; const rows = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) { rows.push(cells(lines[i])); i++ }
      o.push(`<table class="rd-table"><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`)
      continue
    }
    const li = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(raw)
    if (li) {
      const depth = Math.floor(li[1].replace(/\t/g, '  ').length / 2) + 1, tag = /\d/.test(li[2]) ? 'ol' : 'ul'
      if (stack.length > depth) closeLists(stack, depth)
      if (stack.length === depth) o.push('</li>')
      while (stack.length < depth) { o.push(`<${tag} style="margin:4px 0 4px 18px;list-style:${tag === 'ol' ? 'decimal' : 'disc'}">`); stack.push(tag) }
      o.push(`<li>${inline(li[3])}`); openLi = true; i++
      continue
    }
    if (/^\s*>/.test(line)) { endLists(); const q = []; while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, '')); i++ } o.push(`<div class="rd-box">${q.map(inline).join('<br>')}</div>`); continue }
    if (openLi && /^\s{2,}\S/.test(raw)) { o.push(`<br>${inline(line.trim())}`); i++; continue }   // a list item's continuation line
    endLists(); o.push(`<p style="margin:6px 0">${inline(line.trim())}</p>`); i++
  }
  endLists()
  return o.join('\n')
}

/** The made MCQs: each question with its options as written; the answer opens on a tap, so the page is not a key at a glance. */
function mcqHtml(lines) {
  const items = []; let cur = null
  for (const raw of lines) {
    const m = /^(\d+)\.\s+(.*)$/.exec(raw)
    if (m) { cur = [m[2]]; items.push(cur) } else if (cur && raw.trim() && !/^#/.test(raw) && !/^---/.test(raw.trim())) cur.push(raw.trim())
  }
  const outp = []
  for (const it of items) {
    let text = it.join(' ').replace(/\s{2,}/g, ' ')
    let answer = ''
    const a = /\s*(?:—\s*)?\*Ans(?:wer)?:\s*([\s\S]*?)\*\s*$/.exec(text)
    if (a) { answer = a[1].trim().replace(/\*+$/, ''); text = text.slice(0, a.index) }
    const at = text.search(/\*{0,2}\(A\)/)
    const question = (at >= 0 ? text.slice(0, at) : text).trim(), optText = at >= 0 ? text.slice(at) : ''
    const opts = optText.split(/\s*·\s*(?=\*{0,2}\([A-D]\))/).map((x) => x.replace(/\*\*/g, '').trim()).filter(Boolean)
    outp.push(`<li style="margin-bottom:12px">${inline(question)}${opts.length ? `<div style="margin-top:4px">${opts.map((x) => `<div>${inline(x)}</div>`).join('')}</div>` : ''}${answer ? `<details style="margin-top:4px"><summary style="cursor:pointer;color:#075985;font-weight:600">Show answer · விடை</summary><div class="rd-box">${inline(answer.replace(/\*\*/g, ''))}</div></details>` : ''}</li>`)
  }
  return { count: items.length, html: `<ol style="margin-left:18px;list-style:decimal">${outp.join('\n')}</ol>` }
}

function findPack(code) {
  const base = code.replace(/[A-Z]$/, '')   // POL-12A and POL-12B share the POL-12 pack
  for (const subject of fs.readdirSync(LIBRARY, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    const dir = path.join(LIBRARY, subject.name)
    for (const topic of fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && (d.name.startsWith(code + '_') || d.name.startsWith(base + '_')))) {
      const folder = path.join(dir, topic.name, 'One-Liners')
      if (!fs.existsSync(folder)) continue
      const f = fs.readdirSync(folder).find((n) => /LESSON_PACK\.md$/i.test(n))
      if (f) return path.join(folder, f)
    }
  }
  return null
}

function build(code) {
  const file = findPack(code); if (!file) return null
  const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
  const title = cleanHeading((/^#\s+(.*)$/.exec(lines[0]) ?? [, code])[1]).replace(/^[A-Z]+-\d+[A-Z]?\s*—\s*/, '').replace(/\s*\(Complete[^)]*\)/i, '')
  const SKIP = /Source Alignment|Kaksha|TTS Blueprint|Voice-Over|ElevenLabs/i, BANK = /Practice Assessment Bank/i
  // top-level sections: "# …" and "## …" headings, except the "## Lesson n" headings that sit inside a unit
  const sections = []; let cur = null
  lines.forEach((l, i) => {
    const h = /^(#{1,2})\s+(.*)$/.exec(l)
    // a "## Lesson n" heading stays inside its unit, but starts a section of its own when it follows a production section
    const lesson = h && /^Lesson\s+\d+/i.test(h[2])
    if (i > 0 && h && (!lesson || (cur && SKIP.test(cur.heading)))) { cur = { heading: h[2], body: [] }; sections.push(cur) } else if (cur) cur.body.push(l)
  })
  const notes = [], bank = []
  for (const s of sections) {
    if (BANK.test(s.heading)) bank.push(...s.body)
    else if (!SKIP.test(s.heading)) notes.push(`## ${s.heading}`, ...s.body.filter((l) => !/Kaksha|ElevenLabs|TTS/i.test(l)))
  }
  const mcq = mcqHtml(bank)
  const sheets = [{ name: `One-liners · ${title}`, html: `<div class="rd-sec">${toHtml(notes)}</div>` }]
  if (mcq.count) sheets.push({ name: `MCQs made with this class (${mcq.count})`, html: `<div class="rd-sec">${mcq.html}</div>` })
  return { file, title, sheets, mcqs: mcq.count, noteChars: sheets[0].html.length }
}

let db = null
if (!dry) {
  const envFile = live ? '.env.production.local' : '.env.local'
  const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, envFile), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')] }))
  const isDev = env.NEXT_PUBLIC_SUPABASE_URL?.includes('ggtfvjturypxkmgyxazg')
  if (live === isDev) throw new Error(live ? 'The production file points at the dev database.' : 'This is not the dev database. Use --live for production.')
  db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
}

for (const code of codes) {
  const made = build(code)
  if (!made) { console.log(`SKIP ${code}: no lesson pack in the content library`); process.exitCode = 1; continue }
  if (dry) {
    if (out && args.includes('--print')) fs.writeFileSync(path.join(out, `${code}-one-liners.html`), `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${code} · ${made.title} · One-liners</title><style>@page{size:A4;margin:16mm 14mm}body{font:11.5pt/1.55 "Segoe UI","Nirmala UI",system-ui,sans-serif;color:#111827;margin:0}header{border-bottom:2px solid #f59e0b;padding-bottom:8px;margin-bottom:14px}header .b{font-weight:800;letter-spacing:.12em;font-size:9pt;color:#b45309}header h1{font-size:17pt;margin:4px 0 0}header p{margin:2px 0 0;font-size:9pt;color:#6b7280}.rd-h{font-weight:800;color:#111827;break-after:avoid}.rd-table{width:100%;border-collapse:collapse;font-size:10pt;margin:6px 0}.rd-table th{background:#F0F9FF;color:#075985;text-align:left}.rd-table td,.rd-table th{border:1px solid #D1D5DB;padding:5px 7px;vertical-align:top}.rd-box{background:#FFFBEB;border:1px solid #FDE68A;padding:7px 9px;border-radius:6px;margin:6px 0}li{margin:2px 0}tr,li{break-inside:avoid}footer{margin-top:18px;border-top:1px solid #E5E7EB;padding-top:6px;font-size:8.5pt;color:#6b7280}</style></head><body><header><div class="b">CENTUMANIA · PUDUCHERRY UDC · PAPER II</div><h1>${code} · ${made.title}</h1><p>One-liners for revision · read after the class</p></header>${made.sheets[0].html}<footer>CentuMania · for enrolled students only · centumania.co.in</footer></body></html>`)
    else if (out) fs.writeFileSync(path.join(out, `${code}-notes.html`), `<meta charset="utf-8"><style>body{font:14px/1.6 system-ui;max-width:760px;margin:20px auto;padding:0 12px}.rd-h{font-weight:800}.rd-table{border-collapse:collapse}.rd-table td,.rd-table th{border:1px solid #ddd;padding:6px 8px}.rd-box{background:#FFFBEB;padding:8px;border-radius:8px}</style>` + made.sheets.map((s) => `<h2>${s.name}</h2>${s.html}`).join('<hr>'))
    console.log(`${code}: ${made.sheets.length} sheets, notes ${made.noteChars} chars, ${made.mcqs} MCQs (dry)`); continue
  }
  const { data, error } = await db.from('day0_segments').update({ notes: made.sheets, updated_at: new Date().toISOString() }).eq('lesson_group', code).select('key')
  if (error) throw error
  console.log(`${code}: ${made.sheets.length} sheets, ${made.mcqs} MCQs → ${data.length} class row(s) on ${live ? 'LIVE' : 'dev'}`)
}
