'use client'

/**
 * /admin/day0 — control panel for the Day 0 free demo.
 *
 * Tabs: Settings (content, timings, cohort facts, publish) · Questions
 * (approve / add from the bank / write new) · Leads (who registered, how far
 * they got, mark enrolled) · Funnel (conversion and drop-off).
 *
 * Auth is enforced by the API (requireAdmin on every /api/admin/day0 route);
 * the admin layout already keeps non-admins out of this page.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api, Btn, Card, Notice } from '@/src/components/day0/shared'
import { DAY0_LESSON_PATHS, QUESTION_TYPES, qtypeLabel, type Day0Config } from '@/src/lib/day0/config'
import type { FunnelRow } from '@/src/lib/day0/logic'

interface Question {
  id: string; origin: string; qtype: string; subtopic: string; question_text: string
  option_a: string; option_b: string; option_c: string; option_d: string
  correct_option: number; explanation: string; use_in: 'practice' | 'challenge'; is_approved: boolean
}
interface Lead {
  userId: string; name: string; phone: string | null; email: string | null; targetExam: string | null; language: string | null
  registeredAt: string; missionsDone: number; missionsTotal: number; classMinutes: number
  challengeScore: number | null; challengeMax: number | null; accuracyPct: number | null; reportViewed: boolean
  interestAt: string | null; interestNote: string | null; enrollClickedAt: string | null; enrolledAt: string | null
}
interface SegAdmin { key: string; position: number; title: string; lessonCode: string; videoUrl: string; pdfUrl: string; startS: number; endS: number; concepts: number; questions: number }
interface AdminData { segments: SegAdmin[]; published: boolean; updatedAt: string | null; config: Day0Config; questions: Question[]; leads: Lead[]; funnel: FunnelRow[] }
interface BankRow { id: string; topic: string | null; source_file: string; question_text: string; option_a: string; option_b: string; option_c: string; option_d: string; correct_option: number; is_trap: boolean }

const TABS = ['Settings', 'Questions', 'Leads', 'Funnel'] as const
type Tab = typeof TABS[number]
const LETTERS = ['A', 'B', 'C', 'D']
const input = 'mt-1 w-full min-h-[40px] rounded-lg border border-gray-300 bg-white px-3 text-[14px] text-gray-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-200'
const label = 'block text-[12px] font-semibold text-gray-700'

export default function AdminDay0Page() {
  const [data, setData] = useState<AdminData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('Settings')

  const load = useCallback(async () => {
    const r = await api<AdminData & { error?: string }>('/api/admin/day0')
    if (!r.ok) setError(r.status === 403 || r.status === 401 ? 'Admin access is required.' : r.data.error ?? 'Could not load Day 0 settings.')
    else { setError(null); setData(r.data) }
  }, [])
  useEffect(() => { const t = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(t) }, [load])

  return (
    <div className="max-w-6xl p-4 sm:p-6 md:p-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Day 0 — free demo</h1>
          <p className="mt-0.5 text-sm text-gray-500">
            {data ? (data.published ? 'Published — students can open /day-0.' : 'Not published — only admins can see /day-0 (preview).') : 'Loading…'}
          </p>
        </div>
        <Link href="/day-0" target="_blank" className="inline-flex min-h-[40px] items-center rounded-lg bg-white px-4 text-[13px] font-bold text-sky-700 ring-1 ring-inset ring-sky-200 hover:bg-sky-50">
          Preview /day-0 ↗
        </Link>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      {data && (
        <>
          <div className="mb-5 flex gap-1 overflow-x-auto rounded-xl bg-gray-100 p-1" role="tablist">
            {TABS.map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                className={`min-h-[40px] flex-1 whitespace-nowrap rounded-lg px-4 text-[13px] font-bold ${tab === t ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'}`}>
                {t}{t === 'Questions' ? ` (${data.questions.length})` : t === 'Leads' ? ` (${data.leads.length})` : ''}
              </button>
            ))}
          </div>
          {tab === 'Settings' && <Settings data={data} onSaved={load} />}
          {tab === 'Questions' && <Questions data={data} onChanged={load} />}
          {tab === 'Leads' && <Leads leads={data.leads} onChanged={load} />}
          {tab === 'Funnel' && <Funnel rows={data.funnel} />}
        </>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
function Settings({ data, onSaved }: { data: AdminData; onSaved: () => Promise<void> }) {
  const [c, setC] = useState<Day0Config>(data.config)
  const [segs, setSegs] = useState<SegAdmin[]>(data.segments ?? [])
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const set = <K extends keyof Day0Config>(k: K, v: Day0Config[K]) => setC((x) => ({ ...x, [k]: v }))
  const setCohort = <K extends keyof Day0Config['cohort']>(k: K, v: Day0Config['cohort'][K]) => setC((x) => ({ ...x, cohort: { ...x.cohort, [k]: v } }))
  const num = (v: string) => (v.trim() === '' ? null : Number(v))
  const lines = (v: string) => v.split('\n').map((s) => s.trim()).filter(Boolean)

  const save = async (publish?: boolean) => {
    setBusy(publish === undefined ? 'save' : 'publish'); setMsg(null)
    const { notes: _notes, ...editable } = c
    void _notes
    const r = await api<{ error?: string }>('/api/admin/day0', { config: editable, segments: segs.map((s) => ({ key: s.key, videoUrl: s.videoUrl, pdfUrl: s.pdfUrl })), ...(publish === undefined ? {} : { isPublished: publish }) }, 'PUT')
    setBusy(null)
    if (!r.ok) { setMsg({ tone: 'error', text: r.data.error ?? 'Could not save.' }); return }
    setMsg({ tone: 'ok', text: publish === undefined ? 'Settings saved.' : publish ? 'Saved and published.' : 'Saved and unpublished.' })
    await onSaved()
  }

  const F = ({ k, name, type = 'text' }: { k: keyof Day0Config; name: string; type?: string }) => (
    <div><label className={label} htmlFor={`f-${k}`}>{name}</label>
      <input id={`f-${k}`} type={type} className={input} value={String(c[k] ?? '')}
        onChange={(e) => set(k, (type === 'number' ? Number(e.target.value) : e.target.value) as never)} /></div>
  )

  return (
    <div className="space-y-4">
      <Card>
        <h2 className="text-[15px] font-bold text-gray-900">Day 0 page</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {F({ k: 'title', name: 'Title' })}
          {F({ k: 'instructor', name: 'Faculty name (blank = not shown)' })}
          <div className="sm:col-span-2"><label className={label} htmlFor="f-desc">Description</label>
            <textarea id="f-desc" rows={2} className={`${input} py-2`} value={c.description} onChange={(e) => set('description', e.target.value)} /></div>
          {F({ k: 'subject', name: 'Featured subject' })}
          {F({ k: 'chapter', name: 'Chapter' })}
          {F({ k: 'topic', name: 'Topic' })}
          <div><label className={label} htmlFor="f-lesson">Interactive lesson</label>
            <select id="f-lesson" className={input} value={c.lessonPath} onChange={(e) => set('lessonPath', e.target.value)}>
              {DAY0_LESSON_PATHS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <p className="mt-1 text-[11.5px] text-gray-500">Notes and questions are seeded from the Polity lesson. Changing the lesson does not change them.</p></div>
          {F({ k: 'videoUrl', name: 'Class video URL (YouTube or https .mp4; blank = “not available yet”)' })}
          {F({ k: 'pdfUrl', name: 'Notes PDF URL (https; blank = none)' })}
          <div><label className={label} htmlFor="f-obj">Learning objectives (one per line)</label>
            <textarea id="f-obj" rows={4} className={`${input} py-2`} value={c.objectives.join('\n')} onChange={(e) => set('objectives', lines(e.target.value))} /></div>
          <div><label className={label} htmlFor="f-key">Key concepts (one per line)</label>
            <textarea id="f-key" rows={4} className={`${input} py-2`} value={c.keyConcepts.join('\n')} onChange={(e) => set('keyConcepts', lines(e.target.value))} /></div>
        </div>
      </Card>

      {segs.length > 0 && (
        <Card>
          <h2 className="text-[15px] font-bold text-gray-900">Nila segments</h2>
          <p className="mt-1 text-[12px] text-gray-500">Each segment is a time range of one class video. Playback tracking needs a direct video file link (https .mp4), not a YouTube page. Day 0 cannot be published while a segment has no video link.</p>
          <div className="mt-3 space-y-3">
            {segs.map((s, i) => {
              const upd = (patch: Partial<SegAdmin>) => setSegs(segs.map((x, j) => (j === i ? { ...x, ...patch } : x)))
              return (
                <div key={s.key} className="rounded-lg bg-gray-50 p-3">
                  <p className="text-[13px] font-bold text-gray-900">Segment {s.position} — {s.title}</p>
                  <p className="text-[12px] text-gray-500">{s.lessonCode} · {clock(s.startS)}–{clock(s.endS)} · {s.concepts} concepts · {s.questions} approved questions</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div><label className={label} htmlFor={`sv-${s.key}`}>Class video link</label>
                      <input id={`sv-${s.key}`} className={input} value={s.videoUrl} onChange={(e) => upd({ videoUrl: e.target.value })} /></div>
                    <div><label className={label} htmlFor={`sp-${s.key}`}>Notes PDF link (blank = none)</label>
                      <input id={`sp-${s.key}`} className={input} value={s.pdfUrl} onChange={(e) => upd({ pdfUrl: e.target.value })} /></div>
                  </div>
                </div>
              )
            })}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {F({ k: 'segmentMinWatchPct', name: 'Class verified before the assessment opens (%)', type: 'number' })}
            {F({ k: 'segmentQuestionsPerConcept', name: 'Questions per concept in each paper', type: 'number' })}
            {F({ k: 'climbApplicants', name: 'The Climb: start-line size (game rank starts here)', type: 'number' })}
            {F({ k: 'climbDays', name: 'The Climb: study days in the full journey', type: 'number' })}
            {F({ k: 'trialDays', name: 'Tournament: free trial days (no payment asked)', type: 'number' })}
            {F({ k: 'cohortClosesAt', name: 'Tournament: entry closes at (e.g. 2026-12-23T18:00:00+05:30; blank = not announced)' })}
          </div>
        </Card>
      )}

      <Card>
        <h2 className="text-[15px] font-bold text-gray-900">Completion rules and assessment</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {F({ k: 'classMinSeconds', name: 'Class: minimum seconds', type: 'number' })}
          {F({ k: 'readingMinSeconds', name: 'Reading: minimum seconds', type: 'number' })}
          {F({ k: 'revisionMinSeconds', name: 'Revision: minimum seconds', type: 'number' })}
          {F({ k: 'practiceCount', name: 'Topic MCQs: questions', type: 'number' })}
          {F({ k: 'challengeCount', name: 'Challenge: questions', type: 'number' })}
          {F({ k: 'challengeMinutes', name: 'Challenge: minutes', type: 'number' })}
          <div><label className={label} htmlFor="f-neg">Challenge: negative mark per wrong</label>
            <input id="f-neg" type="number" step="0.05" min="0" max="1" className={input} value={c.negativeMark} onChange={(e) => set('negativeMark', Number(e.target.value))} /></div>
          {F({ k: 'leaderboardMinParticipants', name: 'Leaderboard: “early” below this many', type: 'number' })}
          <label className="flex items-center gap-2 self-end pb-2 text-[13px] font-semibold text-gray-800">
            <input type="checkbox" checked={c.leaderboardVisible} onChange={(e) => set('leaderboardVisible', e.target.checked)} className="h-4 w-4" /> Show leaderboard
          </label>
        </div>
      </Card>

      <Card>
        <h2 className="text-[15px] font-bold text-gray-900">Daily missions</h2>
        <p className="mt-1 text-[12px] text-gray-500">Order and completion rules are fixed; wording, time and XP are yours.</p>
        <div className="mt-3 space-y-3">
          {c.missions.map((m, i) => {
            const upd = (patch: Partial<typeof m>) => set('missions', c.missions.map((x, j) => (j === i ? { ...x, ...patch } : x)))
            return (
              <div key={m.key} className="grid gap-2 rounded-lg bg-gray-50 p-3 sm:grid-cols-[1fr_2fr_90px_90px]">
                <div><label className={label}>Mission {i + 1} title</label><input className={input} value={m.title} onChange={(e) => upd({ title: e.target.value })} /></div>
                <div><label className={label}>Description</label><input className={input} value={m.description} onChange={(e) => upd({ description: e.target.value })} /></div>
                <div><label className={label}>Minutes</label><input type="number" className={input} value={m.minutes} onChange={(e) => upd({ minutes: Number(e.target.value) })} /></div>
                <div><label className={label}>XP</label><input type="number" className={input} value={m.xp} onChange={(e) => upd({ xp: Number(e.target.value) })} /></div>
              </div>
            )
          })}
        </div>
      </Card>

      <Card>
        <h2 className="text-[15px] font-bold text-gray-900">Cohort invitation</h2>
        <p className="mt-1 text-[12px] text-gray-500">Anything left blank shows as “To be announced”. Enter only confirmed facts.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div><label className={label} htmlFor="c-date">Batch starting date</label>
            <input id="c-date" type="date" className={input} value={c.cohort.startDate ?? ''} onChange={(e) => setCohort('startDate', e.target.value || null)} /></div>
          <div><label className={label} htmlFor="c-days">Programme length (days)</label>
            <input id="c-days" type="number" className={input} value={c.cohort.days ?? ''} onChange={(e) => setCohort('days', num(e.target.value))} /></div>
          <div><label className={label} htmlFor="c-class">Physical classroom sessions</label>
            <select id="c-class" className={input} value={c.cohort.classroomSessions === null ? '' : String(c.cohort.classroomSessions)}
              onChange={(e) => setCohort('classroomSessions', e.target.value === '' ? null : e.target.value === 'true')}>
              <option value="">Not stated</option><option value="true">Included</option><option value="false">Not included</option>
            </select></div>
          <div><label className={label} htmlFor="c-price">Fee (₹)</label>
            <input id="c-price" type="number" className={input} value={c.cohort.priceINR ?? ''} onChange={(e) => setCohort('priceINR', num(e.target.value))} /></div>
          <div><label className={label} htmlFor="c-orig">Strike-through fee (₹, optional)</label>
            <input id="c-orig" type="number" className={input} value={c.cohort.originalINR ?? ''} onChange={(e) => setCohort('originalINR', num(e.target.value))} /></div>
          <div><label className={label} htmlFor="c-wa">WhatsApp enquiry number (digits, with 91)</label>
            <input id="c-wa" className={input} value={c.cohort.whatsapp} onChange={(e) => setCohort('whatsapp', e.target.value.replace(/\D/g, ''))} /></div>
          <div className="sm:col-span-3"><label className={label} htmlFor="c-url">Enrolment link (https://… or a site path such as /payment)</label>
            <input id="c-url" className={input} value={c.cohort.enrollUrl} onChange={(e) => setCohort('enrollUrl', e.target.value)} /></div>
          <div className="sm:col-span-3"><label className={label} htmlFor="c-sched">Class schedule (free text)</label>
            <textarea id="c-sched" rows={2} className={`${input} py-2`} value={c.cohort.schedule} onChange={(e) => setCohort('schedule', e.target.value)} /></div>
          <div className="sm:col-span-3"><label className={label} htmlFor="c-inc">What the cohort includes (one per line)</label>
            <textarea id="c-inc" rows={6} className={`${input} py-2`} value={c.cohort.includes.join('\n')} onChange={(e) => setCohort('includes', lines(e.target.value))} /></div>
        </div>
      </Card>

      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Btn onClick={() => save()} loading={busy === 'save'}>Save settings</Btn>
        {data.published
          ? <Btn variant="danger" onClick={() => save(false)} loading={busy === 'publish'}>Save and unpublish</Btn>
          : <Btn variant="secondary" onClick={() => save(true)} loading={busy === 'publish'}>Save and publish</Btn>}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
function Questions({ data, onChanged }: { data: AdminData; onChanged: () => Promise<void> }) {
  const [use, setUse] = useState<'practice' | 'challenge'>('practice')
  const [msg, setMsg] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [bank, setBank] = useState<BankRow[] | null>(null)
  const [draft, setDraft] = useState({ qtype: 'assertion_reason', subtopic: '', questionText: '', options: ['', '', '', ''], correctOption: -1, explanation: '' })
  const list = data.questions.filter((q) => q.use_in === use)
  const approved = list.filter((q) => q.is_approved).length
  const needed = use === 'practice' ? data.config.practiceCount : data.config.challengeCount

  const act = async (path: string, body: unknown, method: string) => {
    setMsg(null)
    const r = await api<{ error?: string }>(path, body, method)
    if (!r.ok) setMsg(r.data.error ?? 'That did not work.')
    else await onChanged()
    return r.ok
  }
  const findBank = async () => {
    const r = await api<{ results: BankRow[] }>(`/api/admin/day0/questions?search=${encodeURIComponent(search)}`)
    setBank(r.data.results ?? [])
  }
  const addDraft = async () => {
    const ok = await act('/api/admin/day0/questions', { ...draft, useIn: use }, 'POST')
    if (ok) setDraft({ qtype: draft.qtype, subtopic: draft.subtopic, questionText: '', options: ['', '', '', ''], correctOption: -1, explanation: '' })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(['practice', 'challenge'] as const).map((u) => (
          <button key={u} onClick={() => setUse(u)} aria-pressed={use === u}
            className={`min-h-[40px] rounded-lg px-4 text-[13px] font-bold ${use === u ? 'bg-sky-600 text-white' : 'bg-white text-gray-700 ring-1 ring-inset ring-gray-300'}`}>
            {u === 'practice' ? 'Topic MCQs (practice)' : 'Timed challenge'}
          </button>
        ))}
        <span className="text-[13px] text-gray-600">{approved} approved · each student gets {Math.min(needed, approved)} drawn at random</span>
      </div>
      {approved < needed && <Notice tone="warn">Only {approved} approved questions for a paper of {needed}. Students will get a shorter paper until more are approved.</Notice>}
      {msg && <Notice tone="error">{msg}</Notice>}

      <Card>
        <h2 className="text-[15px] font-bold text-gray-900">Questions in this set</h2>
        <ul className="mt-3 divide-y divide-gray-100">
          {list.map((q) => (
            <li key={q.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                <span className={`rounded-full px-2 py-0.5 ${q.is_approved ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{q.is_approved ? 'Approved' : 'Awaiting approval'}</span>
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-gray-600">{qtypeLabel(q.qtype)}</span>
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-gray-600">{q.subtopic}</span>
                <span className="text-gray-400">{q.origin}</span>
              </div>
              <p className="mt-1.5 whitespace-pre-line text-[13.5px] font-semibold text-gray-900">{q.question_text}</p>
              <p className="mt-1 text-[12.5px] text-gray-600">
                {[q.option_a, q.option_b, q.option_c, q.option_d].map((o, i) => (
                  <span key={i} className={i === q.correct_option ? 'font-bold text-emerald-700' : ''}>{LETTERS[i]}. {o}{i < 3 ? ' · ' : ''}</span>
                ))}
              </p>
              {q.explanation && <p className="mt-1 text-[12.5px] text-gray-500">Explanation: {q.explanation}</p>}
              <div className="mt-2 flex flex-wrap gap-2 text-[12px] font-bold">
                <button className="text-sky-700 hover:underline" onClick={() => act('/api/admin/day0/questions', { id: q.id, isApproved: !q.is_approved }, 'PATCH')}>{q.is_approved ? 'Un-approve' : 'Approve'}</button>
                <button className="text-sky-700 hover:underline" onClick={() => act('/api/admin/day0/questions', { id: q.id, useIn: use === 'practice' ? 'challenge' : 'practice' }, 'PATCH')}>Move to {use === 'practice' ? 'challenge' : 'practice'}</button>
                <button className="text-red-700 hover:underline" onClick={() => { if (window.confirm('Delete this question from Day 0?')) void act(`/api/admin/day0/questions?id=${q.id}`, undefined, 'DELETE') }}>Delete</button>
              </div>
            </li>
          ))}
          {list.length === 0 && <li className="py-3 text-[13px] text-gray-500">No questions in this set yet.</li>}
        </ul>
      </Card>

      <Card>
        <h2 className="text-[15px] font-bold text-gray-900">Add from the existing question bank</h2>
        <p className="mt-1 text-[12px] text-gray-500">Bank questions are already published material, so they are approved on arrival.</p>
        <div className="mt-3 flex gap-2">
          <input className={input} placeholder="Search question text (3+ letters)" value={search} onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void findBank() }} aria-label="Search the question bank" />
          <Btn variant="secondary" onClick={findBank} disabled={search.trim().length < 3}>Search</Btn>
        </div>
        {bank && (
          <ul className="mt-3 divide-y divide-gray-100">
            {bank.map((b) => (
              <li key={b.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-gray-900">{b.question_text}</p>
                  <p className="text-[12px] text-gray-500">{b.topic} · {b.source_file} · answer {LETTERS[b.correct_option]}</p>
                </div>
                <Btn variant="secondary" className="shrink-0 px-3" onClick={() => act('/api/admin/day0/questions', { bankId: b.id, useIn: use }, 'POST')}>Add</Btn>
              </li>
            ))}
            {bank.length === 0 && <li className="py-2 text-[13px] text-gray-500">No matching bank questions.</li>}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="text-[15px] font-bold text-gray-900">Write a new question</h2>
        <p className="mt-1 text-[12px] text-gray-500">A written question is saved as “Awaiting approval” and is not shown to students until you approve it above.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div><label className={label} htmlFor="q-type">Type</label>
            <select id="q-type" className={input} value={draft.qtype} onChange={(e) => setDraft({ ...draft, qtype: e.target.value })}>
              {QUESTION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select></div>
          <div><label className={label} htmlFor="q-sub">Sub-topic</label>
            <input id="q-sub" className={input} value={draft.subtopic} onChange={(e) => setDraft({ ...draft, subtopic: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className={label} htmlFor="q-text">Question (line breaks are kept)</label>
            <textarea id="q-text" rows={3} className={`${input} py-2`} value={draft.questionText} onChange={(e) => setDraft({ ...draft, questionText: e.target.value })} /></div>
          {draft.options.map((o, i) => (
            <div key={i}><label className={label} htmlFor={`q-o${i}`}>Option {LETTERS[i]}</label>
              <div className="flex items-center gap-2">
                <input id={`q-o${i}`} className={input} value={o} onChange={(e) => setDraft({ ...draft, options: draft.options.map((x, j) => (j === i ? e.target.value : x)) })} />
                <label className="mt-1 flex shrink-0 items-center gap-1 text-[12px] font-semibold text-gray-700">
                  <input type="radio" name="q-correct" checked={draft.correctOption === i} onChange={() => setDraft({ ...draft, correctOption: i })} /> Correct
                </label>
              </div></div>
          ))}
          <div className="sm:col-span-2"><label className={label} htmlFor="q-exp">Explanation (shown after submission)</label>
            <textarea id="q-exp" rows={2} className={`${input} py-2`} value={draft.explanation} onChange={(e) => setDraft({ ...draft, explanation: e.target.value })} /></div>
        </div>
        <div className="mt-3"><Btn variant="secondary" onClick={addDraft}>Save for approval</Btn></div>
      </Card>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
function Leads({ leads, onChanged }: { leads: Lead[]; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null)
  const toggle = async (l: Lead) => {
    setBusy(l.userId)
    await api('/api/admin/day0/leads', { userId: l.userId, enrolled: !l.enrolledAt }, 'PATCH')
    await onChanged(); setBusy(null)
  }
  const d = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—')
  if (leads.length === 0) return <Card><p className="text-[13.5px] text-gray-600">No one has registered for Day 0 yet.</p></Card>
  return (
    <Card className="overflow-x-auto p-0 sm:p-0">
      <table className="w-full min-w-[900px] text-left text-[13px]">
        <thead>
          <tr className="border-b border-gray-200 text-[11px] uppercase tracking-wider text-gray-500">
            {['Student', 'Contact', 'Exam · language', 'Registered', 'Missions', 'Challenge', 'Report', 'Interest', 'Enrolled'].map((h) => <th key={h} className="px-3 py-2.5 font-bold">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {leads.map((l) => (
            <tr key={l.userId} className="border-b border-gray-100 align-top last:border-0">
              <td className="px-3 py-2.5 font-semibold text-gray-900">{l.name}</td>
              <td className="px-3 py-2.5 text-gray-700">{l.phone ?? '—'}<br /><span className="text-[12px] text-gray-500">{l.email ?? ''}</span></td>
              <td className="px-3 py-2.5 text-gray-700">{l.targetExam ?? '—'}<br /><span className="text-[12px] text-gray-500">{l.language ?? ''}</span></td>
              <td className="px-3 py-2.5 text-gray-700">{d(l.registeredAt)}</td>
              <td className="px-3 py-2.5 tabular-nums text-gray-700">{l.missionsDone} / {l.missionsTotal}<br /><span className="text-[12px] text-gray-500">class {l.classMinutes} min</span></td>
              <td className="px-3 py-2.5 tabular-nums text-gray-700">{l.challengeScore === null ? '—' : `${l.challengeScore} / ${l.challengeMax} · ${l.accuracyPct}%`}</td>
              <td className="px-3 py-2.5 text-gray-700">{l.reportViewed ? 'Viewed' : '—'}</td>
              <td className="px-3 py-2.5 text-gray-700">{l.enrollClickedAt ? `Clicked join ${d(l.enrollClickedAt)}` : l.interestAt ? `Interested ${d(l.interestAt)}` : '—'}
                {l.interestNote && <><br /><span className="text-[12px] text-gray-500">“{l.interestNote}”</span></>}</td>
              <td className="px-3 py-2.5">
                <button onClick={() => toggle(l)} disabled={busy === l.userId}
                  className={`min-h-[32px] rounded-lg px-3 text-[12px] font-bold ${l.enrolledAt ? 'bg-emerald-100 text-emerald-800' : 'bg-white text-gray-700 ring-1 ring-inset ring-gray-300'}`}>
                  {l.enrolledAt ? `Enrolled ${d(l.enrolledAt)}` : 'Mark enrolled'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
function Funnel({ rows }: { rows: FunnelRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count))
  const worst = rows.slice(1).filter((r) => r.pctOfPrevious !== null).sort((a, b) => (a.pctOfPrevious ?? 100) - (b.pctOfPrevious ?? 100))[0]
  return (
    <Card>
      <h2 className="text-[15px] font-bold text-gray-900">Day 0 conversion funnel</h2>
      <p className="mt-1 text-[12px] text-gray-500">Unique people per step. “From previous” is the share who continued from the step above; the lowest one is the biggest drop-off.</p>
      {worst && worst.pctOfPrevious !== null && worst.pctOfPrevious < 100 && (
        <div className="mt-3"><Notice tone="warn">Biggest drop-off: <strong>{worst.label}</strong> — only {worst.pctOfPrevious}% continued from the previous step.</Notice></div>
      )}
      <ol className="mt-4 space-y-3">
        {rows.map((r, i) => (
          <li key={r.event}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
              <span className="font-semibold text-gray-800">{i + 1}. {r.label}</span>
              <span className="shrink-0 tabular-nums text-gray-600">
                <strong className="text-gray-900">{r.count}</strong>
                {r.pctOfPrevious !== null && ` · ${r.pctOfPrevious}% from previous`}
                {r.pctOfFirst !== null && ` · ${r.pctOfFirst}% of visitors`}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-gray-200/80"><div className="h-full rounded-full bg-sky-600" style={{ width: `${(r.count / max) * 100}%` }} /></div>
          </li>
        ))}
      </ol>
    </Card>
  )
}
