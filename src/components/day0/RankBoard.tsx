'use client'

/**
 * The Climb as a training tracker: a rank telemetry bar, the day's milestone,
 * the day's segments as nodes on a spine, and the study days as a consistency
 * grid. Every figure comes from the configured segments, the reward rules and
 * the student's own records. The Climb is CentuMania's accountability score —
 * not a count of real candidates and not a prediction of a result.
 */
import { rankAfterDays } from '@/src/lib/day0/rewards'
import { Arena } from './Arena'

export interface BoardLevel {
  key: string; position: number; title: string
  state: 'cleared' | 'current' | 'locked'
  stars: number          // 3 = cleared on the first attempt, 2 = second, 1 = later, 0 = not cleared
  places: number         // Climb places this segment is worth on a first-attempt clear
  gained: number         // places it actually paid
  seconds?: number       // length of the class
  questions?: number     // questions in its paper
  started?: boolean
  watchPct?: number      // how much of the class is verified
}

export const pad2 = (n: number) => String(n).padStart(2, '0')
/** How a segment was cleared, in words. */
export const tierOf = (stars: number) => (stars >= 3 ? 'Distinction · 1st attempt' : stars === 2 ? 'Cleared · 2nd attempt' : stars === 1 ? 'Cleared' : 'Not cleared')
const fmt = (n: number) => n.toLocaleString('en-IN')

const CARD = 'rounded-xl border border-white/[0.08] bg-[#131822]'
const LABEL = 'font-mono text-[11px] uppercase tracking-[0.14em] text-[#8B95A7]'
const MONO = 'font-mono tabular-nums'

export function RankBoard({ levels, applicants, days, rank, trialDays, closesAt, dayLabel = 'Day 1', onOpen }: {
  levels: BoardLevel[]; applicants: number; days: number; rank: number; dayLabel?: string
  trialDays: number; closesAt: string | null
  onOpen?: (key: string) => void     // open a segment's detail
}) {
  const climbed = applicants - rank
  const cleared = levels.filter((l) => l.state === 'cleared').length
  const dayDone = levels.length > 0 && cleared === levels.length
  const perDay = applicants - rankAfterDays(applicants, days, 1)

  return (
    <section className="text-[#F3F5F8]" aria-label="The Climb">
      {/* ── Rank telemetry ───────────────────────────────────────────────── */}
      <div className={`${CARD} p-4 sm:p-5`}>
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className={LABEL}>Climb rank</p>
            <p className={`mt-1.5 text-[40px] font-semibold leading-none tracking-tight sm:text-[52px] ${MONO}`}>#{fmt(rank)}</p>
          </div>
          <div className="text-right">
            <p className={LABEL}>Today</p>
            <p className={`mt-1.5 text-[18px] leading-none ${MONO} ${climbed > 0 ? 'text-[#10B981]' : 'text-[#525C70]'}`}>▲ +{fmt(climbed)}</p>
          </div>
        </div>
      </div>

      <div className="mt-3"><Arena levels={levels} applicants={applicants} days={days} rank={rank} trialDays={trialDays} closesAt={closesAt} dayLabel={dayLabel} onOpen={onOpen} /></div>

      <p className="mt-2 px-1 text-[12px] leading-relaxed text-[#8B95A7]">
        Clear every task in a room and the next gate opens. A full day is worth {fmt(perDay)} places{dayDone ? ' — day complete' : ''}.
        Your rank is CentuMania’s accountability score for the work you actually did. The figures in the hall stand for places on that score, not real candidates, and it is not a prediction of your result.
      </p>
    </section>
  )
}
