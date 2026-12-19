/**
 * Day 0 — XP, badges, streak and leaderboard rules. Pure functions only.
 *
 * Nothing here is awarded for a click. Every point and badge is derived from
 * what Nila already stores: verified playback, submitted attempts (the first
 * attempt above all), mastery, and whether a recommendation was followed and
 * then got right. Recomputing from the same rows always gives the same result.
 */
import { completionPct, type ProgressRow, type SegAttemptRow, type SegmentRow } from './ramya'
import { maskName } from './logic'

export const XP = {
  classVerified: 20,       // the segment's class reached the watch threshold
  notesOpened: 5,          // the segment's notes were kept open for at least NOTES_MIN_S
  firstAttemptCorrect: 5,  // per correct answer on the first attempt
  mastered: 30,            // the segment was mastered (100%)
  firstAttemptMastery: 20, // …and it was mastered on the first attempt
  comeback: 10,            // per concept revised as Nila advised and then got right
} as const

/** Opening the notes and closing them at once earns nothing. */
export const NOTES_MIN_S = 60

/** The most XP one segment can pay, for a paper of the given size. */
export const maxSegmentXp = (paperSize: number) =>
  XP.classVerified + XP.notesOpened + XP.firstAttemptCorrect * paperSize + XP.mastered + XP.firstAttemptMastery

/** The badges a student can earn on Day 0 (shown on the landing page before anyone has earned one). */
export const BADGE_DEFS = [
  { key: 'first_try', name: 'First-attempt master', how: 'Master any segment on your first attempt.' },
  { key: 'comeback', name: 'Came back stronger', how: 'Miss a concept, revise it the way Nila advises, then master the segment.' },
  { key: 'full_class', name: 'Full class', how: 'Have every segment’s class verified in full.' },
  { key: 'sharp', name: 'Sharp start', how: 'Score 80% or more across all your first attempts.' },
  { key: 'day0', name: 'Day 0 complete', how: 'Master all the segments.' },
] as const

export interface SegmentXp {
  key: string; position: number; title: string
  earned: number; max: number
  lines: { label: string; xp: number; earned: boolean }[]
}
export interface Badge { key: string; name: string; how: string; earned: boolean }
export interface Rewards {
  xp: number; maxXp: number
  segments: SegmentXp[]
  badges: Badge[]
  /** 1 once the student has real Day 0 work on record, else 0. A single day can never be more than 1. */
  streakDays: 0 | 1
  /** tie-breakers for the leaderboard */
  firstAttemptCorrect: number; firstAttemptTotal: number; mastered: number; lastActivityAt: string | null
}

export interface RewardSegment { seg: Pick<SegmentRow, 'key' | 'position' | 'title' | 'video_start_s' | 'video_end_s'>; paperSize: number }

/** XP, badges and streak for one student, from that student's stored rows. */
export function scoreStudent(
  segments: RewardSegment[],
  progress: Map<string, ProgressRow>,
  attempts: SegAttemptRow[],
  minWatchPct: number,
): Rewards {
  let fc = 0, ft = 0, mastered = 0, firstTry = 0, comebackSegs = 0, fullClass = 0, started = false
  let last: string | null = null
  const out: SegmentXp[] = segments.map(({ seg, paperSize }) => {
    const p = progress.get(seg.key)
    const mine = attempts.filter((a) => a.segment_key === seg.key && a.submitted_at).sort((a, b) => a.attempt_no - b.attempt_no)
    const first = mine[0]
    const pct = p ? completionPct(p.buckets, seg.video_start_s, seg.video_end_s) : 0
    const watched = pct >= minWatchPct
    const isMastered = !!p?.mastered_at
    const masteredNo = isMastered ? mine.find((a) => a.correct === a.total)?.attempt_no ?? null : null
    const follow = mine.flatMap((a) => a.feedback?.followUp ?? [])
    const comebacks = new Set(follow.filter((f) => f.followed && f.improved).map((f) => f.conceptKey)).size
    const firstCorrect = first?.correct ?? 0
    const max = maxSegmentXp(paperSize)

    const lines: SegmentXp['lines'] = [
      { label: `Class verified to ${minWatchPct}%`, xp: XP.classVerified, earned: watched },
      { label: 'Notes read for at least a minute', xp: XP.notesOpened, earned: (p?.notes_seconds ?? 0) >= NOTES_MIN_S },
      { label: first ? `First attempt: ${firstCorrect} of ${first.total ?? paperSize} correct` : 'First attempt: correct answers', xp: first ? XP.firstAttemptCorrect * firstCorrect : XP.firstAttemptCorrect * paperSize, earned: !!first && firstCorrect > 0 },
      { label: 'Segment mastered', xp: XP.mastered, earned: isMastered },
      { label: first && first.correct !== first.total ? 'Mastered on the first attempt (no longer available)' : 'Mastered on the first attempt', xp: XP.firstAttemptMastery, earned: masteredNo === 1 },
    ]
    if (comebacks > 0) lines.push({ label: `Revised as Nila advised, then got it right (${comebacks} concept${comebacks > 1 ? 's' : ''})`, xp: XP.comeback * comebacks, earned: true })
    const earned = Math.min(max, lines.reduce((n, l) => n + (l.earned ? l.xp : 0), 0))

    if (first) { fc += firstCorrect; ft += first.total ?? 0 }
    if (isMastered) mastered++
    if (masteredNo === 1) firstTry++
    if (isMastered && (masteredNo ?? 0) > 1 && comebacks > 0) comebackSegs++
    if (pct >= 100) fullClass++
    if (watched || mine.length > 0) started = true
    for (const t of [p?.mastered_at, p?.video_completed_at, mine[mine.length - 1]?.submitted_at]) if (t && (!last || t > last)) last = t
    return { key: seg.key, position: seg.position, title: seg.title, earned, max, lines }
  })

  const n = segments.length
  const earnedBy: Record<(typeof BADGE_DEFS)[number]['key'], boolean> = {
    first_try: firstTry > 0,
    comeback: comebackSegs > 0,
    full_class: n > 0 && fullClass === n,
    sharp: n > 0 && attempts.length > 0 && segments.every(({ seg }) => attempts.some((a) => a.segment_key === seg.key && a.submitted_at)) && ft > 0 && fc / ft >= 0.8,
    day0: n > 0 && mastered === n,
  }
  const badges: Badge[] = BADGE_DEFS.map((b) => ({ ...b, earned: earnedBy[b.key] }))
  return {
    xp: out.reduce((s, x) => s + x.earned, 0), maxXp: out.reduce((s, x) => s + x.max, 0),
    segments: out, badges, streakDays: started ? 1 : 0,
    firstAttemptCorrect: fc, firstAttemptTotal: ft, mastered, lastActivityAt: last,
  }
}

export interface XpBoardEntry { rank: number; name: string; xp: number; mastered: number; firstAttemptPct: number | null; isMe: boolean }

/** Rank real participants by XP, then first-attempt accuracy, then who got there earlier. */
export function rankXpBoard(rows: { userId: string; name: string | undefined; r: Rewards }[], me: string | null): XpBoardEntry[] {
  const acc = (r: Rewards) => (r.firstAttemptTotal > 0 ? r.firstAttemptCorrect / r.firstAttemptTotal : -1)
  return rows
    .filter((x) => x.r.firstAttemptTotal > 0) // only students who have submitted an assessment
    .sort((a, b) => b.r.xp - a.r.xp || acc(b.r) - acc(a.r) || (a.r.lastActivityAt ?? '').localeCompare(b.r.lastActivityAt ?? ''))
    .map((x, i) => ({
      rank: i + 1, name: maskName(x.name), xp: x.r.xp, mastered: x.r.mastered,
      firstAttemptPct: x.r.firstAttemptTotal > 0 ? Math.round((x.r.firstAttemptCorrect / x.r.firstAttemptTotal) * 100) : null,
      isMe: x.userId === me,
    }))
}

// ── The Climb ───────────────────────────────────────────────────────────────
/**
 * The Climb is CentuMania's accountability ladder. Everyone starts on the
 * start line (#applicants). Each study day is worth an equal share of the
 * ladder, split evenly across that day's levels. A level pays its full share
 * only when it is cleared on the first attempt (3 stars); 2 stars pay 75% and
 * 1 star 50% — so the climb reflects how well the work was done, not just
 * that it was done, and only a student who clears every level first time on
 * every day reaches #1. It is a game rank: not a count of real people
 * overtaken and not a prediction of an exam result. The leaderboard of real
 * students is separate.
 */
export interface Climb {
  applicants: number; days: number
  perDay: number                 // places one full day is worth
  day: number                    // the day being played (Day 0 plays as day 1 of the ladder)
  levels: number; cleared: number
  passed: number                 // places climbed so far
  missed: number                 // places lost on cleared levels by needing retries
  rank: number                   // current game rank
  rankAfterDay: number           // rank once today's levels are all cleared
  perLevel: number[]             // places each of today's levels is worth at 3 stars
  gained: number[]               // places each level actually paid (0 until cleared)
}

/** Rank once `daysDone` full days are cleared (the last day always lands on #1). */
export function rankAfterDays(applicants: number, days: number, daysDone: number): number {
  if (daysDone >= days) return 1
  return Math.max(1, applicants - Math.round((applicants / days) * Math.max(0, daysDone)))
}

export const STAR_SHARE: Record<number, number> = { 0: 0, 1: 0.5, 2: 0.75, 3: 1 }

/** `stars` holds one entry per level of the day, in order: 0 = not cleared yet, 1–3 = cleared. */
export function climbState(applicants: number, days: number, stars: number[], day = 1): Climb {
  const levels = stars.length, cleared = stars.filter((s) => s > 0).length
  const startRank = rankAfterDays(applicants, days, day - 1), endRank = rankAfterDays(applicants, days, day)
  const perDay = startRank - endRank
  const n = Math.max(0, levels), done = Math.min(n, Math.max(0, cleared))
  // spread the day's places across its levels; the last level takes the remainder
  const perLevel = Array.from({ length: n }, (_, i) => (i === n - 1 ? perDay - Math.floor(perDay / n) * (n - 1) : Math.floor(perDay / n)))
  const gained = perLevel.map((p, i) => Math.round(p * (STAR_SHARE[stars[i]] ?? 0)))
  const passed = gained.reduce((a, b) => a + b, 0)
  const missed = perLevel.reduce((a, p, i) => a + (stars[i] > 0 ? p - gained[i] : 0), 0)
  return { applicants, days, perDay, day, levels: n, cleared: done, passed, missed, rank: startRank - passed, rankAfterDay: endRank, perLevel, gained }
}

/** Stars for a cleared level: 3 on the first attempt, 2 on the second, 1 after that. */
export const starsFor = (attemptsToMastery: number | null) => (attemptsToMastery === null ? 0 : attemptsToMastery <= 1 ? 3 : attemptsToMastery === 2 ? 2 : 1)
