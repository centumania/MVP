'use client'

/**
 * Day 0 — what a new visitor sees: the dashboard itself, at the start line.
 * Every number comes from the configured segments and the reward rules;
 * nothing here is a count of students or a promise of a result.
 */
import { useCallback, useState, type ReactNode } from 'react'
import type { Day0Config } from '@/src/lib/day0/config'
import { climbState, NOTES_MIN_S, STAR_SHARE, XP } from '@/src/lib/day0/rewards'
import { MAX_RATE, RETRY_REWATCH_FRACTION, SECONDS_PER_QUESTION } from '@/src/lib/day0/ramya'
import type { Day0State } from './shared'
import { RankBoard, type BoardLevel } from './RankBoard'
import { fmtN, PlayButton, Sheet } from './game'

type Outline = NonNullable<Day0State['outline']>

export function GameLanding({ config, outline, minutes, form }: { config: Day0Config; outline: Outline; minutes: number; form: ReactNode }) {
  const [sheet, setSheet] = useState<'join' | 'how' | null>(null)
  const close = useCallback(() => setSheet(null), [])
  const climb = climbState(config.climbApplicants, config.climbDays, outline.map(() => 0))
  const levels: BoardLevel[] = outline.map((s, i) => ({
    key: String(s.position), position: s.position, title: s.title, state: i === 0 ? 'current' : 'locked',
    stars: 0, places: climb.perLevel[i] ?? 0, gained: 0, seconds: s.seconds,
  }))
  const rules: [string, string][] = [
    ['01 · Briefing', `Watch the whole class. Skipped parts, background playback and speeds above ${MAX_RATE}× are not counted.`],
    ['02 · Verification', `Answer the questions against the clock, ${SECONDS_PER_QUESTION} seconds each. Only 100% clears the segment.`],
    ['03 · Rank', `A first-attempt clear pays the full rank value. The second attempt pays ${Math.round(STAR_SHARE[2] * 100)}%, later attempts ${Math.round(STAR_SHARE[1] * 100)}%.`],
    ['04 · Retry', `A retry opens only after you re-watch ${Math.round(RETRY_REWATCH_FRACTION * 100)}% of each part you got wrong. Your first attempt stays on record.`],
  ]
  const points: [string, number][] = [
    ['Class verified in full', XP.classVerified], [`Notes read for ${NOTES_MIN_S} seconds`, XP.notesOpened], ['Each correct answer, first attempt', XP.firstAttemptCorrect],
    ['Segment cleared', XP.mastered], ['Cleared on the first attempt', XP.firstAttemptMastery], ['Revised as advised, then correct', XP.comeback],
  ]

  return (
    <div className="pb-28">
      <header className="mb-5 text-white">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#F59E0B]">Day 0 · free · {config.subject}</p>
        <h1 className="mt-2 text-[30px] font-semibold leading-[1.1] tracking-tight sm:text-[42px]">Start at #{fmtN(climb.applicants)}. Study your way up.</h1>
        <p className="mt-3 max-w-xl text-[14.5px] leading-relaxed text-slate-400">
          {config.topic}. {outline.length} short segments, about {minutes} minutes in all. Each one is a class you watch in full, then a timed set of questions.
          Clear it and your Climb rank moves. Miss it and the record shows that too.
        </p>
      </header>

      <RankBoard levels={levels} applicants={climb.applicants} days={climb.days} rank={climb.applicants} trialDays={config.trialDays} closesAt={config.cohortClosesAt} dayLabel="Day 0" onOpen={() => setSheet('join')} />

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.08] bg-[#0B0E14]/95 px-4 py-3 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-lg items-center gap-2.5">
          <PlayButton className="flex-1" onClick={() => setSheet('join')}>Start Day 0 — free</PlayButton>
          <button type="button" onClick={() => setSheet('how')}
            className="min-h-[52px] rounded-lg border border-white/15 px-4 text-[14px] font-medium text-white hover:bg-white/5">The rules</button>
        </div>
      </div>

      <Sheet open={sheet === 'join'} onClose={close} title="Create your account">{form}</Sheet>

      <Sheet open={sheet === 'how'} onClose={close} title="The rules" tone="dark">
        <ol className="divide-y divide-white/[0.08]">
          {rules.map(([k, v]) => (
            <li key={k} className="py-3">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#F59E0B]">{k}</p>
              <p className="mt-1 text-[14px] leading-relaxed text-slate-300">{v}</p>
            </li>
          ))}
        </ol>
        <p className="mt-5 font-mono text-[11px] uppercase tracking-[0.14em] text-slate-500">Points in every segment</p>
        <ul className="mt-2 divide-y divide-white/[0.08] rounded-lg border border-white/[0.08]">
          {points.map(([label, xp]) => (
            <li key={label} className="flex items-center justify-between gap-3 px-3 py-2.5 text-[13.5px] text-slate-200">
              <span>{label}</span><span className="shrink-0 font-mono tabular-nums text-white">+{xp}</span>
            </li>
          ))}
        </ul>
        <PlayButton className="mt-6 w-full" onClick={() => setSheet('join')}>Start Day 0 — free</PlayButton>
      </Sheet>
    </div>
  )
}
