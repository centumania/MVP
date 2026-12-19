/**
 * Day 0 — pure logic (no I/O). Used by the API routes and unit-tested in
 * tests/unit/day0-logic.test.ts. Everything that decides a score, a mission
 * status or a rank lives here so it can be tested without a database.
 */
import type { AttemptKind, Day0Config, MissionKey, MissionStatus } from './config'

// ── Row shapes (subset of the DB columns the logic needs) ───────────────────
export interface ParticipantRow {
  user_id: string
  name: string
  class_started_at: string | null
  class_seconds: number
  class_completed_at: string | null
  reading_started_at: string | null
  reading_completed_at: string | null
  revision_started_at: string | null
  revision_completed_at: string | null
}

export interface AttemptRow {
  id: string
  user_id: string
  kind: AttemptKind
  question_ids: string[]
  started_at: string
  deadline_at: string | null
  submitted_at: string | null
  answers: Record<string, number | null> | null
  correct: number | null
  wrong: number | null
  skipped: number | null
  score: number | null
  accuracy_pct: number | null
  time_taken_s: number | null
}

export interface QuestionRow {
  id: string
  qtype: string
  subtopic: string
  question_text: string
  option_a: string
  option_b: string
  option_c: string
  option_d: string
  correct_option: number
  explanation: string
}

// ── Missions ────────────────────────────────────────────────────────────────
export interface MissionState {
  key: MissionKey
  title: string
  description: string
  condition: string
  minutes: number
  xp: number
  status: MissionStatus
  earnedXp: number
  progress?: { done: number; needed: number } // seconds, for time-based missions
}

export const MISSION_ORDER: MissionKey[] = ['class', 'reading', 'revision', 'practice', 'challenge']

/**
 * Mission statuses derived ONLY from server-written timestamps and graded
 * attempts. A mission is locked until the previous one is completed.
 */
export function missionStates(
  config: Day0Config,
  p: ParticipantRow | null,
  attempts: Partial<Record<AttemptKind, AttemptRow>>,
): MissionState[] {
  const started: Record<MissionKey, boolean> = {
    class:     !!p?.class_started_at,
    reading:   !!p?.reading_started_at,
    revision:  !!p?.revision_started_at,
    practice:  !!attempts.practice,
    challenge: !!attempts.challenge,
  }
  const done: Record<MissionKey, boolean> = {
    class:     !!p?.class_completed_at,
    reading:   !!p?.reading_completed_at,
    revision:  !!p?.revision_completed_at,
    practice:  !!attempts.practice?.submitted_at,
    challenge: !!attempts.challenge?.submitted_at,
  }
  let previousDone = !!p // nothing is available before registration
  return MISSION_ORDER.map((key) => {
    const m = config.missions.find((x) => x.key === key)!
    const status: MissionStatus = done[key] ? 'completed' : !previousDone ? 'locked' : started[key] ? 'in_progress' : 'available'
    previousDone = done[key]
    const state: MissionState = { ...m, status, earnedXp: done[key] ? m.xp : 0 }
    if (key === 'class') state.progress = { done: Math.min(p?.class_seconds ?? 0, config.classMinSeconds), needed: config.classMinSeconds }
    return state
  })
}

export const totalXp = (missions: MissionState[]) => missions.reduce((s, m) => s + m.earnedXp, 0)

/** Seconds to credit for one class heartbeat: wall time since the last ping, capped. */
export function creditedSeconds(lastPingIso: string | null, nowMs: number, capSeconds = 45): number {
  if (!lastPingIso) return 0
  const delta = Math.floor((nowMs - Date.parse(lastPingIso)) / 1000)
  if (!Number.isFinite(delta) || delta <= 0) return 0
  return Math.min(delta, capSeconds)
}

/** True when at least `minSeconds` have passed since `startedIso` (server clock). */
export function minTimeElapsed(startedIso: string | null, minSeconds: number, nowMs: number): boolean {
  return !!startedIso && nowMs - Date.parse(startedIso) >= minSeconds * 1000
}

// ── Paper building ──────────────────────────────────────────────────────────
export function shuffle<T>(items: T[], rnd: () => number = Math.random): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Small deterministic PRNG so an attempt's option order survives a page refresh. */
export function seededRandom(seed: string): () => number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) }
  return () => {
    h += 0x6d2b79f5
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Assertion–Reason and Statement questions use a fixed, conventional option
 * order ("Both A and R are true…", "Only Statement I…") — shuffling those
 * would make the paper read wrongly, so only other types are shuffled.
 */
export const optionsAreShufflable = (qtype: string) => qtype !== 'assertion_reason' && qtype !== 'statement'

export interface PaperQuestion {
  id: string
  qtype: string
  subtopic: string
  q: string
  options: { k: number; text: string }[] // k = original 0–3 index, sent back on submit
}

/** Answer-blind view of a question for the exam screen. */
export function toPaperQuestion(q: QuestionRow, attemptId: string): PaperQuestion {
  const opts = [q.option_a, q.option_b, q.option_c, q.option_d].map((text, k) => ({ k, text }))
  return {
    id: q.id, qtype: q.qtype, subtopic: q.subtopic, q: q.question_text,
    options: optionsAreShufflable(q.qtype) ? shuffle(opts, seededRandom(attemptId + q.id)) : opts,
  }
}

// ── Grading ─────────────────────────────────────────────────────────────────
export type Outcome = 'correct' | 'wrong' | 'skipped'

export interface GradeResult {
  correct: number
  wrong: number
  skipped: number
  score: number
  maxScore: number
  accuracyPct: number
  outcomes: Record<string, Outcome>
  cleanAnswers: Record<string, number | null>
}

/**
 * Grade against the paper fixed at attempt start. Answers for questions that
 * are not on the paper are ignored; anything that is not an integer 0–3 counts
 * as skipped. +1 per correct, −negativeMark per wrong, 0 per skipped.
 */
export function gradeAttempt(
  paperIds: string[],
  questions: QuestionRow[],
  answers: unknown,
  negativeMark: number,
): GradeResult {
  const byId = new Map(questions.map((q) => [q.id, q]))
  const given = answers && typeof answers === 'object' && !Array.isArray(answers) ? (answers as Record<string, unknown>) : {}
  const outcomes: Record<string, Outcome> = {}
  const cleanAnswers: Record<string, number | null> = {}
  let correct = 0, wrong = 0, skipped = 0
  for (const id of paperIds) {
    const q = byId.get(id)
    const a = given[id]
    const chosen = Number.isInteger(a) && (a as number) >= 0 && (a as number) <= 3 ? (a as number) : null
    cleanAnswers[id] = chosen
    if (!q || chosen === null) { outcomes[id] = 'skipped'; skipped++ }
    else if (chosen === q.correct_option) { outcomes[id] = 'correct'; correct++ }
    else { outcomes[id] = 'wrong'; wrong++ }
  }
  const attempted = correct + wrong
  return {
    correct, wrong, skipped,
    score: Math.round((correct - wrong * negativeMark) * 100) / 100,
    maxScore: paperIds.length,
    accuracyPct: attempted > 0 ? Math.round((correct / attempted) * 100) : 0,
    outcomes, cleanAnswers,
  }
}

// ── Report ──────────────────────────────────────────────────────────────────
export interface Breakdown { label: string; total: number; attempted: number; correct: number; accuracyPct: number }

export function breakdownBy(
  items: { label: string; outcome: Outcome }[],
): Breakdown[] {
  const map = new Map<string, Breakdown>()
  for (const it of items) {
    const b = map.get(it.label) ?? { label: it.label, total: 0, attempted: 0, correct: 0, accuracyPct: 0 }
    b.total++
    if (it.outcome !== 'skipped') b.attempted++
    if (it.outcome === 'correct') b.correct++
    map.set(it.label, b)
  }
  return [...map.values()].map((b) => ({ ...b, accuracyPct: b.attempted > 0 ? Math.round((b.correct / b.attempted) * 100) : 0 }))
}

export const STRONG_PCT = 70
export const WEAK_PCT = 50

/** Strengths need at least two attempted questions so one lucky answer is not a "strength". */
export function strengthsAndGaps(rows: Breakdown[]): { strengths: string[]; gaps: string[] } {
  return {
    strengths: rows.filter((r) => r.attempted >= 2 && r.accuracyPct >= STRONG_PCT).map((r) => r.label),
    gaps: rows.filter((r) => r.total >= 2 && (r.attempted === 0 || r.accuracyPct < WEAK_PCT)).map((r) => r.label),
  }
}

/** Rule-based next actions computed from the student's own numbers (no AI, no invented advice). */
export function nextActions(input: {
  gaps: string[]; strengths: string[]; skipped: number; wrong: number; total: number; accuracyPct: number
  typeRows: Breakdown[]; usedMinutes: number; allowedMinutes: number
}): string[] {
  const out: string[] = []
  for (const g of input.gaps.slice(0, 3)) out.push(`Re-read the “${g}” note sheet and its exam traps, then redo that node in the lesson.`)
  const weakType = input.typeRows.filter((t) => t.attempted >= 2 && t.accuracyPct < WEAK_PCT)[0]
  if (weakType) out.push(`${weakType.label} questions cost you the most marks — practise that format before the next test.`)
  if (input.total > 0 && input.skipped / input.total >= 0.3) out.push('You skipped 30% or more of the paper. Revise the one-liners so more questions become attemptable.')
  if (input.wrong > 0 && input.wrong >= input.skipped * 2 && input.accuracyPct < 60) out.push('Wrong answers carried negative marks. Skip when you cannot eliminate at least two options.')
  if (input.allowedMinutes > 0 && input.usedMinutes / input.allowedMinutes < 0.5 && input.accuracyPct < 70) out.push('You finished in under half the time. Use the remaining minutes to re-check marked questions.')
  if (out.length === 0) out.push(input.accuracyPct >= 80
    ? 'Strong result. Move to the next topic and come back to this one for a timed revision in a few days.'
    : 'Revise today’s notes once more and retry the lesson’s MCQ gates to lift your accuracy.')
  return out
}

// ── Leaderboard ─────────────────────────────────────────────────────────────
/** "Anandha Murugan" → "Anandha M." — first name plus initial, never a full name. */
export function maskName(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'Student'
  const first = parts[0].slice(0, 14)
  return parts.length > 1 ? `${first} ${parts[parts.length - 1][0].toUpperCase()}.` : first
}

export interface BoardEntry { rank: number; name: string; score: number; accuracyPct: number; timeTakenS: number; isMe: boolean }

/** Rank by score (desc), then time taken (asc), then earlier submission. Ties share nothing: order is total. */
export function rankBoard(
  rows: { user_id: string; score: number | null; accuracy_pct: number | null; time_taken_s: number | null; submitted_at: string | null }[],
  names: Map<string, string>,
  me: string | null,
): BoardEntry[] {
  return [...rows]
    .sort((a, b) =>
      (b.score ?? 0) - (a.score ?? 0) ||
      (a.time_taken_s ?? 0) - (b.time_taken_s ?? 0) ||
      Date.parse(a.submitted_at ?? '') - Date.parse(b.submitted_at ?? ''))
    .map((r, i) => ({
      rank: i + 1,
      name: maskName(names.get(r.user_id)),
      score: Number(r.score ?? 0),
      accuracyPct: r.accuracy_pct ?? 0,
      timeTakenS: r.time_taken_s ?? 0,
      isMe: r.user_id === me,
    }))
}

// ── Funnel ──────────────────────────────────────────────────────────────────
export const FUNNEL_STEPS: { event: string; label: string }[] = [
  { event: 'landing_view',         label: 'Landing-page visitors' },
  { event: 'registered',           label: 'Registrations' },
  { event: 'demo_started',         label: 'Demo starts' },
  { event: 'class_started',        label: 'Classes started' },
  { event: 'class_completed',      label: 'Classes completed' },
  { event: 'materials_opened',     label: 'Learning materials opened' },
  { event: 'mcq_started',          label: 'MCQs attempted' },
  { event: 'assessment_completed', label: 'Assessments completed' },
  { event: 'report_viewed',        label: 'Performance reports viewed' },
  { event: 'enroll_clicked',       label: 'Cohort enrolment clicks' },
  { event: 'enrolled',             label: 'Successful enrolments' },
]

export interface FunnelRow { event: string; label: string; count: number; pctOfPrevious: number | null; pctOfFirst: number | null }

/** Unique people per step (signed-in user if known, else the anonymous visitor id). */
export function buildFunnel(events: { event_name: string; user_id: string | null; visitor_id: string | null }[]): FunnelRow[] {
  const sets = new Map<string, Set<string>>()
  for (const e of events) {
    const who = e.user_id ?? (e.visitor_id ? `v:${e.visitor_id}` : null)
    if (!who) continue
    if (!sets.has(e.event_name)) sets.set(e.event_name, new Set())
    sets.get(e.event_name)!.add(who)
  }
  const counts = FUNNEL_STEPS.map((s) => sets.get(s.event)?.size ?? 0)
  return FUNNEL_STEPS.map((s, i) => ({
    ...s,
    count: counts[i],
    pctOfPrevious: i > 0 && counts[i - 1] > 0 ? Math.round((counts[i] / counts[i - 1]) * 100) : null,
    pctOfFirst: i > 0 && counts[0] > 0 ? Math.round((counts[i] / counts[0]) * 100) : null,
  }))
}
