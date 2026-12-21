'use client'

/**
 * Day 0 — the Nila learning flow: the day's segments (any number), each with its video,
 * notes, assessment, feedback, retries and mastery; then the full report.
 *
 *   Monitor   → <Player> reports real playback to the server
 *   Evaluator → <Assessment> (paper from the server, graded on the server)
 *   Mentor    → <FeedbackPanel> (rule-based feedback stored with the attempt)
 *
 * Every figure on these screens is read back from /api/day0/ramya.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Feedback } from '@/src/lib/day0/ramya'
import type { RamyaReport, RetryGate, ReviewRow, RewardsView, SegmentView } from '@/src/lib/day0/ramya-server'
import { api, BackLink, Bar, Btn, Card, Eyebrow, fmtClock, fmtDuration, H2, Notice } from './shared'
import { NotesStyle } from './StudySteps'
import { pad2, RankBoard, tierOf, type BoardLevel } from './RankBoard'
import { STAR_SHARE } from '@/src/lib/day0/rewards'
import { CountUp, LockIcon, PlayButton, Ring, Sheet, sfx } from './game'

const fmtN = (n: number) => n.toLocaleString('en-IN')

const MONO = 'font-mono tabular-nums'
const TILE = 'bg-[#131822] px-3 py-3'
/** How a segment was cleared, or what a clear is still worth. */
function TierPill({ n, won = true }: { n: number; won?: boolean }) {
  const text = won ? tierOf(n) : n >= 3 ? 'Full value on this attempt' : `${Math.round((STAR_SHARE[n] ?? 0) * 100)}% value on the next attempt`
  return <span className={`inline-block rounded-md border px-2 py-1 font-mono text-[11px] uppercase tracking-wider ${won && n > 0 ? 'border-[#F59E0B]/50 text-[#F59E0B]' : 'border-white/20 text-slate-300'}`}>{text}</span>
}
function Tiles({ rows }: { rows: [string, string][] }) {
  return (
    <dl className={`grid gap-px overflow-hidden rounded-lg bg-white/10 ${rows.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
      {rows.map(([k, v]) => (
        <div key={k} className={TILE}>
          <dt className="font-mono text-[10.5px] uppercase tracking-wider text-slate-500">{k}</dt>
          <dd className={`mt-0.5 text-[15px] text-white ${MONO}`}>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

/** The strip at the top of a segment: which one, what it is worth, where the student stands. */
function LevelBanner({ seg, rw, total, submitted, mastered, phase, arena }: {
  seg: SegmentView; rw?: RewardsView; total: number; submitted: number; mastered: boolean; phase: string
  arena?: boolean   // a tournament class: the rank lives on the hub, so this screen shows points only
}) {
  const i = rw ? rw.segments.findIndex((x) => x.key === seg.key) : -1
  const sx = i >= 0 ? rw!.segments[i] : undefined
  const stake = submitted === 0 ? 3 : submitted === 1 ? 2 : 1
  const places = i >= 0 ? rw!.climb.perLevel[i] : 0
  const gained = i >= 0 ? rw!.climb.gained[i] : 0
  return (
    <div className="mt-3 rounded-xl border border-white/[0.08] bg-[#0B0E14] p-4 text-white sm:p-5">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#F59E0B]">{arena && total === 1 ? 'Class' : `${arena ? 'Part' : 'Segment'} ${pad2(seg.position)} / ${pad2(total)}`} · {phase}</p>
      <h2 className="mt-1.5 text-[20px] font-semibold leading-tight tracking-tight sm:text-[23px]">{seg.title}</h2>
      {rw && (
        <div className="mt-3">
          <Tiles rows={arena ? [['Points', sx ? `${sx.earned}/${sx.max}` : '—']] : [
            ['Climb rank', `#${fmtN(rw.climb.rank)}`],
            [mastered ? 'Climbed' : 'Rank value', `▲ ${fmtN(mastered ? gained : Math.round(places * (STAR_SHARE[stake] ?? 0)))}`],
            ['Points', sx ? `${sx.earned}/${sx.max}` : '—'],
          ]} />
        </div>
      )}
    </div>
  )
}

/** Shown the moment a paper is graded: the session's numbers and the rank moving. */
function LevelResult({ result, seg, rw, isLast, onNext, arena }: { result: Result; seg: SegmentView; rw?: RewardsView; isLast: boolean; onNext: () => void; arena?: boolean }) {
  const i = rw ? rw.segments.findIndex((x) => x.key === seg.key) : -1
  const a = result.attempt, fa = result.firstAttempt
  useEffect(() => { if (result.mastered) sfx.win(); else sfx.fail() }, [result.mastered])
  const stats: [string, string][] = [
    ['Accuracy', `${a.accuracyPct}% · ${a.correct}/${a.total}`],
    ['First attempt', `${fa.accuracyPct}% · ${fa.correct}/${fa.total}`],
    ['Time taken', a.durationS === null ? '—' : fmtDuration(a.durationS)],
    ['Per question', secs(a.avgResponseMs)],
  ]
  const shell = 'mt-4 rounded-xl border border-white/[0.08] bg-[#0B0E14] p-5 text-white sm:p-6'
  if (result.mastered) {
    const stars = rw?.stars[seg.key] ?? 0, gained = i >= 0 ? rw!.climb.gained[i] : 0
    return (
      <div className={shell} role="status">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate-400">{arena ? 'Class cleared · vault door open' : `Session telemetry · segment ${pad2(seg.position)} cleared`}</p>
          <TierPill n={stars} />
        </div>
        {rw && !arena && (
          <div className="mt-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate-500">Climb rank</p>
            <p className={`mt-1 text-[42px] font-semibold leading-none ${MONO}`}>#<CountUp from={rw.climb.rank + gained} to={rw.climb.rank} ms={1600} delay={300} /></p>
            <p className={`mt-2 text-[13px] text-[#F59E0B] ${MONO}`}>▲ +{fmtN(gained)} from #{fmtN(rw.climb.rank + gained)}</p>
          </div>
        )}
        <div className="mt-5"><Tiles rows={stats} /></div>
        <PlayButton className="mt-5 w-full" onClick={onNext}>{arena ? (isLast ? 'Back to the room →' : `Go to Part ${pad2(seg.position + 1)} →`) : isLast ? 'Open the Day 0 report →' : `Proceed to Segment ${pad2(seg.position + 1)} →`}</PlayButton>
      </div>
    )
  }
  return (
    <div className={shell} role="status">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate-400">Session telemetry · attempt {pad2(a.no)} · not cleared</p>
        <TierPill n={a.no === 1 ? 2 : 1} won={false} />
      </div>
      <p className={`mt-5 text-[42px] font-semibold leading-none ${MONO}`}>{a.correct}/{a.total} <span className="text-[18px] text-slate-400">· {a.accuracyPct}%</span></p>
      <p className="mt-2 text-[13.5px] leading-relaxed text-slate-300">A segment clears only at 100%. The retry is a new paper, and it opens after you re-watch the parts listed below.</p>
      <div className="mt-5"><Tiles rows={stats} /></div>
    </div>
  )
}

export interface RamyaState { watermark?: string[]; minWatchPct: number; segments: SegmentView[]; rewards?: RewardsView }
type AttemptView = SegmentView['attempts'][number]
interface PaperQ { id: string; qtype: string; label: string; q: string; options: { k: number; text: string }[] }
interface Paper { submitted: false; attemptId: string; attemptNo: number; questions: PaperQ[]; secondsLeft: number; limitSeconds: number }
interface Result {
  submitted: true; attempt: AttemptView; mastered: boolean; firstAttempt: AttemptView; attempts: AttemptView[]
  feedback: Feedback | null; review: ReviewRow[]; rewards?: RewardsView; retry?: RetryGate | null
}
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`

// ── Rewards: points, badges, streak, leaderboard ────────────────────────────────
function BadgeRow({ badges, showLocked = true }: { badges: RewardsView['badges']; showLocked?: boolean }) {
  const list = showLocked ? badges : badges.filter((b) => b.earned)
  if (list.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-2">
      {list.map((b) => (
        <li key={b.key} title={b.how}
          className={`rounded-md border px-2.5 py-1.5 font-mono text-[11.5px] uppercase tracking-wide ${b.earned ? 'border-[#10B981]/40 text-[#10B981]' : 'border-white/10 text-[#525C70]'}`}>
          {b.name}<span className="sr-only">{b.earned ? ' — earned' : ` — not earned yet. ${b.how}`}</span>
        </li>
      ))}
    </ul>
  )
}

function RewardsCard({ rw, badgesOnly = false }: { rw: RewardsView; badgesOnly?: boolean }) {
  const earned = rw.badges.filter((b) => b.earned).length
  const nextBadge = rw.badges.find((b) => !b.earned)
  return (
    <Card className="mt-4">
      {badgesOnly && <p className="mb-3 font-mono text-[11.5px] uppercase tracking-[0.14em] text-gray-500">Achievements · {earned}/{rw.badges.length}</p>}
      {!badgesOnly && <><div className="grid gap-4 sm:grid-cols-3">
        <div>
          <p className="text-[12px] font-bold uppercase tracking-wider text-gray-500">points earned today</p>
          <p className="mt-0.5 text-[22px] font-semibold tabular-nums text-gray-900">{rw.xp} <span className="text-[14px] font-bold text-gray-500">/ {rw.maxXp}</span></p>
        </div>
        <div>
          <p className="text-[12px] font-bold uppercase tracking-wider text-gray-500">Streak</p>
          <p className="mt-0.5 text-[22px] font-semibold tabular-nums text-gray-900">{rw.streakDays === 1 ? 'Day 1' : 'Not started'}</p>
        </div>
        <div>
          <p className="text-[12px] font-bold uppercase tracking-wider text-gray-500">Badges</p>
          <p className="mt-0.5 text-[22px] font-semibold tabular-nums text-gray-900">{earned} <span className="text-[14px] font-bold text-gray-500">/ {rw.badges.length}</span></p>
        </div>
      </div>
      <div className="mt-3"><Bar value={rw.xp} max={rw.maxXp} label="points earned today" /></div><div className="mt-4" /></>}
      <BadgeRow badges={rw.badges} />
      {nextBadge && <p className="mt-3 text-[12.5px] text-gray-600"><strong>Next badge — {nextBadge.name}:</strong> {nextBadge.how}</p>}
      <p className="mt-2 text-[12px] text-gray-500">
        {rw.streakDays === 1
          ? 'Your streak starts today. One day can only ever be Day 1 — it grows when you study on the following days.'
          : 'Your streak starts when you finish a class or submit an assessment today.'}
        {' '}Points and achievements are calculated from your recorded playback and attempts, not from clicks.
      </p>
    </Card>
  )
}

function XpBoard({ board }: { board: RewardsView['board'] }) {
  if (!board.visible) return null
  const rows = board.me && !board.top.some((r) => r.isMe) ? [...board.top, board.me] : board.top
  return (
    <Card className="mt-4">
      <p className="text-[14px] font-bold text-gray-900">Day 0 leaderboard</p>
      {rows.length === 0
        ? <p className="mt-1 text-[13px] text-gray-600">No one has submitted an assessment yet. Submit your first one to appear here.</p>
        : (
          <>
            <p className="mt-1 text-[12.5px] text-gray-600">
              {board.participants} student{board.participants === 1 ? '' : 's'} so far, ranked by points. Every entry is a real student — nothing is simulated.
              {board.early ? ` Fewer than ${board.minParticipants} have taken part, so ranks will move as more join.` : ''}
              {!board.me ? ' You appear here after your first submitted assessment.' : ''}
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[360px] border-collapse text-left text-[13px]">
                <thead><tr className="text-gray-500">{['Rank', 'Student', 'points', 'Mastered', 'First attempts'].map((h) => <th key={h} className="border-b border-gray-200 py-2 pr-3 font-semibold">{h}</th>)}</tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.rank} className={`tabular-nums ${r.isMe ? 'bg-gray-50 font-bold text-gray-900' : 'text-gray-800'}`}>
                      <td className="border-b border-gray-100 py-2 pl-2 pr-3">{r.rank}</td>
                      <td className="border-b border-gray-100 py-2 pr-3">{r.name}{r.isMe ? ' (you)' : ''}</td>
                      <td className="border-b border-gray-100 py-2 pr-3">{r.xp}</td>
                      <td className="border-b border-gray-100 py-2 pr-3">{r.mastered}</td>
                      <td className="border-b border-gray-100 py-2">{r.firstAttemptPct === null ? '—' : `${r.firstAttemptPct}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
    </Card>
  )
}

/** The reward for one segment: what was earned in it, what is still open, and where that leaves the student. */
function SegmentReward({ rw, segKey, mastered, isLast, arena }: { rw: RewardsView; segKey: string; mastered: boolean; isLast: boolean; arena?: boolean }) {
  const sx = rw.segments.find((x) => x.key === segKey)
  if (!sx) return null
  const done = rw.segments.filter((x) => x.lines.some((l) => l.label === 'Class mastered' && l.earned)).length
  return (
    <Card className="mt-4" ivory={mastered}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-[12px] font-bold uppercase tracking-wider text-gray-500">{arena ? (mastered ? 'This class: how you scored' : 'This class: points to win') : mastered ? `Segment ${sx.position} — how you scored` : `Segment ${sx.position} — points to win`}</p>
          <p className="mt-0.5 text-[22px] font-semibold tabular-nums text-gray-900">{mastered ? '+' : ''}{sx.earned} points <span className="text-[14px] font-bold text-gray-500">of {sx.max}</span></p>
        </div>
        {mastered && !(arena && rw.segments.length === 1) && <p className="text-[13px] font-bold text-emerald-800">{done} of {rw.segments.length} segments cleared{isLast ? '' : ` · ${rw.segments.length - done} to go`}</p>}
      </div>
      <div className="mt-3"><Bar value={sx.earned} max={sx.max} label={`points earned in segment ${sx.position}`} /></div>
      <ul className="mt-3 space-y-1 text-[13px]">
        {sx.lines.map((l) => (
          <li key={l.label} className={`flex items-baseline justify-between gap-3 tabular-nums ${l.earned ? 'text-gray-900' : 'text-gray-500'}`}>
            <span><span aria-hidden>{l.earned ? '✓ ' : '○ '}</span>{l.label}<span className="sr-only">{l.earned ? ' — earned' : ' — not earned'}</span></span>
            <span className="shrink-0 font-bold">{l.earned ? `+${l.xp}` : mastered ? '0' : `${l.xp}`} points</span>
          </li>
        ))}
      </ul>
      {mastered && (
        <>
          {rw.badges.some((b) => b.earned) && <div className="mt-4"><p className="mb-2 text-[12px] font-bold uppercase tracking-wider text-gray-500">Badges so far</p><BadgeRow badges={rw.badges} showLocked={false} /></div>}
          <p className="mt-3 text-[13px] text-gray-700">
            {arena ? 'Total for this class' : 'Total today'}: <strong className="tabular-nums">{rw.xp} / {rw.maxXp} points</strong>
            {!arena && rw.board.visible && rw.board.me ? <> · Rank <strong className="tabular-nums">{rw.board.me.rank}</strong> of {rw.board.participants} on the Day 0 leaderboard</> : null}
          </p>
        </>
      )}
    </Card>
  )
}

// ── Home: the map is the screen ─────────────────────────────────────────────
export function RamyaHome({ ramya, title, topic, firstName, onOpen, onReport, onInvite }: {
  ramya: RamyaState; title: string; topic: string; firstName: string
  onOpen: (key: string) => void; onReport: () => void; onInvite: () => void
}) {
  const segs = ramya.segments, rw = ramya.rewards
  const mastered = segs.filter((s) => s.status === 'mastered').length
  const allDone = mastered === segs.length
  const next = segs.find((s) => s.status !== 'mastered' && s.status !== 'locked')
  const hasReport = segs.some((s) => s.attempts.length > 0)
  const [pick, setPick] = useState<string | null>(null)
  const closePick = useCallback(() => setPick(null), [])
  const levels: BoardLevel[] = segs.map((s, i) => ({
    key: s.key, position: s.position, title: s.title,
    state: s.status === 'mastered' ? 'cleared' : s.status === 'locked' ? 'locked' : 'current',
    stars: rw?.stars[s.key] ?? 0, places: rw?.climb.perLevel[i] ?? 0, gained: rw?.climb.gained[i] ?? 0,
    seconds: s.endS - s.startS, questions: s.paperSize, started: !!s.monitor.firstPlayAt, watchPct: s.monitor.completionPct,
  }))
  const sel = segs.find((s) => s.key === pick), selIdx = sel ? segs.indexOf(sel) : -1
  const selDone = sel?.status === 'mastered'
  const stake = !sel ? 0 : selDone ? rw?.stars[sel.key] ?? 0 : sel.attempts.length === 0 ? 3 : sel.attempts.length === 1 ? 2 : 1

  return (
    <div className="pb-8">
      <div className="mb-3 text-[#F3F5F8]">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#F59E0B]">{title}</p>
        <h2 className="mt-0.5 text-[22px] font-semibold leading-tight tracking-tight">{allDone ? `Day 0 complete${firstName ? `, ${firstName}` : ''}!` : `Keep climbing${firstName ? `, ${firstName}` : ''}`}</h2>
        <p className="text-[13px] text-[#8B95A7]">{topic}</p>
      </div>

      <div className="mb-3 rounded-xl border border-[#F59E0B]/60 bg-[#131822] p-4 text-[#F3F5F8]">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#F59E0B]">{allDone ? 'Day 0 complete' : 'Do this next'}</p>
        {next ? (
          <>
            <p className="mt-1 text-[17px] font-semibold leading-snug">Segment {next.position}: {next.title}</p>
            <p className="mt-1 text-[13.5px] leading-relaxed text-[#8B95A7]">
              {next.retry && !next.retry.ready ? 'You have tried the questions once. Re-watch the parts you got wrong, then try again.'
                : next.monitor.completionPct >= ramya.minWatchPct ? `Class watched. Answer the ${next.paperSize} questions to clear it.`
                : `Watch the ${fmtDuration(next.endS - next.startS)} class, then answer ${next.paperSize} questions. Get all right and your rank climbs.`}
            </p>
            <PlayButton className="mt-3 w-full" onClick={() => onOpen(next.key)}>{next.monitor.firstPlayAt ? 'Continue' : 'Start'} Segment {next.position} →</PlayButton>
          </>
        ) : (
          <>
            <p className="mt-1 text-[17px] font-semibold leading-snug">All {segs.length} segments cleared.</p>
            <PlayButton className="mt-3 w-full" onClick={onReport}>Open the Day 0 report →</PlayButton>
          </>
        )}
      </div>

      {rw && <RankBoard levels={levels} applicants={rw.climb.applicants} days={rw.climb.days} rank={rw.climb.rank} trialDays={rw.trialDays} closesAt={rw.closesAt} dayLabel="Day 0" onOpen={(k) => { sfx.tap(); setPick(k) }} />}

      <details className="d0-dark mt-4 rounded-xl border border-white/[0.08] bg-[#131822] px-4 pb-1">
        <summary className="min-h-[48px] cursor-pointer py-3.5 text-[14px] font-semibold text-[#F3F5F8]">More: achievements, leaderboard, report</summary>
        {rw && <RewardsCard rw={rw} badgesOnly />}
        <details className="mt-4 rounded-lg border border-gray-200/80 bg-white px-4 sm:px-5">
          <summary className="min-h-[48px] cursor-pointer py-3.5 text-[14px] font-bold text-gray-900">How a segment works</summary>
          <p className="pb-4 text-[13px] leading-relaxed text-gray-600">
            Each segment is one short class and its questions. Nila, CentuMania’s learning-intelligence system, records how much of the class actually played,
            grades your answers, keeps your first attempt on record, and tells you exactly which part of the class and which notes to
            revisit before you retry. A segment clears only at 100%. It pays its full rank value on the first attempt, 75% on the second and 50% after that.
            The rules are the same for everyone: the whole class must play before the questions open, the questions run against a clock,
            and a retry opens only after you have re-watched the parts you got wrong.
          </p>
        </details>
        {rw && <XpBoard board={rw.board} />}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={onReport} disabled={!hasReport}
            className="min-h-[64px] rounded-lg border border-gray-200/80 bg-white p-4 text-left hover:border-gray-300 disabled:cursor-not-allowed disabled:opacity-60">
            <p className="text-[14px] font-bold text-gray-900">Day 0 report card</p>
            <p className="mt-0.5 text-[12.5px] text-gray-600">{hasReport ? 'Rank, first attempts, retries and what to do next.' : 'Opens after your first submitted questions.'}</p>
          </button>
          <button type="button" onClick={onInvite}
            className="min-h-[64px] rounded-lg border border-gray-200/80 bg-white p-4 text-left hover:border-gray-300">
            <p className="text-[14px] font-bold text-gray-900">The full CentuMania cohort</p>
            <p className="mt-0.5 text-[12.5px] text-gray-600">What the complete programme includes and how to join.</p>
          </button>
        </div>
      </details>

      <Sheet open={!!sel} onClose={closePick} title={sel ? `Segment ${pad2(sel.position)} / ${pad2(segs.length)}` : 'Segment'} tone="dark">
        {sel && (
          <div>
            <h3 className="text-[20px] font-semibold leading-tight">{sel.title}</h3>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-slate-400">{sel.summary}</p>
            <div className="mt-4">
              <Tiles rows={[
                ['Class', fmtDuration(sel.endS - sel.startS)],
                ['Questions', String(sel.paperSize)],
                ['Time limit', fmtDuration(sel.paperSeconds)],
                [selDone ? 'Climbed' : 'Rank value', rw && selIdx >= 0 ? `▲ ${fmtN(selDone ? rw.climb.gained[selIdx] : Math.round(rw.climb.perLevel[selIdx] * (STAR_SHARE[stake] ?? 0)))}` : '—'],
              ]} />
            </div>
            <div className="mt-3"><TierPill n={stake} won={!!selDone} /></div>
            <PlayButton className="mt-5 w-full" onClick={() => { setPick(null); onOpen(sel.key) }}>
              {selDone ? 'Review segment' : sel.monitor.firstPlayAt ? 'Continue segment' : `Start segment ${pad2(sel.position)}`}
            </PlayButton>
          </div>
        )}
      </Sheet>
    </div>
  )
}

// ── Monitor: the player ─────────────────────────────────────────────────────
interface Span { from: number; to: number; rate: number; visible: boolean }
interface PlayerEvent { type: string; from?: number; to?: number; rate?: number }
interface Beat { displaced?: boolean; error?: string; ok?: boolean; completionPct: number; verifiedSeconds: number; backgroundSeconds: number; assessmentOpen: boolean; monitor?: SegmentView['monitor']; retry?: RetryGate | null }
const HEARTBEAT_MS = 10_000
const RATES = [0.75, 1, 1.25, 1.5]

function Player({ seg, jump, onBeat, cap, free, mark }: {
  mark?: string[]   // the student's own details, drawn over the video
  seg: SegmentView; jump: { s: number; n: number } | null; onBeat: (b: Beat) => void
  /** The class is verified without a gap up to here; until the whole class is verified nothing beyond it can be reached. */
  cap: number; free: boolean
}) {
  const video = useRef<HTMLVideoElement>(null)
  const capRef = useRef(cap)
  useEffect(() => { if (cap > capRef.current) capRef.current = cap }, [cap])
  const [held, setHeld] = useState(false)
  const [displaced, setDisplaced] = useState('')
  // The watermark moves to a new spot every few seconds, and playback stops if it is removed or hidden.
  const markEl = useRef<HTMLDivElement>(null)
  const [markAt, setMarkAt] = useState({ x: 8, y: 12 })
  const hasMark = !!mark && mark.length > 0
  useEffect(() => {
    if (!hasMark) return
    const id = window.setInterval(() => {
      setMarkAt({ x: 4 + Math.random() * 60, y: 6 + Math.random() * 72 })
      const el = markEl.current, v = video.current
      const cs = el && el.isConnected ? getComputedStyle(el) : null
      if (v && !v.paused && (!cs || cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.1)) v.pause()
    }, 7000)
    return () => window.clearInterval(id)
  }, [hasMark])
  const box = useRef<HTMLDivElement>(null)
  const [fs, setFs] = useState(false)     // the browser's own full screen
  const [fill, setFill] = useState(false) // fallback: fill the window when the browser refuses full screen
  const full = fs || fill
  // In the fallback on an upright phone, turn the player sideways so the class is landscape.
  const [portrait, setPortrait] = useState(false)
  useEffect(() => {
    if (!fill) return
    const on = () => setPortrait(navigator.maxTouchPoints > 0 && window.innerHeight > window.innerWidth && window.innerWidth < 900) // touch phones only
    on()
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [fill])
  const sideways = fill && portrait
  useEffect(() => {
    const on = () => setFs(document.fullscreenElement === box.current)
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])
  // Fullscreen keeps these controls (so seeking stays inside the segment). iPhones
  // cannot put a page element fullscreen, so there the video's own fullscreen is used.
  const toggleFull = async () => {
    const el = box.current, v = video.current
    if (!el || !v) return
    if (fill) { setFill(false); return }
    if (document.fullscreenElement) { await document.exitFullscreen().catch(() => {}); return }
    if (typeof el.requestFullscreen === 'function') {
      // Some embedded browsers refuse, or never answer: give it a second, then fill the window instead.
      const ok = await Promise.race([
        el.requestFullscreen().then(() => true, () => false),
        new Promise<boolean>((r) => window.setTimeout(() => r(false), 1000)),
      ])
      if (!ok && !document.fullscreenElement) { setFill(true); return }
      const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }
      if (window.innerWidth < 900) void o.lock?.('landscape').catch(() => {})
      return
    }
    // iPhone: no element full screen, only the video's own.
    const ios = (v as HTMLVideoElement & { webkitEnterFullscreen?: () => void }).webkitEnterFullscreen
    if (typeof ios === 'function') { try { ios.call(v); return } catch { /* fall through */ } }
    setFill(true)
  }
  const tr = useRef({ span: null as Span | null, done: [] as Span[], events: [] as PlayerEvent[], lastT: seg.startS, session: '', busy: false, atEnd: false })
  const [t, setT] = useState(seg.monitor.lastPositionS ?? seg.startS)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(1)
  const [failed, setFailed] = useState('')
  // The link the player started with is kept for the whole sitting: a fresh one arrives with every
  // refresh of the lesson, and swapping it in would restart the video under the student.
  const [src, setSrc] = useState(seg.videoUrl)

  const tries = useRef(0)
  const reloadVideo = useCallback((manual: boolean) => {
    const v = video.current; if (!v) return
    if (manual) tries.current = 0
    setFailed('')
    const at = tr.current.lastT
    const again = () => { v.removeEventListener('loadedmetadata', again); try { v.currentTime = at } catch { /* not seekable yet */ } }
    v.addEventListener('loadedmetadata', again)
    if (seg.videoUrl && seg.videoUrl !== src) setSrc(seg.videoUrl); else v.load()
  }, [src, seg.videoUrl])
  const [muted, setMuted] = useState(false)
  const len = seg.endS - seg.startS

  const closeSpan = useCallback(() => {
    const s = tr.current.span
    if (s && s.to - s.from > 0.05) tr.current.done.push(s)
    tr.current.span = null
  }, [])

  const flush = useCallback(async () => {
    const x = tr.current
    if (x.busy) return
    const cur = x.span
    const spans = [...x.done]
    if (cur && cur.to - cur.from > 0.2) { spans.push({ ...cur }); cur.from = cur.to }
    const events = x.events
    x.done = []; x.events = []
    x.busy = true
    const r = await api<Beat>('/api/day0/ramya', {
      action: 'playback', segment: seg.key, session: x.session, spans, events, position: video.current?.currentTime ?? x.lastT,
    })
    x.busy = false
    if (r.ok && typeof r.data.completionPct === 'number') onBeat(r.data)
    else if (r.status === 409 && r.data.displaced) { video.current?.pause(); setDisplaced(r.data.error ?? 'This account is playing somewhere else.') }
    else if (r.status === 0) { x.done.unshift(...spans); x.events.unshift(...events) } // offline: keep and resend
  }, [seg.key, onBeat])

  useEffect(() => {
    const x = tr.current
    x.session = crypto.randomUUID()
    const timer = window.setInterval(() => void flush(), HEARTBEAT_MS)
    const onVis = () => {
      const v = video.current
      closeSpan()
      const visible = document.visibilityState === 'visible'
      x.events.push({ type: visible ? 'visible' : 'hidden', from: v?.currentTime })
      // Time played while the page is hidden is never counted, so stop the class instead of letting it run unseen.
      if (v && !visible && !v.paused) { v.pause(); return }
      if (v && !v.paused) x.span = { from: v.currentTime, to: v.currentTime, rate: v.playbackRate, visible }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.clearInterval(timer); document.removeEventListener('visibilitychange', onVis)
      closeSpan(); void flush()
    }
  }, [flush, closeSpan])

  // A "re-watch this part" request from Nila's feedback.
  useEffect(() => {
    const v = video.current
    if (!jump || !v) return
    const x = tr.current
    closeSpan()
    x.events.push({ type: 'seek', from: v.currentTime, to: jump.s })
    v.currentTime = jump.s; x.lastT = jump.s
    void v.play().catch(() => {})
    v.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [jump, closeSpan])

  const onTime = () => {
    const v = video.current
    if (!v) return
    const x = tr.current, now = v.currentTime
    if (now >= seg.endS) {
      // Reaching the end is reported once; setting currentTime below fires timeupdate again.
      if (x.atEnd) return
      x.atEnd = true
      if (x.span) x.span.to = seg.endS
      closeSpan(); x.events.push({ type: 'ended', from: seg.endS })
      v.pause(); v.currentTime = seg.endS; x.lastT = seg.endS; setT(seg.endS)
      void flush(); return
    }
    x.atEnd = false
    if (now < seg.startS - 0.5) { v.currentTime = seg.startS; return }
    if (!v.paused && !v.seeking) {
      const visible = document.visibilityState === 'visible'
      const d = now - x.lastT, limit = (visible ? 2 : 20) * v.playbackRate
      if (x.span && d >= 0 && d <= limit) {
        x.span.to = now
        if (now > capRef.current && now - capRef.current <= limit + 1) capRef.current = now
      } else { closeSpan(); x.span = { from: now, to: now, rate: v.playbackRate, visible } }
    }
    x.lastT = now; setT(now)
  }
  const seek = (to: number) => {
    const v = video.current
    if (!v) return
    const lim = free ? seg.endS - 0.5 : Math.min(seg.endS - 0.5, capRef.current)
    if (to > lim + 1) setHeld(true)
    const target = Math.min(lim, Math.max(seg.startS, to)), x = tr.current
    closeSpan(); x.events.push({ type: 'seek', from: v.currentTime, to: target })
    v.currentTime = target; x.lastT = target; setT(target)
    if (!v.paused) x.span = { from: target, to: target, rate: v.playbackRate, visible: document.visibilityState === 'visible' }
  }
  const toggle = () => {
    const v = video.current
    if (!v) return
    if (v.paused) { if (v.currentTime >= seg.endS - 0.5) seek(seg.startS); void v.play().catch(() => {}) } else v.pause()
  }
  const changeRate = (r: number) => {
    const v = video.current
    if (!v) return
    closeSpan(); v.playbackRate = r; setRate(r)
    tr.current.events.push({ type: 'rate', rate: r, from: v.currentTime })
    if (!v.paused) tr.current.span = { from: v.currentTime, to: v.currentTime, rate: r, visible: document.visibilityState === 'visible' }
  }

  if (!seg.videoUrl) return <Notice tone="warn">The class video for this segment has not been added yet.</Notice>
  return (
    <div ref={box} className={fill ? `fixed z-[1000] flex flex-col bg-black ${sideways ? 'left-0 top-0' : 'inset-0'}` : fs ? 'flex h-full w-full flex-col bg-black' : ''}
      style={sideways ? { width: '100dvh', height: '100dvw', transform: 'rotate(90deg) translateY(-100%)', transformOrigin: 'top left' } : undefined}>
      <div className={`relative select-none ${full ? 'flex min-h-0 flex-1 items-center bg-black' : 'overflow-hidden rounded-lg bg-black'}`} onDragStart={(e) => e.preventDefault()}>
        {hasMark && (
          <div ref={markEl} aria-hidden="true" className="pointer-events-none absolute z-10 font-mono text-[11px] font-semibold leading-tight text-white/45 transition-all duration-1000 [text-shadow:0_0_2px_rgba(0,0,0,0.9)] sm:text-[13px]" style={{ left: `${markAt.x}%`, top: `${markAt.y}%` }}>
            {mark!.map((l) => <span key={l} className="block">{l}</span>)}
          </div>
        )}
        <video
          ref={video} src={src} playsInline preload="metadata" className={full ? 'h-full w-full object-contain' : 'aspect-video w-full'} onClick={toggle} onDoubleClick={() => void toggleFull()}
          onLoadedMetadata={(e) => {
            const last = seg.monitor.lastPositionS && seg.monitor.lastPositionS < seg.endS - 2 ? seg.monitor.lastPositionS : seg.startS
            const start = free ? last : Math.max(seg.startS, Math.min(last, capRef.current))
            e.currentTarget.currentTime = start; tr.current.lastT = start
          }}
          onTimeUpdate={onTime}
          onSeeking={(e) => {
            // Any other way of jumping ahead (keyboard, the browser's own menu, the console) is pulled back.
            const v = e.currentTarget
            if (!free && v.currentTime > capRef.current + 1.5) { v.currentTime = capRef.current; tr.current.lastT = capRef.current; setHeld(true) }
          }}
          controlsList="nodownload noplaybackrate noremoteplayback" disablePictureInPicture disableRemotePlayback draggable={false} onContextMenu={(e) => e.preventDefault()}
          onRateChange={(e) => { const v = e.currentTarget; if (v.playbackRate > 1.5) v.playbackRate = 1.5 }}
          onPlay={(e) => {
            const v = e.currentTarget
            tr.current.events.push({ type: 'play', from: v.currentTime })
            tr.current.span = { from: v.currentTime, to: v.currentTime, rate: v.playbackRate, visible: document.visibilityState === 'visible' }
            tr.current.lastT = v.currentTime; setPlaying(true)
          }}
          onPause={(e) => { closeSpan(); tr.current.events.push({ type: 'pause', from: e.currentTarget.currentTime }); setPlaying(false); void flush() }}
          onVolumeChange={(e) => setMuted(e.currentTarget.muted || e.currentTarget.volume === 0)}
          onError={(e) => {
            // A dropped connection is retried three times from where the student was, then offered as a button.
            const code = e.currentTarget.error?.code ?? 0
            closeSpan(); setPlaying(false)
            if (tries.current < 3) { tries.current += 1; window.setTimeout(() => reloadVideo(false), 1500 * tries.current) }
            else setFailed(code === 2 ? 'The connection dropped while the video was loading.' : code === 3 || code === 4 ? 'This browser could not play the video.' : 'The video could not be loaded.')
          }}
          onPlaying={() => { tries.current = 0 }}
        />
      </div>
      {failed && <div className="mt-2"><Notice tone="error">{failed} Your place is saved. <button type="button" onClick={() => reloadVideo(true)} className="ml-1 font-semibold underline">Try again · மீண்டும் முயற்சி</button></Notice></div>}
      {displaced && <div className="mt-2"><Notice tone="warn">{displaced}</Notice></div>}
      {!full && <p className="mt-2 text-[12px] text-gray-500">{free ? 'You have watched the whole class, so you can jump to any part.' : 'Skipping ahead is locked until you have watched the whole class once. Going back is always allowed.'}</p>}
      {held && !free && !full && <p className="mt-2 text-[12.5px] font-semibold text-amber-800" role="status">You can move back at any time, but forward only through what you have already watched. The whole class has to play before the questions open.</p>}
      <div className={`flex flex-wrap items-center gap-3 ${full ? 'bg-white px-3 py-2 pr-14' : 'mt-3'}`}>
        <Btn variant="secondary" onClick={toggle} className="px-4">{playing ? 'Pause' : 'Play'}</Btn>
        <input
          type="range" aria-label="Position in this segment" min={seg.startS} max={seg.endS} step={1} value={Math.round(t)}
          onChange={(e) => seek(Number(e.target.value))} className="h-11 min-w-[140px] flex-1 accent-[#F59E0B]"
        />
        <span className="font-mono text-[13px] tabular-nums text-gray-700">{fmtClock(Math.max(0, t - seg.startS))} / {fmtClock(len)}</span>
        <label className="flex items-center gap-1.5 text-[13px] text-gray-600">
          Speed
          <select value={rate} onChange={(e) => changeRate(Number(e.target.value))} className="min-h-[44px] rounded-lg border border-gray-300 bg-white px-2 text-[13px]">
            {RATES.map((r) => <option key={r} value={r}>{r}×</option>)}
          </select>
        </label>
        <Btn variant="secondary" onClick={() => { const v = video.current; if (!v) return; v.muted = !v.muted; if (!v.muted && v.volume === 0) v.volume = 1; setMuted(v.muted) }} className="px-4">{muted ? 'Unmute' : 'Mute'}</Btn>
        <Btn variant="secondary" onClick={() => void toggleFull()} className="px-4">{full ? 'Exit full screen' : 'Full screen'}</Btn>
      </div>
    </div>
  )
}

function MonitorPanel({ seg, live, minWatchPct }: { seg: SegmentView; live: Beat | null; minWatchPct: number }) {
  const m = live?.monitor ?? seg.monitor
  const pct = live?.completionPct ?? m.completionPct
  const rates = Object.entries(m.rates).filter(([, s]) => s >= 1).map(([r, s]) => `${r}× for ${fmtDuration(s)}`).join(', ')
  return (
    <Card ivory>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-bold text-gray-900">Nila Monitor — what was recorded</p>
        <p className="text-[13px] font-semibold tabular-nums text-gray-900">{pct}% verified</p>
      </div>
      <div className="mt-2"><Bar value={pct} max={100} label="Class verified" /></div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[12.5px] sm:grid-cols-4">
        {[
          ['Played on screen', fmtDuration(live?.verifiedSeconds ?? m.verifiedSeconds)],
          ['Played in background', fmtDuration(live?.backgroundSeconds ?? m.backgroundSeconds)],
          ['Paused', fmtDuration(m.pausedSeconds)],
          ['Pauses / resumes', `${m.pauseCount} / ${m.resumeCount}`],
          ['Seeks', String(m.seekCount)],
          ['Replays', String(m.replayCount)],
          ['Notes opened', `${m.notesOpenCount}× · ${fmtDuration(m.notesSeconds)}`],
          ['Revision actions', String(m.revisionCount)],
        ].map(([k, v]) => (<div key={k}><dt className="text-gray-500">{k}</dt><dd className="font-bold tabular-nums text-gray-900">{v}</dd></div>))}
      </dl>
      {m.replayed.length > 0 && <p className="mt-2 text-[12.5px] text-gray-600">Replayed: {m.replayed.map((r) => r.label).join(', ')}</p>}
      {rates && <p className="mt-1 text-[12.5px] text-gray-600">Speed: {rates}</p>}
      <p className="mt-3 text-[12px] leading-relaxed text-gray-500">
        The questions open only when the whole class ({minWatchPct}%) has played with this page on screen, at 1.5× speed at most.
        Skipped parts, background playback, a second tab and playback while a paper is open are not counted. This measures that the class played — it cannot tell whether you were paying attention. The assessment does that.
      </p>
    </Card>
  )
}

// ── Mentor ──────────────────────────────────────────────────────────────────
function FeedbackPanel({ fb, onRewatch, onNotes }: { fb: Feedback; onRewatch?: (conceptKey: string, s: number) => void; onNotes?: (conceptKey: string, sheet: string) => void }) {
  return (
    <Card>
      <Eyebrow>Nila Mentor</Eyebrow>
      <p className="mt-1 text-[16px] font-semibold text-gray-900">{fb.headline}</p>
      {fb.improvement && <p className="mt-1 text-[13.5px] text-gray-700">{fb.improvement.text}</p>}
      {fb.integrity && fb.integrity.leftPage > 0 && <p className="mt-1 text-[12.5px] font-semibold text-amber-800">You left the question screen {fb.integrity.leftPage} time{fb.integrity.leftPage > 1 ? 's' : ''} during this paper. It is on your record.</p>}

      {fb.followUp.length > 0 && (
        <div className="mt-4">
          <p className="text-[13px] font-bold text-gray-900">After my last recommendation</p>
          <ul className="mt-1.5 space-y-1.5 text-[13px] text-gray-700">
            {fb.followUp.map((f) => (
              <li key={f.conceptKey}>
                <span className="font-semibold">{f.title}:</span>{' '}
                {f.followed
                  ? `you revised it (${f.rewatchedS >= 5 ? `re-watched ${fmtDuration(f.rewatchedS)}` : 'class not re-watched'}${f.openedNotes ? ', notes opened' : ''})`
                  : `no revision recorded (re-watched ${fmtDuration(f.rewatchedS)} of the ${fmtDuration(f.neededS)} needed, notes not opened)`}
                {' — '}{f.improved ? 'and you got it right this time.' : 'and it is still wrong.'}
              </li>
            ))}
          </ul>
        </div>
      )}

      {fb.wentWell.length > 0 && (
        <div className="mt-4">
          <p className="text-[13px] font-bold text-emerald-800">What you did well</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13px] text-gray-700">{fb.wentWell.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      {fb.weak.length > 0 && (
        <div className="mt-4">
          <p className="text-[13px] font-bold text-amber-800">Concepts to fix</p>
          <ul className="mt-2 space-y-3">
            {fb.weak.map((w) => (
              <li key={w.conceptKey} className="rounded-xl border border-[#B45309]/40 bg-white p-3.5">
                <p className="text-[13.5px] font-bold text-gray-900">{w.title}{w.repeated ? ` · missed in ${w.timesWrong} attempts` : ''}</p>
                <p className="mt-1 text-[13px] leading-relaxed text-gray-700">{w.why}</p>
                <p className="mt-1.5 text-[12.5px] text-gray-600">
                  Class: {w.video.label} · Notes: “{w.notes}” · {w.moreQuestions > 0 ? `${w.moreQuestions} more verified question${w.moreQuestions > 1 ? 's' : ''} on this in the next paper` : 'no further verified questions yet'}
                </p>
                {(onRewatch || onNotes) && (
                  <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                    {onRewatch && <Btn variant="secondary" onClick={() => onRewatch(w.conceptKey, w.video.startS)}>Re-watch {w.video.label}</Btn>}
                    {onNotes && <Btn variant="secondary" onClick={() => onNotes(w.conceptKey, w.notes)}>Open these notes</Btn>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4 rounded-xl border border-gray-300 bg-gray-50 px-4 py-3 text-[13.5px] font-semibold leading-relaxed text-gray-900">{fb.nextAction}</div>
      {fb.unavailable.length > 0 && (
        <ul className="mt-3 space-y-1 text-[12.5px] text-gray-500">{fb.unavailable.map((u) => <li key={u}>{u}</li>)}</ul>
      )}
    </Card>
  )
}

function ReviewList({ rows }: { rows: ReviewRow[] }) {
  return (
    <ol className="space-y-3">
      {rows.map((r, i) => (
        <li key={r.id} className={`rounded-xl border p-3.5 ${r.isCorrect ? 'border-emerald-200 bg-emerald-50/40' : 'border-red-200 bg-red-50/40'}`}>
          <p className="text-[12px] font-bold text-gray-500">Q{i + 1} · {r.label} · {r.conceptTitle} · {secs(r.responseMs)}</p>
          <p className="mt-1 whitespace-pre-line text-[13.5px] font-semibold text-gray-900">{r.q}</p>
          <p className="mt-1.5 text-[13px] text-gray-700">
            <span className={`font-bold ${r.isCorrect ? 'text-emerald-700' : 'text-red-700'}`}>{r.isCorrect ? 'Correct' : r.chosen === null ? 'Not answered' : 'Wrong'}</span>
            {r.chosen !== null ? ` — you chose: ${r.chosen}` : ''}
          </p>
          {r.answer !== undefined
            ? <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-gray-700">{!r.isCorrect && <><span className="font-bold">Answer:</span> {r.answer}. </>}{r.explanation}</p>
            : <p className="mt-1 text-[12.5px] text-gray-500">The answer and explanation open once you master this segment.</p>}
        </li>
      ))}
    </ol>
  )
}

// ── Evaluator: the assessment ───────────────────────────────────────────────
function Assessment({ segKey, paper, onResult }: { segKey: string; paper: Paper; onResult: (r: Result) => void }) {
  const [i, setI] = useState(0)
  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [left, setLeft] = useState(paper.secondsLeft)
  const ms = useRef<Record<string, number>>({})
  const cur = useRef({ id: '', t0: 0 })
  const answersRef = useRef<Record<string, number>>({})
  const leaves = useRef(0)
  const sent = useRef(false)
  const done = useRef(onResult)
  useEffect(() => { done.current = onResult }, [onResult])
  const q = paper.questions[i]

  // Time on a question = time it is the one on screen (summed over visits).
  useEffect(() => {
    const store = ms.current, id = q.id, t0 = performance.now()
    cur.current = { id, t0 }
    return () => { store[id] = (store[id] ?? 0) + (performance.now() - t0) }
  }, [q.id])

  const answered = paper.questions.filter((x) => answers[x.id] !== undefined).length
  const submit = useCallback(async () => {
    if (sent.current) return
    sent.current = true
    setBusy(true); setError('')
    const c = cur.current
    const times = { ...ms.current, [c.id]: (ms.current[c.id] ?? 0) + (performance.now() - c.t0) }
    const r = await api<Result & { error?: string }>('/api/day0/ramya', {
      action: 'submit', segment: segKey, attemptId: paper.attemptId, answers: answersRef.current, responseMs: times, leftPage: leaves.current,
    })
    setBusy(false)
    if (r.ok && r.data.submitted) done.current(r.data)
    else { sent.current = false; setError(r.data.error ?? 'Could not submit. Please try again.') }
  }, [segKey, paper.attemptId])

  // The clock is the server's: it started when the paper was drawn. At zero the paper goes in as it stands.
  useEffect(() => {
    const end = Date.now() + paper.secondsLeft * 1000
    const timer = window.setInterval(() => {
      const s = Math.max(0, Math.round((end - Date.now()) / 1000))
      setLeft(s)
      if (s === 0) void submit()
    }, 500)
    const onVis = () => { if (document.visibilityState === 'hidden') leaves.current++ }
    document.addEventListener('visibilitychange', onVis)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVis) }
  }, [paper.attemptId, paper.secondsLeft, submit])

  return (
    <Card>
      <div className="flex items-baseline justify-between gap-3">
        <Eyebrow>Attempt {paper.attemptNo} · Question {i + 1} of {paper.questions.length}</Eyebrow>
        <span className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[14px] font-semibold tabular-nums ${left <= 30 ? 'bg-rose-600 text-white' : 'bg-gray-900 text-white'}`} role="timer" aria-label="Time left">{fmtClock(left)}</span>
      </div>
      <div className="mt-2"><Bar value={answered} max={paper.questions.length} label="Questions answered" /></div>
      <p className="mt-2 text-[12px] text-gray-500">{q.label} · The paper is handed in by itself when the clock reaches zero. Leaving this screen is recorded.</p>
      <p className="mt-4 whitespace-pre-line text-[15px] font-semibold leading-relaxed text-gray-900">{q.q}</p>
      <div className="mt-3 space-y-2" role="radiogroup" aria-label={`Question ${i + 1}`}>
        {q.options.map((o, n) => {
          const on = answers[q.id] === o.k
          return (
            <button key={o.k} type="button" role="radio" aria-checked={on} onClick={() => { answersRef.current = { ...answersRef.current, [q.id]: o.k }; setAnswers(answersRef.current) }}
              className={`flex min-h-[52px] w-full items-center gap-3 rounded-xl border px-3 py-3 text-left text-[14.5px] leading-snug ${on ? 'border-slate-900 bg-slate-900 font-semibold text-white' : 'border-gray-300 bg-white text-gray-800 hover:border-slate-500'}`}>
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[13px] font-bold ${on ? 'bg-[#f5b942] text-slate-900' : 'bg-gray-100 text-gray-600'}`}>{'ABCD'[n]}</span>
              <span>{o.text}</span>
            </button>
          )
        })}
      </div>
      {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
      <div className="mt-5 flex items-center justify-between gap-2">
        <Btn variant="secondary" disabled={i === 0} onClick={() => setI(i - 1)}>← Previous</Btn>
        {i < paper.questions.length - 1
          ? <Btn onClick={() => setI(i + 1)}>Next →</Btn>
          : <Btn onClick={() => void submit()} loading={busy} disabled={answered < paper.questions.length}>Submit {answered}/{paper.questions.length}</Btn>}
      </div>
      {i === paper.questions.length - 1 && answered < paper.questions.length && (
        <p className="mt-2 text-right text-[12.5px] text-gray-500">Answer every question to submit.</p>
      )}
    </Card>
  )
}

/** The header of one step of a segment: its number, its name and its live state. */
function Stage({ n, name, status, tone }: { n: string; name: string; status: string; tone: 'locked' | 'live' | 'done' }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="font-mono text-[11.5px] uppercase tracking-[0.14em] text-[#8B95A7]">Step {Number(n)} · <span className="font-semibold text-[#F3F5F8]">{name}</span></p>
      <p className={`flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] uppercase tracking-wider tabular-nums transition-colors duration-500 ${tone === 'locked' ? 'border-white/15 text-[#8B95A7]' : tone === 'done' ? 'border-[#10B981]/40 text-[#10B981]' : 'border-[#F59E0B]/60 text-[#F59E0B]'}`}>
        <LockIcon open={tone !== 'locked'} className="h-3.5 w-3.5" />
        {status}
      </p>
    </div>
  )
}

// ── One segment ─────────────────────────────────────────────────────────────
export function SegmentStep({ seg, minWatchPct, rewards, onBack, onChanged, onNext, isLast, mark, arena }: {
  arena?: boolean
  mark?: string[]
  seg: SegmentView; minWatchPct: number; rewards?: RewardsView; onBack: () => void; onChanged: () => Promise<void>; onNext: () => void; isLast: boolean
}) {
  const [beat, setBeat] = useState<Beat | null>(null)
  const [jump, setJump] = useState<{ s: number; n: number } | null>(null)
  const [notesOpen, setNotesOpen] = useState(false)
  const [paper, setPaper] = useState<Paper | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const notesRef = useRef<HTMLDivElement>(null)
  const notesOpenRef = useRef(false)

  const act = useCallback((kind: string, concept?: string) => api('/api/day0/ramya', { action: 'activity', segment: seg.key, kind, concept }), [seg.key])
  const setNotes = useCallback(async (open: boolean) => {
    if (notesOpenRef.current === open) return
    notesOpenRef.current = open; setNotesOpen(open)
    await act(open ? 'notes_open' : 'notes_close')
    if (open) void onChanged() // the notes points shows at once
  }, [act, onChanged])
  useEffect(() => () => { if (notesOpenRef.current) void act('notes_close') }, [act])

  // Refresh the rewards the moment the class crosses the watch threshold.
  const crossed = useRef(seg.monitor.completionPct >= minWatchPct)
  const onBeat = useCallback((b: Beat) => {
    setBeat(b)
    if (!crossed.current && b.completionPct >= minWatchPct) { crossed.current = true; void onChanged() }
  }, [minWatchPct, onChanged])
  const pct = beat?.completionPct ?? seg.monitor.completionPct
  const mastered = seg.status === 'mastered' || !!result?.mastered
  const canAssess = !mastered && pct >= minWatchPct
  const feedback = result?.feedback ?? seg.latestFeedback
  const attempts = result?.attempts ?? seg.attempts
  const mon = beat?.monitor ?? seg.monitor
  const gate = beat?.retry ?? (result ? result.retry : seg.retry) ?? null
  const retryHeld = attempts.length > 0 && !seg.openAttempt && !!gate && !gate.ready
  const lenS = Math.round(seg.endS - seg.startS)
  const remainS = Math.min(lenS, Math.max(0, Math.ceil(((100 - pct) / 100) * lenS)))
  const gateTone: 'locked' | 'live' | 'done' = mastered ? 'done' : canAssess && !retryHeld ? 'live' : 'locked'
  const rw = result?.rewards ?? rewards
  const total = rw?.segments.length ?? seg.position

  const start = async () => {
    setBusy(true); setError('')
    if (notesOpenRef.current) await setNotes(false)
    const r = await api<Paper & { error?: string }>('/api/day0/ramya', { action: 'start', segment: seg.key })
    setBusy(false)
    if (r.ok && r.data.questions) { setResult(null); setPaper(r.data); window.scrollTo({ top: 0 }) }
    else setError(r.data.error ?? 'Could not open the assessment.')
  }
  const rewatch = (conceptKey: string, s: number) => { void act('revisit_video', conceptKey); setJump((j) => ({ s, n: (j?.n ?? 0) + 1 })) }
  const openConceptNotes = async (conceptKey: string, sheet: string) => {
    await setNotes(true)
    void act('concept_notes', conceptKey)
    window.setTimeout(() => notesRef.current?.querySelector(`[data-sheet="${CSS.escape(sheet)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
  }

  if (paper) {
    return (
      <div>
        <LevelBanner arena={arena} seg={seg} rw={rw} total={total} submitted={attempts.length} mastered={false} phase={`Questions · attempt ${paper.attemptNo}`} />
        <p className="mb-4 mt-3 text-[13px] text-gray-600">Graded on the server, against the clock ({fmtDuration(paper.limitSeconds)} for this paper). {paper.attemptNo === 1 ? 'This is your first attempt — it stays on your record.' : 'A new paper; your first attempt stays on record.'}</p>
        <Assessment segKey={seg.key} paper={paper} onResult={(r) => { setPaper(null); setResult(r); setBeat((b) => (b ? { ...b, retry: undefined } : b)); void onChanged(); window.scrollTo({ top: 0 }) }} />
      </div>
    )
  }

  return (
    <div>
      <BackLink onClick={onBack} label={arena ? 'Back to the hub' : 'Back to the dashboard'} />
      <LevelBanner arena={arena} seg={seg} rw={rw} total={total} submitted={attempts.length} mastered={mastered}
        phase={mastered ? 'Cleared' : retryHeld ? 'Re-watch, then retry' : canAssess ? 'Questions open' : 'Watch the class'} />
      <p className="mt-3 rounded-lg border border-white/[0.08] bg-[#131822] px-3.5 py-3 text-[14px] leading-relaxed text-[#F3F5F8]">
        <span className="mr-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#F59E0B]">Now</span>
        {mastered ? (arena ? (isLast ? 'This class is cleared and its vault door is open. Go back to the room for the next door.' : 'This part is cleared. Go on to the next part.') : 'This segment is cleared. Go on to the next one.')
          : pct < minWatchPct ? `Watch the class to the end (${fmtClock(remainS)} left). The questions open after that.`
          : retryHeld ? 'Re-watch the parts you got wrong (listed in Step 2). Then you can try the questions again.'
          : `Class watched. Start the ${seg.paperSize} questions in Step 2. All correct clears the ${arena ? 'class' : 'segment'}.`}
      </p>

      {result && <LevelResult arena={arena} result={result} seg={seg} rw={rw} isLast={isLast} onNext={onNext} />}

      {rw && mastered && <SegmentReward arena={arena} rw={rw} segKey={seg.key} mastered isLast={isLast} />}

      <div className="mt-6">
        <Stage n="01" name="Watch the class" tone={pct >= minWatchPct ? 'done' : 'live'} status={pct >= minWatchPct ? 'Done' : 'Watching'} />
        <div className="mt-3"><Player seg={seg} jump={jump} onBeat={onBeat} cap={mon.watchedUntilS} free={pct >= minWatchPct} mark={mark} /></div>
        <div className="mt-3 h-[3px] overflow-hidden rounded-full bg-white/10" role="img" aria-label={`Class verified: ${pct}%`}>
          <div className={`h-full transition-[width] duration-500 ${pct >= minWatchPct ? 'bg-[#10B981]' : 'bg-[#F59E0B]'}`} style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1.5 flex justify-between font-mono text-[11.5px] tabular-nums text-[#8B95A7]">
          <span>WATCHED</span><span className="text-[#F3F5F8]">{fmtClock(lenS - remainS)} / {fmtClock(lenS)} · {pct}%</span>
        </p>
      </div>
      <div aria-hidden className={`ml-5 h-7 w-px transition-colors duration-500 ${gateTone === 'locked' ? 'bg-white/15' : gateTone === 'done' ? 'bg-[#10B981]' : 'bg-[#F59E0B]'}`} />
      <Card className={gateTone === 'live' ? 'd0-live' : gateTone === 'locked' ? 'd0-locked' : ''}>
        <Stage n="02" name="Answer the questions" tone={gateTone}
          status={mastered ? 'Cleared' : gateTone === 'live' ? 'Unlocked' : 'Locked'} />
        <div className="mt-4 flex items-center gap-4">
          <Ring pct={mastered ? 100 : pct} size={64} stroke={3} color={gateTone === 'done' ? '#10B981' : '#F59E0B'}>
            <LockIcon open={gateTone !== 'locked'} className={`h-6 w-6 transition-colors duration-500 ${gateTone === 'done' ? 'text-[#10B981]' : gateTone === 'live' ? 'text-[#F59E0B]' : 'text-[#8B95A7]'}`} />
          </Ring>
          <dl className="grid flex-1 grid-cols-3 gap-px overflow-hidden rounded-lg bg-white/10 font-mono tabular-nums">
            {([['Questions', String(seg.paperSize)], ['Clock', fmtClock(seg.paperSeconds)], ['To clear', '100%']] as [string, string][]).map(([k, v]) => (
              <div key={k} className="bg-[#131822] px-2.5 py-2">
                <dt className="text-[10px] uppercase tracking-wider text-[#8B95A7]">{k}</dt>
                <dd className="mt-0.5 text-[15px] text-[#F3F5F8]">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        {attempts.length > 0 && (
          <ul className="mt-2 space-y-1 text-[13px] text-gray-700">
            {attempts.map((a) => (
              <li key={a.no} className="tabular-nums">
                Attempt {a.no}{a.no === 1 ? ' (first)' : ''}: {a.correct}/{a.total} · {a.accuracyPct}% · {secs(a.avgResponseMs)} per question
              </li>
            ))}
          </ul>
        )}
        {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
        <div className="mt-3">
          {mastered
            ? <Notice tone="ok">{arena ? (isLast ? 'Class cleared. Its vault door is open.' : 'Part cleared. The next part is unlocked.') : `Segment cleared. ${isLast ? 'Your report card is ready.' : 'The next segment is unlocked.'}`} <button type="button" className="font-bold underline" onClick={onNext}>{arena ? (isLast ? 'Back to the room' : 'Start the next part') : isLast ? 'Open the report card' : 'Start the next segment'}</button></Notice>
            : canAssess && retryHeld && gate
              ? (
                <div className="rounded-xl border border-[#B45309]/40 bg-white p-4">
                  <p className="text-[14px] font-bold text-amber-950">You got questions wrong from {gate.needs.length === 1 ? 'this part' : `these ${gate.needs.length} parts`} of the class. Watch {gate.needs.length === 1 ? 'it' : 'them'} again, then the retry opens.</p>
                  <ul className="mt-3 space-y-3">
                    {gate.needs.map((n) => (
                      <li key={n.conceptKey}>
                        <div className="flex items-baseline justify-between gap-3 text-[13px]">
                          <span className="font-semibold text-gray-900">{n.title} · {n.label}</span>
                          <span className="shrink-0 font-bold tabular-nums text-gray-700">{n.done ? '✓ Re-watched' : `${Math.max(1, n.neededS - Math.min(n.coveredS, n.neededS))} s left to watch`}</span>
                        </div>
                        <div className="mt-1"><Bar value={Math.min(n.coveredS, n.neededS)} max={n.neededS} label={`Re-watched: ${n.title}`} /></div>
                        {!n.done && <button type="button" onClick={() => rewatch(n.conceptKey, n.startS)} className="mt-2 inline-flex min-h-[40px] items-center rounded-lg border border-[#F59E0B]/60 px-3 text-[13px] font-semibold text-[#F59E0B]">▶ Watch this part now</button>}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-[12px] text-amber-950">Keep this page open while it plays. Replaying the same few seconds does not count twice.</p>
                </div>
              )
            : canAssess
              ? <Btn onClick={() => void start()} loading={busy}>{seg.openAttempt ? 'Continue the questions →' : attempts.length > 0 ? `Try again (${seg.paperSize} questions) →` : `Start the ${seg.paperSize} questions →`}</Btn>
              : (
                <div>
                  <p className="text-[15px] font-semibold leading-snug text-[#F3F5F8]">
                    The questions open only after you watch 100% of this class. You are at {pct}%.
                  </p>
                  <p className="mt-1.5 text-[13px] text-gray-600">{fmtClock(remainS)} of the class left. Skipped parts do not count.</p>
                  {mon.missing.length > 0 && mon.firstPlayAt && <p className="mt-1 font-mono text-[12px] text-gray-600">Not yet verified: {mon.missing.slice(0, 4).map((r) => r.label).join(', ')}{mon.missing.length > 4 ? ' …' : ''}</p>}
                </div>
              )}
        </div>
      </Card>
      {feedback && !paper && (
        <div className="mt-4"><FeedbackPanel fb={feedback} onRewatch={mastered ? undefined : rewatch} onNotes={mastered ? undefined : (k, s) => void openConceptNotes(k, s)} /></div>
      )}
      {result && <div className="mt-4"><ReviewList rows={result.review} /></div>}

      <details className="mt-4 rounded-xl border border-white/[0.08] bg-[#131822] px-4 pb-1">
        <summary className="min-h-[48px] cursor-pointer py-3.5 text-[14px] font-semibold text-[#F3F5F8]">Details: what was recorded and how points are scored</summary>
        <div className="pb-3"><MonitorPanel seg={seg} live={beat} minWatchPct={minWatchPct} /></div>
        {rw && !mastered && <div className="pb-3"><SegmentReward arena={arena} rw={rw} segKey={seg.key} mastered={false} isLast={isLast} /></div>}
      </details>

      <Card className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[14px] font-bold text-gray-900">Study resources</p>
            <p className="text-[12.5px] text-gray-600">{seg.notes.map((n) => n.name).join(' · ')}{seg.pdfUrl ? '' : arena ? ' · No PDF for this class yet' : ' · No PDF for this segment yet'}</p>
          </div>
          <div className="flex gap-2">
            {seg.pdfUrl && <a href={seg.pdfUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center rounded-xl px-4 text-[14px] font-bold text-gray-900 ring-1 ring-inset ring-gray-300">PDF</a>}
            <Btn variant="secondary" onClick={() => void setNotes(!notesOpen)}>{notesOpen ? 'Close notes' : 'Open notes'}</Btn>
          </div>
        </div>
        {notesOpen && (
          <div ref={notesRef} className="mt-4 space-y-5">
            <NotesStyle />
            {seg.notes.map((n) => (
              <div key={n.name} data-sheet={n.name} className="scroll-mt-4">
                <p className="text-[14px] font-semibold text-gray-900">{n.name}</p>
                <div className="d0-notes mt-2" dangerouslySetInnerHTML={{ __html: n.html }} />
              </div>
            ))}
          </div>
        )}
      </Card>

    </div>
  )
}

// ── The Day 0 report ────────────────────────────────────────────────────────
export function RamyaReportStep({ onBack, onInvite }: { onBack: () => void; onInvite: () => void }) {
  const [rep, setRep] = useState<(RamyaReport & { student: string; rewards?: RewardsView }) | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(async () => {
      const r = await api<RamyaReport & { student: string; rewards?: RewardsView }>('/api/day0/ramya?report=1')
      if (r.ok && typeof r.data.ready === 'boolean') setRep(r.data); else setError(true)
    }, 0)
    return () => window.clearTimeout(id)
  }, [])

  if (error) return <><BackLink onClick={onBack} /><Notice tone="error">Could not load your report. Please try again.</Notice></>
  if (!rep) return <div className="flex h-64 items-center justify-center text-[14px] text-gray-500">Building your report…</div>
  if (!rep.ready) return <><BackLink onClick={onBack} /><Notice>Your report opens after your first submitted assessment.</Notice></>
  const t = rep.totals
  const tiles: [string, string, string][] = [
    ['First-attempt accuracy', t.firstAttemptAccuracyPct === null ? '—' : `${t.firstAttemptAccuracyPct}%`, `${t.firstAttemptCorrect} of ${t.firstAttemptTotal} on first attempts`],
    ['Segments cleared', `${t.mastered} / ${t.segments}`, `${t.attempts} attempts, ${t.retries} of them retries`],
    ['Class verified', fmtDuration(t.verifiedWatchSeconds), `of ${fmtDuration(t.segmentSeconds)} · ${fmtDuration(t.backgroundSeconds)} in background`],
    ['Average time per question', t.avgResponseMs === null ? '—' : secs(t.avgResponseMs), `${t.questionsAnswered} questions answered`],
  ]
  return (
    <div>
      <div className="print:hidden"><BackLink onClick={onBack} label="Back to the map" /></div>
      <Eyebrow>Day 0 report card</Eyebrow>
      <H2>{rep.student}</H2>
      <p className="mt-1 text-[13.5px] text-gray-600">{rep.topic.subject} · {rep.topic.topic}{rep.complete ? ' · All segments cleared' : ' · In progress'}</p>

      {rep.rewards && (() => {
        const g = rep.rewards, starSum = Object.values(g.stars).reduce((a, b) => a + b, 0)
        const cells: [string, string][] = [
          [`${g.xp} / ${g.maxXp}`, 'points'], [`#${fmtN(g.climb.rank)}`, 'Climb rank'],
          [`▲ ${fmtN(g.climb.passed)}`, 'Places climbed'], [`${g.badges.filter((b) => b.earned).length} / ${g.badges.length}`, 'Badges'],
        ]
        return (
          <div className="mt-5 overflow-hidden rounded-xl bg-gradient-to-br from-[#131822] via-[#131822] to-[#131822] p-5 text-white shadow-[0_20px_50px_-22px_rgba(30,27,75,0.8)] sm:p-7 print:bg-none print:text-gray-900 print:shadow-none print:ring-1 print:ring-gray-300">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[#F59E0B] print:text-gray-600">{rep.complete ? 'Day 0 complete' : `${t.mastered} of ${t.segments} segments cleared`}</p>
                <p className="mt-1 text-[15px] font-bold tabular-nums text-slate-400 print:text-gray-700">{starSum} of {t.segments * 3} stars</p>
              </div>
              <TierPill n={Math.round(starSum / Math.max(1, t.segments))} />
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {cells.map(([v, k]) => (
                <div key={k} className="rounded-lg bg-white/10 px-3 py-3 text-center ring-1 ring-inset ring-white/15 print:ring-gray-300">
                  <dd className="text-[19px] font-semibold tabular-nums leading-none">{v}</dd>
                  <dt className="mt-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 print:text-gray-600">{k}</dt>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[12px] leading-relaxed text-slate-400 print:text-gray-600">
              The Climb is CentuMania’s accountability score for the work recorded below — a game rank, not a count of real candidates passed and not a prediction of an exam result.
            </p>
          </div>
        )
      })()}

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map(([k, v, sub]) => (
          <Card key={k} ivory><p className="text-[12px] font-bold uppercase tracking-wider text-gray-500">{k}</p>
            <p className="mt-1 text-[24px] font-semibold tabular-nums text-gray-900">{v}</p><p className="text-[12.5px] text-gray-600">{sub}</p></Card>
        ))}
      </div>

      {rep.rewards && <RewardsCard rw={rep.rewards} />}
      {rep.rewards && <div className="print:hidden"><XpBoard board={rep.rewards.board} /></div>}

      <Card className="mt-4">
        <p className="text-[14px] font-bold text-gray-900">Did revising help?</p>
        <p className="mt-1 text-[13.5px] leading-relaxed text-gray-700">
          {t.recommendations === 0
            ? 'Nila made no revision recommendations that were followed by a retry — nothing to measure here.'
            : `Nila recommended revision on ${t.recommendations} concept${t.recommendations > 1 ? 's' : ''} before a retry. You acted on ${t.recommendationsFollowed}, and got ${t.improvedAfterFollowing} of those right on the next attempt.`}
          {' '}Notes opened {t.notesOpens} time{t.notesOpens === 1 ? '' : 's'} for {fmtDuration(t.notesSeconds)}; {t.revisions} revision action{t.revisions === 1 ? '' : 's'} recorded.
        </p>
      </Card>

      {rep.segments.map((s) => (
        <Card key={s.key} className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[15px] font-semibold text-gray-900">Segment {s.position} — {s.title}</p>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${s.mastered ? 'bg-emerald-50 text-emerald-800' : 'bg-white text-amber-800'}`}>
              {s.mastered ? `Cleared on attempt ${s.attemptsToMastery}` : 'Not cleared yet'}
            </span>
          </div>
          <p className="mt-2 text-[13px] text-gray-700">
            Class: {s.monitor.completionPct}% verified · {fmtDuration(s.monitor.verifiedSeconds)} on screen · {fmtDuration(s.monitor.backgroundSeconds)} in background ·
            {' '}pauses {s.monitor.pauseCount} · seeks {s.monitor.seekCount} · replays {s.monitor.replayCount}
            {s.monitor.replayed.length > 0 ? ` (${s.monitor.replayed.map((r) => r.label).join(', ')})` : ''}
          </p>
          <p className="mt-1 text-[13px] text-gray-700">Notes: opened {s.monitor.notesOpenCount}× for {fmtDuration(s.monitor.notesSeconds)} · revision actions: {s.monitor.revisionCount}</p>

          {s.attempts.length === 0 ? <p className="mt-3 text-[13px] text-gray-500">No assessment submitted yet.</p> : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[420px] border-collapse text-left text-[13px]">
                <thead><tr className="text-gray-500">{['Attempt', 'Score', 'Accuracy', 'Time / question', 'Concepts missed'].map((h) => <th key={h} className="border-b border-gray-200 py-2 pr-3 font-semibold">{h}</th>)}</tr></thead>
                <tbody>
                  {s.attempts.map((a) => (
                    <tr key={a.no} className="align-top tabular-nums text-gray-800">
                      <td className="border-b border-gray-100 py-2 pr-3 font-semibold">{a.no}{a.no === 1 ? ' (first)' : ''}</td>
                      <td className="border-b border-gray-100 py-2 pr-3">{a.correct}/{a.total}</td>
                      <td className="border-b border-gray-100 py-2 pr-3">{a.accuracyPct}%</td>
                      <td className="border-b border-gray-100 py-2 pr-3">{secs(a.avgResponseMs)}</td>
                      <td className="border-b border-gray-100 py-2">{a.wrongConceptTitles.length ? a.wrongConceptTitles.join('; ') : 'None'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {s.improvementPts !== null && <p className="mt-2 text-[13px] text-gray-700">First attempt to latest: {s.improvementPts >= 0 ? '+' : ''}{s.improvementPts} points.</p>}
          {s.repeatedlyMissed.length > 0 && (
            <p className="mt-1 text-[13px] text-amber-800">Missed more than once: {s.repeatedlyMissed.map((r) => `${r.title} (${r.times} attempts)`).join('; ')}</p>
          )}
          {s.attempts.length > 0 && (
            <details className="mt-3">
              <summary className="min-h-[44px] cursor-pointer py-3 text-[13px] font-bold text-gray-900">Question-by-question (first attempt)</summary>
              <ReviewList rows={s.attempts[0].review} />
            </details>
          )}
        </Card>
      ))}

      <Card className="mt-4">
        <p className="text-[14px] font-bold text-gray-900">About the Centum Index</p>
        <p className="mt-1 text-[13.5px] leading-relaxed text-gray-700">
          In the cohort, Nila combines accuracy (40%), completion (25%), consistency (20%) and improvement (15%) into one Centum Index.
          Consistency and improvement need several days of records, so no Centum Index is calculated from a single Day 0 — the figures above are your real ones.
        </p>
      </Card>

      <Card ivory className="mt-4 print:hidden">
        <p className="text-[16px] font-semibold text-gray-900">You experienced one day of CentuMania.</p>
        <p className="mt-1 text-[13.5px] text-gray-700">The cohort runs this same system across the whole syllabus, every day.</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Btn onClick={onInvite}>JOIN THE UPCOMING CENTUMANIA COHORT</Btn>
          <Btn variant="secondary" onClick={() => window.print()}>Print or save as PDF</Btn>
        </div>
      </Card>
    </div>
  )
}
