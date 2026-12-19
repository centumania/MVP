'use client'

/**
 * Day 0 — performance report, leaderboard, Centum Index introduction and the
 * cohort invitation. Every figure comes from /api/day0/report, which computes
 * it from the student's own graded attempts.
 */
import { useEffect, useState } from 'react'
import type { Day0Config } from '@/src/lib/day0/config'
import { api, BackLink, Bar, Btn, Card, Eyebrow, fmtDate, fmtDuration, H2, Notice, type ReportResponse } from './shared'
import { Review } from './Exam'

// ─────────────────────────────────────────────────────────────────────────────
// Performance report
// ─────────────────────────────────────────────────────────────────────────────
export function ReportStep({ onBack, onInvite }: { onBack: () => void; onInvite: () => void }) {
  const [report, setReport] = useState<ReportResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showReview, setShowReview] = useState(false)
  const [shared, setShared] = useState<string | null>(null)

  useEffect(() => {
    void api<ReportResponse & { error?: string }>('/api/day0/report').then((r) => {
      if (!r.ok) setError(r.data.error ?? 'Could not load your report.')
      else setReport(r.data)
    })
  }, [])

  if (error) return <div><BackLink onClick={onBack} /><Notice tone="error">{error}</Notice></div>
  if (!report) return <div className="flex h-64 items-center justify-center text-[14px] text-gray-500">Preparing your report…</div>
  if (!report.ready) {
    return <div><BackLink onClick={onBack} /><Notice tone="info">Your report appears once you have submitted the topic MCQs or the timed challenge.</Notice></div>
  }

  const t = report.totals
  const ch = report.challenge.status === 'submitted' ? report.challenge : null
  const pr = report.practice.status === 'submitted' ? report.practice : null

  const share = async () => {
    const lines = [
      `My CentuMania Day 0 report — ${report.topic.topic}`,
      `Accuracy: ${t.accuracyPct}% (${t.correct} correct of ${t.attempted} attempted)`,
      ch ? `Timed challenge: ${ch.score} / ${ch.questions} in ${fmtDuration(ch.timeTakenS)}` : null,
      report.board.visible && report.board.me ? `Rank ${report.board.me.rank} of ${report.board.participants}` : null,
      `${window.location.origin}/day-0`,
    ].filter(Boolean).join('\n')
    try {
      if (navigator.share) { await navigator.share({ title: 'CentuMania Day 0 report', text: lines }); return }
      await navigator.clipboard.writeText(lines)
      setShared('Report summary copied. Paste it anywhere to share.')
    } catch { setShared('Sharing was cancelled.') }
  }

  return (
    <div>
      <BackLink onClick={onBack} />
      <Eyebrow>Day 0 performance report</Eyebrow>
      <H2>{report.student}</H2>
      <p className="mt-1 text-[13.5px] text-gray-600">{report.topic.subject} · {report.topic.chapter} · {report.topic.topic}</p>
      {!report.complete && <div className="mt-4"><Notice tone="info">This report covers the topic MCQs only. Take the timed challenge to complete it and appear on the leaderboard.</Notice></div>}

      {/* Headline numbers */}
      <Card ivory className="mt-5">
        <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-center">
          <div className="text-center sm:pr-6">
            <p className="text-[44px] font-semibold leading-none tabular-nums text-gray-900">{t.accuracyPct}%</p>
            <p className="mt-1 text-[12px] font-semibold uppercase tracking-wider text-gray-500">Accuracy</p>
          </div>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Num label="Attempted" value={`${t.attempted} / ${t.questions}`} />
            <Num label="Correct" value={String(t.correct)} />
            <Num label="Incorrect" value={String(t.wrong)} />
            <Num label="Skipped" value={String(t.skipped)} />
          </dl>
        </div>
        <div className="mt-5 grid gap-3 border-t border-amber-100 pt-4 text-[13px] sm:grid-cols-2">
          {pr && <p className="text-gray-700"><strong className="text-gray-900">Topic MCQs:</strong> {pr.correct} of {pr.questions} correct · {fmtDuration(pr.timeTakenS)}</p>}
          {ch && <p className="text-gray-700"><strong className="text-gray-900">Timed challenge:</strong> {ch.score} / {ch.questions} marks · {fmtDuration(ch.timeTakenS)} of {report.challengeMinutes} min</p>}
        </div>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <h3 className="text-[15px] font-semibold text-gray-900">Topic-wise performance</h3>
          <BreakdownList rows={report.topicRows} />
        </Card>
        <Card>
          <h3 className="text-[15px] font-semibold text-gray-900">By question type</h3>
          <BreakdownList rows={report.typeRows} />
        </Card>
        <Card>
          <h3 className="text-[15px] font-semibold text-gray-900">Strengths</h3>
          {report.strengths.length
            ? <ul className="mt-3 space-y-2 text-[13.5px] text-gray-800">{report.strengths.map((s) => <li key={s} className="flex gap-2"><span className="font-bold text-emerald-600" aria-hidden>✓</span>{s}</li>)}</ul>
            : <p className="mt-3 text-[13.5px] text-gray-600">No topic reached 70% accuracy on two or more attempted questions yet.</p>}
        </Card>
        <Card>
          <h3 className="text-[15px] font-semibold text-gray-900">Topics requiring improvement</h3>
          {report.gaps.length
            ? <ul className="mt-3 space-y-2 text-[13.5px] text-gray-800">{report.gaps.map((s) => <li key={s} className="flex gap-2"><span className="font-bold text-amber-600" aria-hidden>!</span>{s}</li>)}</ul>
            : <p className="mt-3 text-[13.5px] text-gray-600">No topic fell below 50% accuracy.</p>}
        </Card>
      </div>

      <Card className="mt-4">
        <h3 className="text-[15px] font-semibold text-gray-900">Recommended next actions</h3>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-[13.5px] leading-relaxed text-gray-800">
          {report.actions.map((a) => <li key={a}>{a}</li>)}
        </ol>
      </Card>

      {report.board.visible && <Leaderboard board={report.board} />}

      <CentumIndexIntro />

      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <Btn onClick={onInvite}>See the full cohort →</Btn>
        <Btn variant="secondary" onClick={share}>Share my report</Btn>
        <Btn variant="secondary" onClick={() => window.print()}>Print / save as PDF</Btn>
      </div>
      {shared && <p className="mt-2 text-[13px] text-gray-600" role="status">{shared}</p>}

      <div className="mt-7">
        <button type="button" onClick={() => setShowReview((v) => !v)} aria-expanded={showReview}
          className="inline-flex min-h-[44px] items-center text-[14px] font-bold text-gray-900 hover:underline">
          {showReview ? 'Hide' : 'Show'} every answer and explanation
        </button>
        {showReview && (
          <>
            {report.review.practice.length > 0 && <><h3 className="mt-4 text-[14px] font-semibold text-gray-900">Topic MCQs</h3><Review items={report.review.practice} /></>}
            {report.review.challenge.length > 0 && <><h3 className="mt-6 text-[14px] font-semibold text-gray-900">Timed challenge</h3><Review items={report.review.challenge} /></>}
          </>
        )}
      </div>
    </div>
  )
}

function Num({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-[12px] font-semibold text-gray-500">{label}</dt><dd className="mt-0.5 text-[20px] font-semibold tabular-nums text-gray-900">{value}</dd></div>
}

function BreakdownList({ rows }: { rows: ReportResponse['topicRows'] }) {
  return (
    <ul className="mt-3 space-y-3.5">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
            <span className="font-semibold text-gray-800">{r.label}</span>
            <span className="shrink-0 tabular-nums text-gray-600">{r.attempted > 0 ? `${r.correct} correct of ${r.attempted} attempted · ${r.accuracyPct}%` : `${r.total} skipped`}</span>
          </div>
          <Bar value={r.correct} max={Math.max(1, r.attempted)} label={`${r.label}: ${r.correct} correct of ${r.attempted} attempted`} />
        </li>
      ))}
    </ul>
  )
}

function Leaderboard({ board }: { board: ReportResponse['board'] }) {
  const top = board.top ?? []
  const meInTop = top.some((e) => e.isMe)
  return (
    <Card className="mt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-gray-900">Day 0 challenge leaderboard</h3>
        <span className="text-[12px] font-semibold text-gray-500">{board.participants} {board.participants === 1 ? 'participant' : 'participants'}</span>
      </div>
      {board.early && (
        <p className="mt-2 rounded-lg bg-white px-3 py-2 text-[12.5px] leading-relaxed text-amber-900">
          <strong>Early leaderboard.</strong> Fewer than {board.minParticipants} students have taken this challenge so far, so ranks will move as more join. Every entry is a real student — nothing is simulated.
        </p>
      )}
      {top.length === 0 ? (
        <p className="mt-3 text-[13.5px] text-gray-600">No one has submitted the timed challenge yet. Take it to be the first on the board.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-gray-200 text-[11px] uppercase tracking-wider text-gray-500">
                <th className="py-2 pr-3 font-bold">Rank</th><th className="py-2 pr-3 font-bold">Student</th>
                <th className="py-2 pr-3 text-right font-bold">Score</th><th className="py-2 pr-3 text-right font-bold">Accuracy</th><th className="py-2 text-right font-bold">Time</th>
              </tr>
            </thead>
            <tbody>
              {top.map((e) => <BoardRow key={e.rank} e={e} />)}
              {!meInTop && board.me && <><tr><td colSpan={5} className="py-1 text-center text-gray-400">…</td></tr><BoardRow e={board.me} /></>}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-[12px] text-gray-500">Ranked by score, then by time taken. Only first name and initial are shown.</p>
    </Card>
  )
}

function BoardRow({ e }: { e: NonNullable<ReportResponse['board']['top']>[number] }) {
  return (
    <tr className={`border-b border-gray-100 last:border-0 ${e.isMe ? 'bg-gray-50 font-bold text-gray-900' : 'text-gray-700'}`}>
      <td className="py-2.5 pr-3 tabular-nums">{e.rank}</td>
      <td className="py-2.5 pr-3">{e.name}{e.isMe && <span className="ml-2 rounded-full bg-gray-900 px-2 py-0.5 text-[10px] font-bold text-white">You</span>}</td>
      <td className="py-2.5 pr-3 text-right tabular-nums">{e.score}</td>
      <td className="py-2.5 pr-3 text-right tabular-nums">{e.accuracyPct}%</td>
      <td className="py-2.5 text-right tabular-nums">{fmtDuration(e.timeTakenS)}</td>
    </tr>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Centum Index introduction
// ─────────────────────────────────────────────────────────────────────────────
const CI_PARTS = [
  { w: '40%', name: 'Accuracy',    text: 'How many of the questions you attempt you get right, on the first try.' },
  { w: '25%', name: 'Completion',  text: 'How much of each day’s assigned work you actually finish.' },
  { w: '20%', name: 'Consistency', text: 'How regularly you show up — studying every day counts more than one long day.' },
  { w: '15%', name: 'Improvement', text: 'Whether your results are rising compared with your own earlier days.' },
]

function CentumIndexIntro() {
  return (
    <Card ivory className="mt-4">
      <h3 className="text-[15px] font-semibold text-gray-900">The Centum Index</h3>
      <p className="mt-1.5 text-[13.5px] leading-relaxed text-gray-700">
        In the cohort, every student has a Centum Index (CI): one number that measures preparation discipline and improvement, not just a single test score.
      </p>
      <p className="mt-3 rounded-xl bg-white px-4 py-3 text-center text-[13px] font-bold text-gray-900 ring-1 ring-inset ring-amber-200">
        CI = 0.40 × Accuracy + 0.25 × Completion + 0.20 × Consistency + 0.15 × Improvement
      </p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {CI_PARTS.map((p) => (
          <li key={p.name} className="rounded-xl bg-white px-4 py-3 ring-1 ring-inset ring-gray-200">
            <p className="text-[13px] font-semibold text-gray-900">{p.name} <span className="font-semibold text-gray-900">· {p.w}</span></p>
            <p className="mt-1 text-[13px] leading-relaxed text-gray-600">{p.text}</p>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[13px] leading-relaxed text-gray-700">
        <strong className="text-gray-900">Why you have no CI today:</strong> consistency and improvement can only be measured across several days. One demo session is not enough, so this page shows a Day 0 performance report instead of a Centum Index. Your test score above and the Centum Index are separate measures — one is how you did today, the other is how you prepare over time.
      </p>
    </Card>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Cohort invitation
// ─────────────────────────────────────────────────────────────────────────────
export function InviteStep({ config, alreadyInterested, onBack }: { config: Day0Config; alreadyInterested: boolean; onBack: () => void }) {
  const c = config.cohort
  const [interested, setInterested] = useState(alreadyInterested)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<'join' | 'interest' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const tba = <span className="font-semibold text-gray-500">To be announced</span>

  const join = async () => {
    setBusy('join'); setError(null)
    const r = await api<{ enrollUrl?: string; error?: string }>('/api/day0/interest', { action: 'enroll_click' })
    if (!r.ok) { setBusy(null); setError(r.data.error ?? 'Could not continue. Please try again.'); return }
    window.location.assign(r.data.enrollUrl || '/payment')
  }
  const sendInterest = async () => {
    setBusy('interest'); setError(null)
    const r = await api<{ error?: string }>('/api/day0/interest', { action: 'interest', note })
    setBusy(null)
    if (!r.ok) setError(r.data.error ?? 'Could not save this. Please try again.')
    else setInterested(true)
  }

  const waText = encodeURIComponent('Hello CentuMania, I completed Day 0 and would like to know about the upcoming cohort.')

  return (
    <div>
      <BackLink onClick={onBack} />
      <Eyebrow>The full cohort</Eyebrow>
      <H2>You experienced one day of CentuMania.</H2>
      <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-gray-700">
        Imagine what {c.days ? `${c.days} days` : 'a full programme'} of structured preparation, daily learning, competitive practice and measurable improvement can do.
      </p>

      <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_340px]">
        <Card>
          <h3 className="text-[15px] font-semibold text-gray-900">What the full cohort includes</h3>
          <ul className="mt-3 grid gap-2.5 text-[13.5px] text-gray-800 sm:grid-cols-2">
            {c.includes.map((i) => <li key={i} className="flex gap-2"><span className="font-bold text-gray-900" aria-hidden>✓</span>{i}</li>)}
            {c.classroomSessions === true && <li className="flex gap-2"><span className="font-bold text-gray-900" aria-hidden>✓</span>Physical classroom sessions</li>}
          </ul>
          {c.schedule && (
            <>
              <h3 className="mt-6 text-[15px] font-semibold text-gray-900">Class schedule</h3>
              <p className="mt-2 whitespace-pre-line text-[13.5px] leading-relaxed text-gray-700">{c.schedule}</p>
            </>
          )}
        </Card>

        <Card ivory>
          <dl className="space-y-4 text-[13.5px]">
            <div><dt className="text-[12px] font-bold uppercase tracking-wider text-gray-500">Batch starts</dt><dd className="mt-0.5 text-[17px] font-semibold text-gray-900">{c.startDate ? fmtDate(c.startDate) : tba}</dd></div>
            <div><dt className="text-[12px] font-bold uppercase tracking-wider text-gray-500">Programme length</dt><dd className="mt-0.5 text-[17px] font-semibold text-gray-900">{c.days ? `${c.days} days` : tba}</dd></div>
            <div>
              <dt className="text-[12px] font-bold uppercase tracking-wider text-gray-500">Fee</dt>
              <dd className="mt-0.5 text-[17px] font-semibold text-gray-900">
                {c.priceINR ? <>₹{c.priceINR.toLocaleString('en-IN')}{c.originalINR && c.originalINR > c.priceINR ? <span className="ml-2 text-[13px] font-semibold text-gray-400 line-through">₹{c.originalINR.toLocaleString('en-IN')}</span> : null}</> : tba}
              </dd>
            </div>
          </dl>
          {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
          <div className="mt-5 space-y-2.5">
            <Btn full onClick={join} loading={busy === 'join'} className="uppercase tracking-wide">Join the upcoming CentuMania cohort</Btn>
            {c.whatsapp && (
              <a href={`https://wa.me/${c.whatsapp}?text=${waText}`} target="_blank" rel="noopener noreferrer"
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-white px-5 text-[14px] font-bold text-gray-800 ring-1 ring-inset ring-gray-300 hover:bg-gray-50">
                Ask a question on WhatsApp
              </a>
            )}
          </div>
        </Card>
      </div>

      <Card className="mt-4">
        {interested ? (
          <Notice tone="ok">Your interest is recorded. The CentuMania team will contact you on your registered mobile number with the batch details.</Notice>
        ) : (
          <>
            <h3 className="text-[15px] font-semibold text-gray-900">Not ready to join today?</h3>
            <p className="mt-1 text-[13.5px] text-gray-600">Tell us you are interested and we will contact you when the batch details are confirmed.</p>
            <label htmlFor="d0-note" className="mt-4 block text-[13px] font-semibold text-gray-800">Anything you want us to know? (optional)</label>
            <textarea id="d0-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3}
              className="mt-1.5 w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-[14px] text-gray-900 focus:border-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-300" />
            <div className="mt-3"><Btn variant="secondary" onClick={sendInterest} loading={busy === 'interest'}>I am interested — contact me</Btn></div>
          </>
        )}
      </Card>
    </div>
  )
}
