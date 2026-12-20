'use client'
/**
 * /tournament/daily — the 7 AM test: the one test common to both papers, one
 * sitting for the whole cohort inside the slot. Phone first: one question at a
 * time, the clock always in view. Every tap is saved by the server; when the
 * slot ends the paper is submitted for the student. Everything shown is read
 * back from /api/tournament/daily.
 */
import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { GAME_BG, GameStyle, Topo } from '@/src/components/day0/game'
import { api } from '@/src/components/day0/shared'
import type { DailyState } from '@/src/lib/tournament/daily'

const MONO = 'font-mono tabular-nums'
const LABEL = 'font-mono text-[11px] uppercase tracking-[0.14em] text-[#8B95A7]'
const CARD = 'rounded-xl border border-white/[0.08] bg-[#131822]'
const LETTERS = ['A', 'B', 'C', 'D']
const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
const longDate = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })

export default function DailyTest() {
  const [state, setState] = useState<DailyState | null>(null)
  const [loadedAt, setLoadedAt] = useState(0)
  const [now, setNow] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [idx, setIdx] = useState(0)
  const [picked, setPicked] = useState<Record<string, number>>({})
  const [confirm, setConfirm] = useState(false)
  const submitted = useRef(false)
  // Answers are sent one at a time, in order: two saves at once could drop one of them.
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const waiting = useRef<Record<string, number>>({})

  const take = useCallback((s: DailyState) => {
    setState(s); setLoadedAt(Date.now()); setNow(Date.now())
    if (s.answers) setPicked({ ...s.answers, ...waiting.current })
  }, [])

  const load = useCallback(async () => {
    const r = await api<DailyState & { error?: string }>('/api/tournament/daily')
    if (!r.ok) { setError(r.data.error ?? 'Could not load the test. Try again.'); return }
    setError(''); take(r.data)
  }, [take])

  const act = useCallback(async (body: Record<string, unknown>) => {
    const r = await api<DailyState & { error?: string }>('/api/tournament/daily', body)
    if (!r.ok) { setError(r.data.error ?? 'Could not save. Check your connection.'); return false }
    setError(''); take(r.data); return true
  }, [take])

  useEffect(() => { const t = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(t) }, [load])
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t) }, [])

  const passed = loadedAt ? Math.floor((now - loadedAt) / 1000) : 0
  const opensIn = state ? Math.max(0, state.opensInS - passed) : 0
  const closesIn = state ? Math.max(0, state.closesInS - passed) : 0
  const sitting = state?.sitting
  const inPaper = !!state?.questions && !!sitting && !sitting.submitted

  // The slot opening or closing while the page is open: read the server again.
  // The check is one true/false value, so the countdown ticking each second does not cancel the timer.
  const turned = !!state && ((state.phase === 'before' && opensIn === 0) || (state.phase === 'open' && !inPaper && closesIn === 0))
  useEffect(() => {
    if (!turned) return
    const t = window.setInterval(() => void load(), 1500); return () => window.clearInterval(t)
  }, [turned, load])

  const submit = useCallback(async () => {
    if (submitted.current) return
    submitted.current = true; setBusy(true); setConfirm(false)
    await queue.current   // every answer is saved before the paper goes in
    const ok = await act({ action: 'submit' })
    setBusy(false)
    if (!ok) { submitted.current = false; await load() }
  }, [act, load])

  // Time is up: submit for the student.
  useEffect(() => {
    if (inPaper && closesIn === 0) { const t = window.setTimeout(() => void submit(), 0); return () => window.clearTimeout(t) }
  }, [inPaper, closesIn, submit])

  const choose = async (id: string, k: number) => {
    const before = picked[id]
    setPicked((p) => ({ ...p, [id]: k }))
    waiting.current[id] = k
    const job = queue.current.then(async () => {
      const mine = waiting.current[id] === k
      const r = await act({ action: 'answer', id, choice: k })
      if (mine && waiting.current[id] === k) delete waiting.current[id]
      return r
    })
    queue.current = job.catch(() => false)
    const ok = await job.catch(() => false)
    if (!ok && waiting.current[id] === undefined) setPicked((p) => { const n = { ...p }; if (before === undefined) delete n[id]; else n[id] = before; return n })
  }

  const qs = state?.questions ?? []
  const q = qs[Math.min(idx, Math.max(0, qs.length - 1))]
  const answered = qs.filter((x) => picked[x.id] !== undefined).length

  return (
    <main className="relative min-h-dvh overflow-x-hidden text-[#E6EAF2]" style={{ backgroundColor: GAME_BG }}>
      <GameStyle />
      <Topo />
      <div className="relative mx-auto w-full max-w-[720px] px-4 pb-16 pt-5">
        {!inPaper && <Link href="/tournament" className={`${MONO} text-[12px] uppercase tracking-[0.14em] text-[#8B93A7]`}>← The Tournament</Link>}
        {error && <p className="mt-4 rounded-lg border border-[#3A2A1A] bg-[#1A1410] px-4 py-3 text-[14px] text-[#F5C27A]" role="alert">{error}</p>}
        {!state && !error && <p className={`${MONO} mt-6 text-[13px] text-[#8B93A7]`}>Loading the 7 AM test…</p>}

        {state && !inPaper && (
          <>
            <p className={`${MONO} mt-5 text-[12px] uppercase tracking-[0.14em] text-[#F59E0B]`}>The 7 AM test · {longDate(state.date)}</p>
            <h1 className="mt-1 text-[24px] font-semibold leading-tight">One test, both papers, one sitting</h1>
            {state.window && (
              <p className="mt-2 text-[14px] leading-relaxed text-[#A9B1C3]">
                Open from <span className={`${MONO} text-[#F59E0B]`}>{state.window.start} to {state.window.end}</span>.
                {state.total > 0 ? ` ${state.total} questions on yesterday’s topics: ${state.papers.p2} from Paper II${state.papers.p1 ? `, ${state.papers.p1} from Paper I` : ''}.` : ''}
                {' '}One mark for a correct answer, minus 0.25 for a wrong one, nothing for a blank. The paper submits itself when the slot ends.
              </p>
            )}

            <div className={`${CARD} mt-5 p-4`}>
              {!state.allowed && !sitting ? (
                <>
                  <p className="text-[15px] text-[#F3F5F8]">{state.reason}</p>
                  {!state.joined && <Link href={state.reason?.startsWith('Sign in') ? '/auth/login' : '/tournament'} className="mt-3 block rounded-lg bg-[#F59E0B] px-4 py-3 text-center text-[15px] font-semibold text-[#0B0E14]">{state.reason?.startsWith('Sign in') ? 'Sign in' : 'Go to the tournament'}</Link>}
                </>
              ) : sitting?.submitted ? (
                <>
                  <p className={LABEL}>Submitted</p>
                  <p className={`${MONO} mt-1 text-[32px] font-semibold text-[#F59E0B]`}>{sitting.score ?? '—'}<span className="text-[18px] text-[#8B95A7]"> / {sitting.total ?? state.total}</span></p>
                  <p className="mt-1 text-[13px] text-[#8B95A7]">This mark counts in both your Paper I and Paper II indexes.{state.review ? '' : ` The answers and explanations open at ${state.window?.end}.`}</p>
                </>
              ) : state.phase === 'before' ? (
                <>
                  <p className={LABEL}>Opens in</p>
                  <p className={`${MONO} mt-1 text-[32px] font-semibold text-[#F3F5F8]`}>{opensIn >= 3600 ? `${Math.floor(opensIn / 3600)}h ${Math.floor((opensIn % 3600) / 60)}m` : clock(opensIn)}</p>
                  <p className="mt-1 text-[13px] text-[#8B95A7]">Come back at {state.window?.start}. Late starters get only the time left in the slot.</p>
                </>
              ) : state.phase === 'open' ? (
                <>
                  <p className={LABEL}>Slot closes in</p>
                  <p className={`${MONO} mt-1 text-[32px] font-semibold text-[#F59E0B]`}>{clock(closesIn)}</p>
                  <button type="button" disabled={busy} onClick={async () => { setBusy(true); await act({ action: 'start' }); setBusy(false); setIdx(0) }}
                    className="d0-cta mt-3 w-full rounded-lg bg-[#F59E0B] px-4 py-3 text-[15px] font-semibold text-[#0B0E14] disabled:opacity-60">
                    {busy ? 'Opening…' : sitting ? 'Go back to your paper' : `Start the ${state.total} questions`}
                  </button>
                </>
              ) : (
                <p className="text-[15px] text-[#F3F5F8]">{sitting ? 'The slot has closed.' : 'The slot has closed. You did not sit today’s test, so it counts as missed.'}</p>
              )}
            </div>

            {state.review && (
              <section className="mt-6" aria-label="Answers and explanations">
                <p className={LABEL}>Answers and explanations</p>
                <ol className="mt-3 space-y-3">
                  {state.review.map((r, i) => {
                    const right = r.chosen === r.correct
                    return (
                      <li key={r.id} className={`${CARD} p-4`}>
                        <p className={`${MONO} text-[12px] ${r.chosen === null ? 'text-[#8B95A7]' : right ? 'text-[#34D399]' : 'text-[#F87171]'}`}>
                          Q{i + 1} · {r.paper === 'p2' ? 'Paper II' : 'Paper I'} · {r.chosen === null ? 'Not answered' : right ? 'Correct' : 'Wrong'}
                        </p>
                        <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed">{r.question}</p>
                        <ul className="mt-3 space-y-1.5">
                          {r.options.map((o, j) => (
                            <li key={o.k} className={`rounded-lg border px-3 py-2 text-[14px] ${o.k === r.correct ? 'border-[#1F5A40] bg-[#0F1A16] text-[#C9F5DF]' : o.k === r.chosen ? 'border-[#5A2A2A] bg-[#1A1010] text-[#F5C2C2]' : 'border-white/[0.06] text-[#A9B1C3]'}`}>
                              <span className={MONO}>{LETTERS[j]}.</span> {o.t}
                            </li>
                          ))}
                        </ul>
                        <p className="mt-3 whitespace-pre-line text-[14px] leading-relaxed text-[#A9B1C3]">{r.explanation}</p>
                      </li>
                    )
                  })}
                </ol>
              </section>
            )}
          </>
        )}

        {state && inPaper && q && (
          <>
            <div className="sticky top-0 z-10 -mx-4 flex items-center justify-between border-b border-white/[0.08] px-4 py-3" style={{ backgroundColor: GAME_BG }}>
              <p className={`${MONO} text-[13px] text-[#A9B1C3]`}>Q {idx + 1} / {qs.length} · {answered} answered</p>
              <p className={`${MONO} text-[20px] font-semibold ${closesIn <= 120 ? 'text-[#F87171]' : 'text-[#F59E0B]'}`} aria-label="Time left">{clock(closesIn)}</p>
            </div>

            <p className={`${MONO} mt-4 text-[12px] uppercase tracking-[0.14em] text-[#8B95A7]`}>{q.paper === 'p2' ? 'Paper II' : 'Paper I'}</p>
            <p className="mt-2 whitespace-pre-line text-[16px] leading-relaxed">{q.question}</p>
            <div className="mt-4 space-y-2" role="radiogroup" aria-label={`Question ${idx + 1}`}>
              {q.options.map((o, j) => {
                const on = picked[q.id] === o.k
                return (
                  <button key={o.k} type="button" role="radio" aria-checked={on} onClick={() => void choose(q.id, o.k)}
                    className={`flex w-full gap-3 rounded-xl border px-4 py-3 text-left text-[15px] leading-snug ${on ? 'border-[#F59E0B] bg-[#1F1A0E] text-[#F3F5F8]' : 'border-white/[0.08] bg-[#131822] text-[#D5DAE5]'}`}>
                    <span className={`${MONO} shrink-0 ${on ? 'text-[#F59E0B]' : 'text-[#8B95A7]'}`}>{LETTERS[j]}</span>
                    <span>{o.t}</span>
                  </button>
                )
              })}
            </div>

            <div className="mt-5 flex gap-2">
              <button type="button" disabled={idx === 0} onClick={() => setIdx((i) => i - 1)} className="flex-1 rounded-lg border border-white/[0.12] px-4 py-3 text-[15px] disabled:opacity-40">← Previous</button>
              {idx < qs.length - 1
                ? <button type="button" onClick={() => setIdx((i) => i + 1)} className="flex-1 rounded-lg bg-[#F59E0B] px-4 py-3 text-[15px] font-semibold text-[#0B0E14]">Next →</button>
                : <button type="button" disabled={busy} onClick={() => setConfirm(true)} className="flex-1 rounded-lg bg-[#F59E0B] px-4 py-3 text-[15px] font-semibold text-[#0B0E14] disabled:opacity-60">Submit</button>}
            </div>

            <div className="mt-5 grid grid-cols-8 gap-1.5" aria-label="Jump to a question">
              {qs.map((x, i) => (
                <button key={x.id} type="button" onClick={() => setIdx(i)} aria-label={`Question ${i + 1}${picked[x.id] !== undefined ? ', answered' : ''}`}
                  className={`${MONO} rounded-md py-1.5 text-[12px] ${i === idx ? 'ring-1 ring-[#F59E0B]' : ''} ${picked[x.id] !== undefined ? 'bg-[#2A2414] text-[#F59E0B]' : 'bg-[#131822] text-[#8B95A7]'}`}>
                  {i + 1}
                </button>
              ))}
            </div>

            {confirm && (
              <div className={`${CARD} mt-5 p-4`} role="dialog" aria-label="Submit the test">
                <p className="text-[15px]">{answered < qs.length ? `${qs.length - answered} question${qs.length - answered === 1 ? ' is' : 's are'} not answered.` : 'All questions answered.'} Submit now? You cannot change answers after this.</p>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => setConfirm(false)} className="flex-1 rounded-lg border border-white/[0.12] px-4 py-3 text-[15px]">Keep going</button>
                  <button type="button" disabled={busy} onClick={() => void submit()} className="flex-1 rounded-lg bg-[#F59E0B] px-4 py-3 text-[15px] font-semibold text-[#0B0E14] disabled:opacity-60">{busy ? 'Submitting…' : 'Submit'}</button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  )
}
