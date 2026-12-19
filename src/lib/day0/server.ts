/**
 * Day 0 — server-only helpers shared by /api/day0/* and /api/admin/day0/*.
 *
 * The day0_* tables are not in the generated Database types (same convention
 * as daily_test_engine_questions), so they are reached through an untyped
 * service-role client. Never import this file from a Client Component.
 */
import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import { getSupabaseAdminClient } from '@/src/lib/supabase/server'
import { mergeConfig, type AttemptKind, type Day0Config } from './config'
import { gradeAttempt, type AttemptRow, type Outcome, type ParticipantRow, type QuestionRow } from './logic'

export const day0Db = () => getSupabaseAdminClient() as unknown as SupabaseClient

export function clientIp(request: NextRequest): string {
  const fwd = request.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0]!.trim()
  return request.headers.get('x-real-ip')?.trim() || 'unknown'
}

export async function getAuthUser(request: NextRequest): Promise<User | null> {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return null
  const { data, error } = await day0Db().auth.getUser(token)
  return error || !data.user ? null : data.user
}

export async function isAdminUser(userId: string): Promise<boolean> {
  const { data } = await day0Db().from('profiles').select('is_admin').eq('id', userId).maybeSingle()
  return data?.is_admin === true
}

export async function loadConfig(): Promise<{ published: boolean; config: Day0Config; updatedAt: string | null }> {
  const { data } = await day0Db().from('day0_config').select('is_published, data, updated_at').eq('id', 1).maybeSingle()
  // The watch gate is not a setting any more: the whole class, whatever an older stored value says.
  const config = { ...mergeConfig(data?.data), segmentMinWatchPct: 100 }
  return { published: data?.is_published === true, config, updatedAt: data?.updated_at ?? null }
}

export type FullParticipant = ParticipantRow & {
  phone: string | null; email: string | null; target_exam: string | null; language: string | null
  registered_at: string; demo_started_at: string | null; class_last_ping_at: string | null
  report_viewed_at: string | null; cohort_interest_at: string | null; cohort_interest_note: string | null
  enroll_clicked_at: string | null; enrolled_at: string | null
}

export async function loadParticipant(userId: string): Promise<FullParticipant | null> {
  const { data } = await day0Db().from('day0_participants').select('*').eq('user_id', userId).maybeSingle()
  return (data as FullParticipant | null) ?? null
}

export async function loadAttempts(userId: string): Promise<Partial<Record<AttemptKind, AttemptRow>>> {
  const { data } = await day0Db().from('day0_attempts').select('*').eq('user_id', userId)
  const out: Partial<Record<AttemptKind, AttemptRow>> = {}
  for (const row of (data ?? []) as AttemptRow[]) out[row.kind] = row
  return out
}

/** Best-effort funnel event. Never throws — losing an event must not break the student's flow. */
export async function logDay0Event(eventName: string, who: { userId?: string | null; visitorId?: string | null }) {
  try {
    await day0Db().from('day0_events').insert({
      event_name: eventName,
      user_id: who.userId ?? null,
      visitor_id: who.visitorId ? who.visitorId.slice(0, 64) : null,
    })
  } catch { /* ignore */ }
}

/**
 * Common gate for student routes: signed in, Day 0 published (or the caller is
 * an admin previewing), and registered for Day 0. Returns a NextResponse on
 * failure so routes can `if (ctx instanceof NextResponse) return ctx`.
 */
export async function requireParticipant(request: NextRequest): Promise<
  | NextResponse
  | { user: User; config: Day0Config; participant: FullParticipant; preview: boolean }
> {
  const user = await getAuthUser(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { published, config } = await loadConfig()
  let preview = false
  if (!published) {
    if (!(await isAdminUser(user.id))) return NextResponse.json({ error: 'Day 0 is not available right now.' }, { status: 404 })
    preview = true
  }
  const participant = await loadParticipant(user.id)
  if (!participant) return NextResponse.json({ error: 'Please register for Day 0 first.' }, { status: 403 })
  return { user, config, participant, preview }
}

export const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

// ── Attempts ────────────────────────────────────────────────────────────────

/** Network allowance after the timer ends. Later submissions are graded as unanswered. */
export const SUBMIT_GRACE_S = 60

const QUESTION_COLS = 'id, qtype, subtopic, question_text, option_a, option_b, option_c, option_d, correct_option, explanation'

export async function loadQuestionsByIds(ids: string[]): Promise<QuestionRow[]> {
  if (ids.length === 0) return []
  const { data } = await day0Db().from('day0_questions').select(QUESTION_COLS).in('id', ids)
  const byId = new Map(((data ?? []) as QuestionRow[]).map((q) => [q.id, q]))
  return ids.map((id) => byId.get(id)).filter((q): q is QuestionRow => !!q) // keep paper order
}

export const isPastGrace = (attempt: AttemptRow, nowMs: number) =>
  !!attempt.deadline_at && nowMs > Date.parse(attempt.deadline_at) + SUBMIT_GRACE_S * 1000

/**
 * Grade and close an attempt exactly once. The UPDATE is guarded by
 * `submitted_at IS NULL`, so a double submit (two tabs, a retry) cannot
 * overwrite the first result — the stored row is returned instead.
 */
export async function finalizeAttempt(
  attempt: AttemptRow, answers: unknown, config: Day0Config, nowMs: number,
): Promise<{ attempt: AttemptRow; late: boolean }> {
  if (attempt.submitted_at) return { attempt, late: false }
  const late = isPastGrace(attempt, nowMs)
  const questions = await loadQuestionsByIds(attempt.question_ids)
  const g = gradeAttempt(attempt.question_ids, questions, late ? {} : answers, attempt.kind === 'challenge' ? config.negativeMark : 0)
  const startedMs = Date.parse(attempt.started_at)
  const allowed = attempt.deadline_at ? Math.round((Date.parse(attempt.deadline_at) - startedMs) / 1000) : Number.MAX_SAFE_INTEGER
  const timeTaken = Math.max(0, Math.min(Math.floor((nowMs - startedMs) / 1000), allowed))
  const { data } = await day0Db().from('day0_attempts').update({
    submitted_at: new Date(nowMs).toISOString(),
    answers: g.cleanAnswers,
    correct: g.correct, wrong: g.wrong, skipped: g.skipped,
    score: g.score, accuracy_pct: g.accuracyPct, time_taken_s: timeTaken,
  }).eq('id', attempt.id).is('submitted_at', null).select('*').maybeSingle()
  if (data) return { attempt: data as AttemptRow, late }
  const { data: existing } = await day0Db().from('day0_attempts').select('*').eq('id', attempt.id).single()
  return { attempt: existing as AttemptRow, late: false }
}

export interface ReviewItem {
  id: string; qtype: string; subtopic: string; q: string; options: string[]
  chosen: number | null; correct: number; explanation: string; outcome: Outcome
}

/** Full answer review — only ever built for a SUBMITTED attempt. */
export function buildReview(attempt: AttemptRow, questions: QuestionRow[]): ReviewItem[] {
  if (!attempt.submitted_at) return []
  return questions.map((q) => {
    const chosen = attempt.answers?.[q.id] ?? null
    return {
      id: q.id, qtype: q.qtype, subtopic: q.subtopic, q: q.question_text,
      options: [q.option_a, q.option_b, q.option_c, q.option_d],
      chosen, correct: q.correct_option, explanation: q.explanation,
      outcome: chosen === null ? 'skipped' : chosen === q.correct_option ? 'correct' : 'wrong',
    }
  })
}

export function attemptSummary(a: AttemptRow | undefined) {
  if (!a) return { status: 'none' as const }
  if (!a.submitted_at) return { status: 'in_progress' as const, startedAt: a.started_at, deadlineAt: a.deadline_at, questions: a.question_ids.length }
  return {
    status: 'submitted' as const, questions: a.question_ids.length,
    correct: a.correct ?? 0, wrong: a.wrong ?? 0, skipped: a.skipped ?? 0,
    score: Number(a.score ?? 0), accuracyPct: a.accuracy_pct ?? 0, timeTakenS: a.time_taken_s ?? 0,
  }
}

/** Best-effort row in the append-only admin_audit_log (migration 009). Never throws. */
export async function auditDay0(adminId: string, action: string, detail: Record<string, unknown>, targetId?: string) {
  try {
    await day0Db().from('admin_audit_log').insert({
      admin_id: adminId, action, target_type: 'day0', target_id: targetId ?? null, detail,
    })
  } catch { /* audit is best-effort */ }
}
