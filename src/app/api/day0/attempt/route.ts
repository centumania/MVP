/**
 * POST /api/day0/attempt
 *
 * The Day 0 examination engine — same security model as the Today's Test
 * engine (/api/study/daily-test-engine/*): the browser never holds an answer
 * key before submitting, and only the server grades.
 *
 *   { kind, action: 'start' }
 *     Creates the attempt (or resumes the unfinished one). The paper — a random
 *     draw from the APPROVED questions of that kind — is fixed in
 *     day0_attempts.question_ids at this moment, and for the timed challenge
 *     the deadline is stamped server-side. Returns answer-blind questions.
 *
 *   { kind, action: 'submit', answers: { [questionId]: 0..3 | null } }
 *     Grades against the stored paper and closes the attempt. Returns the
 *     result with correct answers and explanations.
 *
 * Integrity rules enforced here:
 *   • one attempt per student per kind (UNIQUE constraint + guarded UPDATE);
 *   • a mission must be unlocked before its paper can be started;
 *   • the timer lives in the database — a submission later than the deadline
 *     plus a short network grace is graded as unanswered;
 *   • answers for questions not on the stored paper are ignored.
 */
import { NextRequest, NextResponse } from 'next/server'
import { rateLimit } from '@/src/lib/rate-limit'
import type { AttemptKind } from '@/src/lib/day0/config'
import { missionStates, shuffle, toPaperQuestion, totalXp, type AttemptRow } from '@/src/lib/day0/logic'
import {
  attemptSummary, buildReview, day0Db, finalizeAttempt, isPastGrace, json, loadAttempts,
  loadQuestionsByIds, logDay0Event, requireParticipant, SUBMIT_GRACE_S,
} from '@/src/lib/day0/server'

export const dynamic = 'force-dynamic'

const MIN_QUESTIONS = 3

export async function POST(request: NextRequest) {
  const ctx = await requireParticipant(request)
  if (ctx instanceof NextResponse) return ctx
  const { user, config, participant } = ctx

  const limiter = await rateLimit(`day0-attempt:${user.id}`, { limit: 40, window: '10 m' })
  if (!limiter.success) return json({ error: 'Too many requests. Please wait a moment.' }, 429)

  const body = (await request.json().catch(() => ({}))) as { kind?: unknown; action?: unknown; answers?: unknown }
  const kind = body.kind === 'practice' || body.kind === 'challenge' ? (body.kind as AttemptKind) : null
  if (!kind || (body.action !== 'start' && body.action !== 'submit')) return json({ error: 'Invalid request' }, 400)

  const db = day0Db()
  const attempts = await loadAttempts(user.id)
  let attempt = attempts[kind]
  const nowMs = Date.now()

  const done = async (a: AttemptRow, late: boolean) => {
    const questions = await loadQuestionsByIds(a.question_ids)
    const all = { ...attempts, [kind]: a }
    const missions = missionStates(config, participant, all)
    return json({
      submitted: true, late, kind,
      result: attemptSummary(a),
      negativeMark: kind === 'challenge' ? config.negativeMark : 0,
      review: buildReview(a, questions),
      missions, xp: totalXp(missions),
    })
  }

  // ── submit ────────────────────────────────────────────────────────────────
  if (body.action === 'submit') {
    if (!attempt) return json({ error: 'No test in progress.' }, 409)
    if (attempt.submitted_at) return done(attempt, false)
    const { attempt: closed, late } = await finalizeAttempt(attempt, body.answers, config, nowMs)
    if (kind === 'challenge') await logDay0Event('assessment_completed', { userId: user.id })
    return done(closed, late)
  }

  // ── start / resume ────────────────────────────────────────────────────────
  if (attempt?.submitted_at) return done(attempt, false)
  if (attempt && isPastGrace(attempt, nowMs)) {
    const { attempt: closed } = await finalizeAttempt(attempt, {}, config, nowMs)
    if (kind === 'challenge') await logDay0Event('assessment_completed', { userId: user.id })
    return done(closed, true)
  }

  if (!attempt) {
    const status = missionStates(config, participant, attempts).find((m) => m.key === kind)!.status
    if (status === 'locked') return json({ error: 'Finish the previous mission first.', reason: 'locked' }, 409)

    const { data: pool } = await db.from('day0_questions').select('id').eq('use_in', kind).eq('is_approved', true)
    const ids = shuffle(((pool ?? []) as { id: string }[]).map((r) => r.id))
      .slice(0, kind === 'practice' ? config.practiceCount : config.challengeCount)
    if (ids.length < MIN_QUESTIONS) return json({ error: 'This test is not available yet.', reason: 'no_questions' }, 404)

    const { data: created, error } = await db.from('day0_attempts').insert({
      user_id: user.id, kind, question_ids: ids,
      started_at: new Date(nowMs).toISOString(),
      deadline_at: kind === 'challenge' ? new Date(nowMs + config.challengeMinutes * 60_000).toISOString() : null,
    }).select('*').maybeSingle()

    if (error && error.code !== '23505') return json({ error: 'Could not start the test. Please try again.' }, 500)
    // 23505: a parallel request (double tap, second tab) created it first — use that one.
    attempt = (created as AttemptRow | null) ?? (await loadAttempts(user.id))[kind]
    if (!attempt) return json({ error: 'Could not start the test. Please try again.' }, 500)
    if (created && kind === 'practice') await logDay0Event('mcq_started', { userId: user.id })
  }

  const questions = await loadQuestionsByIds(attempt.question_ids)
  return json({
    submitted: false, kind,
    attemptId: attempt.id,
    startedAt: attempt.started_at,
    deadlineAt: attempt.deadline_at,
    now: new Date(nowMs).toISOString(),
    graceSeconds: SUBMIT_GRACE_S,
    negativeMark: kind === 'challenge' ? config.negativeMark : 0,
    questions: questions.map((q) => toPaperQuestion(q, attempt!.id)),
  })
}
