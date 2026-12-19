/**
 * GET /api/day0/report
 *
 * The student's Day 0 performance report and the challenge leaderboard.
 * Every number is computed from the student's own graded attempts — nothing is
 * estimated or filled in.
 *
 * Leaderboard privacy: only students who actually submitted the timed
 * challenge appear, each as "FirstName L." with score, accuracy and time. No
 * phone, email, full name or user id leaves the server. When fewer than the
 * configured minimum have taken part, `board.early` is true and the page
 * labels it an early leaderboard — real entries only, never padded.
 */
import { NextRequest, NextResponse } from 'next/server'
import { qtypeLabel } from '@/src/lib/day0/config'
import { breakdownBy, missionStates, nextActions, rankBoard, strengthsAndGaps, totalXp } from '@/src/lib/day0/logic'
import {
  attemptSummary, buildReview, day0Db, json, loadAttempts, loadQuestionsByIds, logDay0Event, requireParticipant,
} from '@/src/lib/day0/server'

export const dynamic = 'force-dynamic'

const TOP_N = 10

export async function GET(request: NextRequest) {
  const ctx = await requireParticipant(request)
  if (ctx instanceof NextResponse) return ctx
  const { user, config, participant } = ctx
  const db = day0Db()

  const attempts = await loadAttempts(user.id)
  const practice = attempts.practice?.submitted_at ? attempts.practice : undefined
  const challenge = attempts.challenge?.submitted_at ? attempts.challenge : undefined
  if (!practice && !challenge) return json({ ready: false })

  const [practiceReview, challengeReview] = await Promise.all([
    practice ? loadQuestionsByIds(practice.question_ids).then((q) => buildReview(practice, q)) : [],
    challenge ? loadQuestionsByIds(challenge.question_ids).then((q) => buildReview(challenge, q)) : [],
  ])
  const all = [...practiceReview, ...challengeReview]
  const topicRows = breakdownBy(all.map((r) => ({ label: r.subtopic, outcome: r.outcome })))
  const typeRows = breakdownBy(all.map((r) => ({ label: qtypeLabel(r.qtype), outcome: r.outcome })))
  const { strengths, gaps } = strengthsAndGaps(topicRows)

  const correct = all.filter((r) => r.outcome === 'correct').length
  const wrong = all.filter((r) => r.outcome === 'wrong').length
  const skipped = all.filter((r) => r.outcome === 'skipped').length
  const attempted = correct + wrong
  const accuracyPct = attempted > 0 ? Math.round((correct / attempted) * 100) : 0

  // ── Leaderboard (timed challenge only) ─────────────────────────────────────
  let board: unknown = { visible: false }
  if (config.leaderboardVisible) {
    const { data: rows } = await db.from('day0_attempts')
      .select('user_id, score, accuracy_pct, time_taken_s, submitted_at')
      .eq('kind', 'challenge').not('submitted_at', 'is', null).limit(5000)
    const list = (rows ?? []) as { user_id: string; score: number | null; accuracy_pct: number | null; time_taken_s: number | null; submitted_at: string | null }[]
    const { data: people } = list.length
      ? await db.from('day0_participants').select('user_id, name').in('user_id', list.map((r) => r.user_id))
      : { data: [] }
    const names = new Map(((people ?? []) as { user_id: string; name: string }[]).map((p) => [p.user_id, p.name]))
    const ranked = rankBoard(list, names, user.id)
    board = {
      visible: true,
      participants: ranked.length,
      early: ranked.length < config.leaderboardMinParticipants,
      minParticipants: config.leaderboardMinParticipants,
      top: ranked.slice(0, TOP_N),
      me: ranked.find((r) => r.isMe) ?? null,
    }
  }

  if (challenge && !participant.report_viewed_at) {
    await db.from('day0_participants').update({ report_viewed_at: new Date().toISOString() }).eq('user_id', user.id)
    await logDay0Event('report_viewed', { userId: user.id })
  }

  const missions = missionStates(config, participant, attempts)
  return json({
    ready: true,
    complete: !!challenge,
    student: participant.name,
    topic: { subject: config.subject, chapter: config.chapter, topic: config.topic },
    totals: { questions: all.length, attempted, correct, wrong, skipped, accuracyPct },
    practice: attemptSummary(practice),
    challenge: attemptSummary(challenge),
    challengeMinutes: config.challengeMinutes,
    negativeMark: config.negativeMark,
    topicRows, typeRows, strengths, gaps,
    actions: nextActions({
      gaps, strengths, skipped, wrong, total: all.length, accuracyPct, typeRows,
      usedMinutes: (challenge?.time_taken_s ?? 0) / 60, allowedMinutes: challenge ? config.challengeMinutes : 0,
    }),
    review: { practice: practiceReview, challenge: challengeReview },
    board,
    missions, xp: totalXp(missions), maxXp: config.missions.reduce((s, m) => s + m.xp, 0),
  })
}
