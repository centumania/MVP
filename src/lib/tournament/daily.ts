/**
 * The 7 AM test — the one test common to both papers, one sitting a day for the
 * whole cohort, inside the slot set on the courses (07:00–07:30 India time).
 * Questions are on the previous day's topics of both papers.
 *
 * Server-only. Answer keys never leave this file before the slot has closed:
 * during the slot the student gets questions without keys; after it, the review.
 * Answers are saved by the server as they are given, so a dropped connection
 * does not lose them; the mark is written once to tournament_daily_results.
 */
import { seededShuffle } from '@/src/lib/day0/ramya'
import { day0Db } from '@/src/lib/day0/server'
import { dayOn, istDate } from './calendar'

/** Network allowance after the slot ends. A submission accepted in it counts as inside the slot. */
export const DAILY_GRACE_S = 60

interface CourseRow { key: string; days: number; starts_on: string | null; pause_dates: string[] | null; trial_days: number; is_published: boolean; window_start: string | null; window_end: string | null }
interface QuestionRow { id: string; test_date: string; position: number; paper: 'p1' | 'p2'; topic: string; qtype: string; question: string; options: string[]; correct: number; explanation: string; label: string }
interface SittingRow { user_id: string; test_date: string; started_at: string; question_ids: string[]; answers: Record<string, number>; last_saved_at: string | null; submitted_at: string | null }

export type DailyPhase = 'before' | 'open' | 'closed'
export interface DailyStudentQuestion { id: string; paper: 'p1' | 'p2'; qtype: string; question: string; options: { k: number; t: string }[] }
export interface DailyReviewItem extends DailyStudentQuestion { chosen: number | null; correct: number; explanation: string }
export interface DailyState {
  date: string
  window: { start: string; end: string } | null
  phase: DailyPhase
  opensInS: number; closesInS: number
  total: number                                   // questions in today's test; 0 = no test today
  papers: { p2: number; p1: number }
  joined: boolean
  allowed: boolean; reason: string | null         // may this student sit it?
  sitting: { started: boolean; submitted: boolean; answered: number; score: number | null; total: number | null } | null
  questions: DailyStudentQuestion[] | null        // only while the student's sitting is open
  answers: Record<string, number> | null          // what the server has saved, by question id
  review: DailyReviewItem[] | null                // only after the slot has closed
}

const IST = '+05:30'
const at = (date: string, hhmm: string) => Date.parse(`${date}T${hhmm.slice(0, 5)}:00${IST}`)

/** Where the slot of `date` stands at `nowMs`. Pure. */
export function slotPhase(nowMs: number, date: string, window: { start: string; end: string }): { phase: DailyPhase; opensInS: number; closesInS: number } {
  const open = at(date, window.start), close = at(date, window.end)
  return {
    phase: nowMs < open ? 'before' : nowMs < close ? 'open' : 'closed',
    opensInS: Math.max(0, Math.ceil((open - nowMs) / 1000)), closesInS: Math.max(0, Math.ceil((close - nowMs) / 1000)),
  }
}

/** Marks taken off for each wrong answer (owner, 19 Dec 2026). A blank answer costs nothing. */
export const WRONG_PENALTY = 0.25

/** Marks for a sitting: +1 for a correct answer, −0.25 for a wrong one, 0 for a blank. The mark can go below zero. Pure. */
export function gradeSitting(ids: string[], answers: Record<string, number>, keys: Map<string, number>): { score: number; total: number } {
  let right = 0, wrong = 0
  for (const id of ids) {
    const a = answers[id]
    if (!Number.isInteger(a)) continue
    if (a === keys.get(id)) right++; else wrong++
  }
  return { score: right - WRONG_PENALTY * wrong, total: ids.length }
}

/** A question as the student sees it: no key, options shuffled for this student and day. */
export function toDailyStudentQuestion(q: Pick<QuestionRow, 'id' | 'paper' | 'qtype' | 'question' | 'options'>, seed: string): DailyStudentQuestion {
  return { id: q.id, paper: q.paper, qtype: q.qtype, question: q.question, options: seededShuffle(q.options.map((t, k) => ({ k, t })), `${seed}:${q.id}`) }
}

async function loadContext(userId: string | null, nowMs: number) {
  const db = day0Db()
  const date = istDate(nowMs)
  const [{ data: c }, { data: q }] = await Promise.all([
    db.from('tournament_courses').select('key, days, starts_on, pause_dates, trial_days, is_published, window_start, window_end'),
    db.from('tournament_daily_questions').select('id, test_date, position, paper, topic, qtype, question, options, correct, explanation, label').eq('test_date', date).eq('is_approved', true).order('position'),
  ])
  const courses = ((c ?? []) as CourseRow[]).filter((x) => x.is_published && x.starts_on)
  const withSlot = courses.find((x) => x.window_start && x.window_end)
  const window = withSlot ? { start: withSlot.window_start!.slice(0, 5), end: withSlot.window_end!.slice(0, 5) } : null
  const questions = (q ?? []) as QuestionRow[]
  let entered: string[] = [], paid = false, sitting: SittingRow | null = null
  if (userId) {
    const [{ data: e }, { data: p }, { data: s }] = await Promise.all([
      db.from('tournament_entries').select('course_key').eq('user_id', userId),
      db.from('profiles').select('payment_verified').eq('id', userId).maybeSingle(),
      db.from('tournament_daily_sittings').select('*').eq('user_id', userId).eq('test_date', date).maybeSingle(),
    ])
    entered = ((e ?? []) as { course_key: string }[]).map((x) => x.course_key)
    paid = (p as { payment_verified?: boolean } | null)?.payment_verified === true
    sitting = s as SittingRow | null
  }
  // The test asks about the day before, so it is part of the trial while that day was a trial day of a course the student entered.
  const inTrial = courses.filter((x) => entered.includes(x.key)).some((x) => {
    const today = dayOn(x.starts_on!, x.pause_dates ?? [], x.days, date)
    return today >= 2 && today - 1 <= x.trial_days
  })
  return { db, date, window, questions, entered, paid, inTrial, sitting }
}

type Ctx = Awaited<ReturnType<typeof loadContext>>

function access(ctx: Ctx, userId: string | null): string | null {
  if (!userId) return 'Sign in to sit the 7 AM test.'
  if (ctx.entered.length === 0) return 'Enter the tournament first.'
  if (!ctx.window) return 'The 7 AM test slot is not set yet.'
  if (ctx.questions.length === 0) return 'There is no 7 AM test today.'
  if (!ctx.paid && !ctx.inTrial) return 'The trial has ended. Continue to payment to sit the 7 AM test.'
  return null
}

/**
 * Close every sitting this student left open after its slot (they lost the page, say):
 * each is marked on the answers the server saved, at the time of the last saved
 * answer. A sitting with no saved answer is not marked: the student did not sit the test.
 * Called before anything reads the student's daily marks.
 */
export async function closeLeftOpenSittings(userId: string, nowMs: number): Promise<void> {
  const db = day0Db()
  const { data } = await db.from('tournament_daily_sittings').select('*').eq('user_id', userId).is('submitted_at', null)
  const open = ((data ?? []) as SittingRow[]).filter((s) => s.last_saved_at && Object.keys(s.answers ?? {}).length > 0)
  if (open.length === 0) return
  const { data: c } = await db.from('tournament_courses').select('window_end').not('window_end', 'is', null).limit(1).maybeSingle()
  const windowEnd = (c as { window_end?: string } | null)?.window_end
  if (!windowEnd) return
  for (const s of open) {
    if (nowMs < at(s.test_date, windowEnd) + DAILY_GRACE_S * 1000) continue
    const { data: q } = await db.from('tournament_daily_questions').select('id, correct').eq('test_date', s.test_date)
    await writeMark(db, new Map(((q ?? []) as { id: string; correct: number }[]).map((x) => [x.id, x.correct])), s, s.last_saved_at!)
  }
}

async function writeMark(db: Ctx['db'], keys: Map<string, number>, s: SittingRow, submittedAt: string): Promise<void> {
  const { score, total } = gradeSitting(s.question_ids, s.answers ?? {}, keys)
  const { data: done } = await db.from('tournament_daily_sittings').update({ submitted_at: submittedAt }).eq('user_id', s.user_id).eq('test_date', s.test_date).is('submitted_at', null).select('user_id')
  if (!done || done.length === 0) return   // another request already marked it
  await db.from('tournament_daily_results').upsert({ user_id: s.user_id, test_date: s.test_date, submitted_at: submittedAt, score, total }, { onConflict: 'user_id,test_date', ignoreDuplicates: true })
  s.submitted_at = submittedAt
}

function view(ctx: Ctx, userId: string | null, nowMs: number, mark: { score: number; total: number } | null): DailyState {
  const reason = access(ctx, userId)
  const slot = ctx.window ? slotPhase(nowMs, ctx.date, ctx.window) : { phase: 'closed' as DailyPhase, opensInS: 0, closesInS: 0 }
  const s = ctx.sitting
  const byId = new Map(ctx.questions.map((q) => [q.id, q]))
  const seed = `${userId}:${ctx.date}`
  const served = s ? s.question_ids.map((id) => byId.get(id)).filter((q): q is QuestionRow => !!q) : []
  const openSitting = !!s && !s.submitted_at && slot.phase === 'open'
  return {
    date: ctx.date, window: ctx.window, ...slot,
    total: ctx.questions.length,
    papers: { p2: ctx.questions.filter((q) => q.paper === 'p2').length, p1: ctx.questions.filter((q) => q.paper === 'p1').length },
    joined: ctx.entered.length > 0, allowed: !reason, reason,
    sitting: s ? { started: true, submitted: !!s.submitted_at, answered: Object.keys(s.answers ?? {}).length, score: mark?.score ?? null, total: mark?.total ?? null } : null,
    questions: openSitting ? served.map((q) => toDailyStudentQuestion(q, seed)) : null,
    answers: openSitting ? s!.answers ?? {} : null,
    review: s && slot.phase === 'closed'
      ? served.map((q) => ({ ...toDailyStudentQuestion(q, seed), chosen: Number.isInteger(s.answers?.[q.id]) ? s.answers[q.id] : null, correct: q.correct, explanation: q.explanation }))
      : null,
  }
}

async function loadMark(ctx: Ctx, userId: string | null) {
  if (!userId || !ctx.sitting?.submitted_at) return null
  const { data } = await ctx.db.from('tournament_daily_results').select('score, total').eq('user_id', userId).eq('test_date', ctx.date).maybeSingle()
  const r = data as { score: number | null; total: number | null } | null
  return r && r.score !== null && r.total !== null ? { score: Number(r.score), total: r.total } : null
}

/** Today's test for this student. Closes a sitting left open after the slot. */
export async function dailyState(userId: string | null, nowMs: number): Promise<DailyState> {
  if (userId) await closeLeftOpenSittings(userId, nowMs)
  const ctx = await loadContext(userId, nowMs)
  return view(ctx, userId, nowMs, await loadMark(ctx, userId))
}

export type DailyAction = { action: 'start' } | { action: 'answer'; id: string; choice: number } | { action: 'submit' }

/** Start, answer or submit. Every rule is checked here, on the server's clock. */
export async function dailyAct(userId: string, act: DailyAction, nowMs: number): Promise<{ state: DailyState } | { error: string; status: number }> {
  const ctx = await loadContext(userId, nowMs)
  const reason = access(ctx, userId)
  if (reason) return { error: reason, status: 403 }
  const end = at(ctx.date, ctx.window!.end)
  const { phase } = slotPhase(nowMs, ctx.date, ctx.window!)
  const inGrace = phase === 'closed' && nowMs < end + DAILY_GRACE_S * 1000

  if (act.action === 'start') {
    if (phase === 'before') return { error: `The test opens at ${ctx.window!.start}.`, status: 409 }
    if (phase === 'closed') return { error: 'The slot has closed. Today’s test is gone.', status: 409 }
    if (!ctx.sitting) {
      const row = { user_id: userId, test_date: ctx.date, started_at: new Date(nowMs).toISOString(), question_ids: ctx.questions.map((q) => q.id), answers: {} }
      await ctx.db.from('tournament_daily_sittings').upsert(row, { onConflict: 'user_id,test_date', ignoreDuplicates: true })
      const { data } = await ctx.db.from('tournament_daily_sittings').select('*').eq('user_id', userId).eq('test_date', ctx.date).maybeSingle()
      ctx.sitting = data as SittingRow | null
    }
    return { state: view(ctx, userId, nowMs, await loadMark(ctx, userId)) }
  }

  const s = ctx.sitting
  if (!s) return { error: 'Start the test first.', status: 409 }
  if (s.submitted_at) return { error: 'You have already submitted today’s test.', status: 409 }
  if (phase === 'before' || (phase === 'closed' && !inGrace)) return { error: 'The slot has closed. Today’s test is gone.', status: 409 }

  if (act.action === 'answer') {
    if (!s.question_ids.includes(act.id) || !Number.isInteger(act.choice) || act.choice < 0 || act.choice > 3) return { error: 'That answer is not valid.', status: 400 }
    const answers = { ...(s.answers ?? {}), [act.id]: act.choice }
    const savedAt = new Date(Math.min(nowMs, end - 1000)).toISOString()
    await ctx.db.from('tournament_daily_sittings').update({ answers, last_saved_at: savedAt }).eq('user_id', userId).eq('test_date', ctx.date).is('submitted_at', null)
    s.answers = answers; s.last_saved_at = savedAt
    return { state: view(ctx, userId, nowMs, null) }
  }

  // Submit. Inside the network allowance the submission counts as inside the slot.
  await writeMark(ctx.db, new Map(ctx.questions.map((q) => [q.id, q.correct])), s, new Date(Math.min(nowMs, end - 1000)).toISOString())
  return { state: view(ctx, userId, nowMs, await loadMark(ctx, userId)) }
}
