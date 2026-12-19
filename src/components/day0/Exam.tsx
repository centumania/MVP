'use client'

/**
 * Day 0 — examination screen, used for both the untimed topic MCQs
 * (kind = 'practice') and the timed challenge (kind = 'challenge').
 *
 * The browser holds questions and the student's choices only. Answer keys
 * arrive from /api/day0/attempt after submission, never before. The countdown
 * is drawn from the server's deadline (corrected for clock offset); when it
 * reaches zero the paper is submitted automatically, and the server applies
 * the same deadline independently.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { qtypeLabel, type AttemptKind } from '@/src/lib/day0/config'
import type { MissionState } from '@/src/lib/day0/logic'
import { api, BackLink, Btn, Card, Eyebrow, fmtClock, fmtDuration, H2, Notice, type PaperResponse, type ResultResponse, type ReviewItem } from './shared'

const LETTERS = ['A', 'B', 'C', 'D']

interface Props {
  kind: AttemptKind
  minutes: number
  questionCount: number
  negativeMark: number
  onBack: () => void
  onMissions: (missions: MissionState[], xp: number) => void
  onNext: () => void
}

type Phase = 'intro' | 'loading' | 'paper' | 'submitting' | 'result' | 'error'

export function Exam({ kind, minutes, questionCount, negativeMark, onBack, onMissions, onNext }: Props) {
  const timed = kind === 'challenge'
  const [phase, setPhase] = useState<Phase>('loading')
  const [paper, setPaper] = useState<PaperResponse | null>(null)
  const [result, setResult] = useState<ResultResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [marked, setMarked] = useState<Record<string, boolean>>({})
  const [index, setIndex] = useState(0)
  const [confirming, setConfirming] = useState(false)
  const [left, setLeft] = useState<number | null>(null)
  const offset = useRef(0) // server clock − device clock, in ms
  const submitted = useRef(false)

  const storeKey = paper ? `cm:day0:${paper.attemptId}` : null

  const showResult = useCallback((r: ResultResponse) => {
    setResult(r); setPhase('result'); onMissions(r.missions, r.xp)
  }, [onMissions])

  const load = useCallback(async () => {
    setPhase('loading'); setError(null)
    // A probe with action 'start' also resumes an unfinished paper or returns a finished result.
    const r = await api<PaperResponse | ResultResponse | { error?: string }>('/api/day0/attempt', { kind, action: 'start' })
    if (!r.ok) { setError((r.data as { error?: string }).error ?? 'Could not open the test.'); setPhase('error'); return }
    const d = r.data as PaperResponse | ResultResponse
    if (d.submitted) { showResult(d); return }
    offset.current = Date.parse(d.now) - Date.now()
    setPaper(d)
    try {
      const saved = JSON.parse(sessionStorage.getItem(`cm:day0:${d.attemptId}`) ?? '{}') as { answers?: Record<string, number>; marked?: Record<string, boolean> }
      setAnswers(saved.answers ?? {}); setMarked(saved.marked ?? {})
    } catch { /* fresh paper */ }
    setPhase('paper')
  }, [kind, showResult])

  // On open: show the intro unless a paper is already running or finished.
  const checked = useRef(false)
  useEffect(() => {
    if (checked.current) return
    checked.current = true
    ;(async () => {
      const s = await api<{ attempts?: Record<string, { status: string }> }>('/api/day0/state')
      const status = s.data.attempts?.[kind]?.status
      if (status === 'in_progress' || status === 'submitted') void load()
      else setPhase('intro')
    })()
  }, [kind, load])

  // Keep choices across an accidental refresh (same tab only; cleared on submit).
  useEffect(() => {
    if (!storeKey || phase !== 'paper') return
    try { sessionStorage.setItem(storeKey, JSON.stringify({ answers, marked })) } catch { /* ignore */ }
  }, [answers, marked, storeKey, phase])

  const submit = useCallback(async () => {
    if (!paper || submitted.current) return
    submitted.current = true
    setConfirming(false); setPhase('submitting')
    const payload: Record<string, number | null> = {}
    for (const q of paper.questions) payload[q.id] = answers[q.id] ?? null
    const r = await api<ResultResponse | { error?: string }>('/api/day0/attempt', { kind, action: 'submit', answers: payload })
    if (!r.ok || !(r.data as ResultResponse).submitted) {
      submitted.current = false
      setError((r.data as { error?: string }).error ?? 'Your answers could not be submitted. Check your connection and submit again.')
      setPhase('paper')
      return
    }
    try { if (storeKey) sessionStorage.removeItem(storeKey) } catch { /* ignore */ }
    showResult(r.data as ResultResponse)
  }, [paper, answers, kind, storeKey, showResult])

  // Countdown from the server deadline.
  useEffect(() => {
    if (phase !== 'paper' || !paper?.deadlineAt) return
    const deadline = Date.parse(paper.deadlineAt)
    const tick = () => {
      const s = Math.ceil((deadline - (Date.now() + offset.current)) / 1000)
      setLeft(s)
      if (s <= 0) void submit()
    }
    tick()
    const id = window.setInterval(tick, 500)
    return () => window.clearInterval(id)
  }, [phase, paper, submit])

  // Warn before leaving a running paper.
  useEffect(() => {
    if (phase !== 'paper') return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [phase])

  const title = timed ? 'Final timed challenge' : 'Topic-wise MCQs'
  const eyebrow = timed ? 'Mission 5 · Competitive challenge' : 'Mission 4 · Topic assessment'

  // ── Intro ─────────────────────────────────────────────────────────────────
  if (phase === 'intro') {
    return (
      <div>
        <BackLink onClick={onBack} />
        <Eyebrow>{eyebrow}</Eyebrow>
        <H2>{title}</H2>
        <Card className="mt-5">
          <dl className="grid grid-cols-2 gap-4 text-[13px] sm:grid-cols-4">
            <div><dt className="text-gray-500">Questions</dt><dd className="mt-0.5 text-[18px] font-semibold text-gray-900">{questionCount}</dd></div>
            <div><dt className="text-gray-500">Time</dt><dd className="mt-0.5 text-[18px] font-semibold text-gray-900">{timed ? `${minutes} min` : 'Untimed'}</dd></div>
            <div><dt className="text-gray-500">Correct</dt><dd className="mt-0.5 text-[18px] font-semibold text-gray-900">+1</dd></div>
            <div><dt className="text-gray-500">Wrong</dt><dd className="mt-0.5 text-[18px] font-semibold text-gray-900">{timed && negativeMark > 0 ? `−${negativeMark}` : '0'}</dd></div>
          </dl>
          <ul className="mt-5 space-y-2 text-[13.5px] leading-relaxed text-gray-700">
            <li>• Assertion–Reason and Statement I / II questions, as set in government examinations.</li>
            <li>• One question at a time. Move freely, mark questions for review and use the palette.</li>
            <li>• <strong>One attempt only.</strong> Answers and explanations are shown after you submit.</li>
            {timed && <li>• The timer starts when you press Start and cannot be paused. The paper is submitted automatically at zero.</li>}
            {timed && <li>• Your score, accuracy and time go on the Day 0 leaderboard.</li>}
          </ul>
          <div className="mt-6"><Btn onClick={() => load()}>{timed ? 'Start the timed challenge' : 'Start the MCQs'}</Btn></div>
        </Card>
      </div>
    )
  }

  if (phase === 'loading' || phase === 'submitting') {
    return <div className="flex h-64 items-center justify-center text-[14px] text-gray-500">{phase === 'submitting' ? 'Submitting and grading…' : 'Opening the test…'}</div>
  }

  if (phase === 'error') {
    return (
      <div>
        <BackLink onClick={onBack} />
        <Notice tone="error">{error}</Notice>
        <div className="mt-4"><Btn variant="secondary" onClick={() => load()}>Try again</Btn></div>
      </div>
    )
  }

  if (phase === 'result' && result) return <Result result={result} title={title} eyebrow={eyebrow} timed={timed} onBack={onBack} onNext={onNext} />

  // ── Paper ─────────────────────────────────────────────────────────────────
  if (!paper) return null
  const q = paper.questions[index]
  const answered = paper.questions.filter((x) => answers[x.id] !== undefined).length
  const last = index === paper.questions.length - 1
  const lowTime = left !== null && left <= 60

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-4 mb-4 flex items-center justify-between gap-3 border-b border-gray-200/80 bg-white/95 px-4 py-3 backdrop-blur-sm sm:mx-0 sm:rounded-lg sm:border">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-bold text-gray-900">{title}</p>
          <p className="text-[12px] text-gray-500">Question {index + 1} of {paper.questions.length} · {answered} answered</p>
        </div>
        {timed && left !== null && (
          <div role="timer" aria-live="off" className={`shrink-0 rounded-xl px-3 py-1.5 text-[18px] font-semibold tabular-nums ${lowTime ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-900'}`}>
            {fmtClock(left)}
          </div>
        )}
      </div>

      {error && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}

      <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
        <Card>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-gray-50 px-2.5 py-1 text-[11px] font-bold text-gray-900">{qtypeLabel(q.qtype)}</span>
            <span className="rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-gray-600">{q.subtopic}</span>
          </div>
          <p className="mt-4 whitespace-pre-line text-[15px] font-semibold leading-relaxed text-gray-900">{q.q}</p>

          <div role="radiogroup" aria-label={`Options for question ${index + 1}`} className="mt-5 space-y-2.5">
            {q.options.map((o, i) => {
              const selected = answers[q.id] === o.k
              return (
                <button key={o.k} type="button" role="radio" aria-checked={selected}
                  onClick={() => setAnswers((a) => ({ ...a, [q.id]: o.k }))}
                  className={`flex min-h-[48px] w-full items-start gap-3 rounded-xl border px-4 py-3 text-left text-[14px] leading-relaxed transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${selected ? 'border-gray-900 bg-gray-50 text-gray-900' : 'border-gray-200 bg-white text-gray-800 hover:border-gray-300'}`}>
                  <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold ${selected ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600'}`}>{LETTERS[i]}</span>
                  <span>{o.text}</span>
                </button>
              )
            })}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <Btn variant="secondary" onClick={() => setMarked((m) => ({ ...m, [q.id]: !m[q.id] }))}>
              {marked[q.id] ? 'Unmark review' : 'Mark for review'}
            </Btn>
            {answers[q.id] !== undefined && (
              <Btn variant="ghost" onClick={() => setAnswers((a) => { const n = { ...a }; delete n[q.id]; return n })}>Clear answer</Btn>
            )}
          </div>

          <div className="mt-6 flex items-center justify-between gap-3 border-t border-gray-100 pt-4">
            <Btn variant="secondary" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0}>← Previous</Btn>
            {last
              ? <Btn onClick={() => setConfirming(true)}>Submit test</Btn>
              : <Btn onClick={() => setIndex((i) => Math.min(paper.questions.length - 1, i + 1))}>Next →</Btn>}
          </div>
        </Card>

        <Card ivory>
          <p className="text-[13px] font-bold text-gray-900">Question palette</p>
          <div className="mt-3 grid grid-cols-6 gap-2 lg:grid-cols-5">
            {paper.questions.map((x, i) => {
              const a = answers[x.id] !== undefined, m = !!marked[x.id], cur = i === index
              const tone = m ? 'bg-amber-100 text-amber-900 ring-amber-300' : a ? 'bg-emerald-100 text-emerald-900 ring-emerald-300' : 'bg-white text-gray-600 ring-gray-300'
              return (
                <button key={x.id} type="button" onClick={() => setIndex(i)}
                  aria-label={`Question ${i + 1}${a ? ', answered' : ', not answered'}${m ? ', marked for review' : ''}`}
                  aria-current={cur ? 'true' : undefined}
                  className={`h-11 rounded-lg text-[13px] font-bold ring-1 ring-inset ${tone} ${cur ? 'outline outline-2 outline-offset-1 outline-sky-600' : ''}`}>
                  {i + 1}
                </button>
              )
            })}
          </div>
          <ul className="mt-4 space-y-1.5 text-[12px] text-gray-600">
            <li className="flex items-center gap-2"><span className="h-3 w-3 rounded bg-emerald-200 ring-1 ring-emerald-300" aria-hidden /> Answered ({answered})</li>
            <li className="flex items-center gap-2"><span className="h-3 w-3 rounded bg-amber-200 ring-1 ring-amber-300" aria-hidden /> Marked for review ({Object.values(marked).filter(Boolean).length})</li>
            <li className="flex items-center gap-2"><span className="h-3 w-3 rounded bg-white ring-1 ring-gray-300" aria-hidden /> Not answered ({paper.questions.length - answered})</li>
          </ul>
          <div className="mt-4"><Btn full variant="secondary" onClick={() => setConfirming(true)}>Submit test</Btn></div>
        </Card>
      </div>

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-gray-900/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="d0-submit-title">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
            <h3 id="d0-submit-title" className="text-[17px] font-semibold text-gray-900">Submit the test?</h3>
            <p className="mt-2 text-[13.5px] leading-relaxed text-gray-600">
              You have answered <strong className="text-gray-900">{answered} of {paper.questions.length}</strong> questions
              {paper.questions.length - answered > 0 ? ` — ${paper.questions.length - answered} will be counted as skipped` : ''}.
              You cannot change answers after submitting.
            </p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Btn variant="secondary" onClick={() => setConfirming(false)}>Keep working</Btn>
              <Btn onClick={submit}>Submit now</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
function Result({ result, title, eyebrow, timed, onBack, onNext }: {
  result: ResultResponse; title: string; eyebrow: string; timed: boolean; onBack: () => void; onNext: () => void
}) {
  const r = result.result
  return (
    <div>
      <BackLink onClick={onBack} />
      <Eyebrow>{eyebrow}</Eyebrow>
      <H2>{title} — result</H2>
      {result.late && <div className="mt-4"><Notice tone="warn">The timer ended before your answers reached the server, so this paper was graded as unanswered.</Notice></div>}

      <Card ivory className="mt-5">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          <Stat label="Score" value={`${r.score} / ${r.questions}`} />
          <Stat label="Correct" value={String(r.correct)} />
          <Stat label="Wrong" value={String(r.wrong)} />
          <Stat label="Skipped" value={String(r.skipped)} />
          <Stat label="Accuracy" value={`${r.accuracyPct}%`} />
        </dl>
        <p className="mt-4 text-[12.5px] text-gray-600">
          Time taken: {fmtDuration(r.timeTakenS)}.{timed && result.negativeMark > 0 ? ` Each wrong answer cost ${result.negativeMark} mark.` : ''} Graded by the server from your submitted answers.
        </p>
        <div className="mt-5"><Btn onClick={onNext}>{timed ? 'See my performance report →' : 'Go to the timed challenge →'}</Btn></div>
      </Card>

      <h3 className="mt-7 text-[15px] font-semibold text-gray-900">Answers and explanations</h3>
      <Review items={result.review} />
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-[12px] font-semibold text-gray-500">{label}</dt><dd className="mt-0.5 text-[20px] font-semibold tabular-nums text-gray-900">{value}</dd></div>
}

export function Review({ items }: { items: ReviewItem[] }) {
  const tones = useMemo(() => ({
    correct: { chip: 'bg-emerald-100 text-emerald-800', label: 'Correct' },
    wrong:   { chip: 'bg-red-100 text-red-800',         label: 'Wrong' },
    skipped: { chip: 'bg-gray-100 text-gray-700',       label: 'Skipped' },
  }), [])
  return (
    <ol className="mt-3 space-y-3">
      {items.map((it, n) => (
        <li key={it.id} className="rounded-lg border border-gray-200/80 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-bold text-gray-500">Q{n + 1}</span>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${tones[it.outcome].chip}`}>{tones[it.outcome].label}</span>
            <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-semibold text-gray-600">{qtypeLabel(it.qtype)} · {it.subtopic}</span>
          </div>
          <p className="mt-3 whitespace-pre-line text-[14px] font-semibold leading-relaxed text-gray-900">{it.q}</p>
          <ul className="mt-3 space-y-1.5">
            {it.options.map((o, i) => {
              const isCorrect = i === it.correct, isChosen = i === it.chosen
              return (
                <li key={i} className={`flex items-start gap-2 rounded-lg px-3 py-2 text-[13.5px] leading-relaxed ${isCorrect ? 'bg-emerald-50 text-emerald-900' : isChosen ? 'bg-red-50 text-red-900' : 'text-gray-700'}`}>
                  <span className="font-bold">{LETTERS[i]}.</span>
                  <span className="flex-1">{o}</span>
                  {isCorrect && <span className="shrink-0 text-[11px] font-bold">Correct answer</span>}
                  {isChosen && !isCorrect && <span className="shrink-0 text-[11px] font-bold">Your answer</span>}
                </li>
              )
            })}
          </ul>
          {it.explanation && <p className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-[13px] leading-relaxed text-gray-900"><strong>Explanation:</strong> {it.explanation}</p>}
        </li>
      ))}
    </ol>
  )
}
