/**
 * GET /api/day0/state
 *
 * The single read endpoint behind /day-0. Works signed-out (landing view) and
 * signed-in (progress). Returns settings, the student's server-verified
 * mission statuses and attempt summaries — never a question, an answer key or
 * another student's data.
 *
 * Unpublished: everyone gets { available: false } except admins, who get a
 * preview so they can check Day 0 before publishing.
 */
import { NextRequest } from 'next/server'
import { EMPTY_NOTES } from '@/src/lib/day0/config'
import { missionStates, totalXp } from '@/src/lib/day0/logic'
import { loadPool, loadSegments } from '@/src/lib/day0/ramya-server'
import { maxSegmentXp } from '@/src/lib/day0/rewards'
import { paperSizeFor } from '@/src/lib/day0/ramya'
import {
  attemptSummary, day0Db, finalizeAttempt, getAuthUser, isAdminUser, isPastGrace, json,
  loadAttempts, loadConfig, loadParticipant,
} from '@/src/lib/day0/server'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request)
  const { published, config } = await loadConfig()
  const admin = user ? await isAdminUser(user.id) : false
  if (!published && !admin) return json({ available: false, signedIn: !!user })

  const participant = user ? await loadParticipant(user.id) : null
  const attempts = user && participant ? await loadAttempts(user.id) : {}

  // A timed challenge that ran out while the student was away is closed here,
  // so the dashboard never shows a test "in progress" with no time left.
  const now = Date.now()
  if (attempts.challenge && !attempts.challenge.submitted_at && isPastGrace(attempts.challenge, now)) {
    attempts.challenge = (await finalizeAttempt(attempts.challenge, {}, config, now)).attempt
  }

  const db = day0Db()
  const [practicePool, challengePool] = await Promise.all(
    (['practice', 'challenge'] as const).map(async (kind) => {
      const { count } = await db.from('day0_questions').select('id', { count: 'exact', head: true })
        .eq('use_in', kind).eq('is_approved', true)
      return count ?? 0
    }),
  )

  const missions = missionStates(config, participant, attempts)
  // Public outline of the learning segments: titles, lengths, paper size and the XP on offer. No questions.
  const [segRows, segPool] = await Promise.all([loadSegments(), loadPool()])
  const outline = segRows.map((s) => {
    const questions = paperSizeFor(s.concepts.map((c) => segPool.filter((q) => q.segment_key === s.key && q.concept_key === c.key).length), s.video_end_s - s.video_start_s, config.segmentQuestionsPerConcept)
    return { position: s.position, title: s.title, summary: s.summary, seconds: s.video_end_s - s.video_start_s, questions, xp: maxSegmentXp(questions) }
  })

  return json({
    available: true,
    preview: !published,
    signedIn: !!user,
    isAdmin: admin,
    now: new Date(now).toISOString(),
    // Study notes are part of the registered experience; the landing view gets settings only.
    config: participant ? config : { ...config, notes: EMPTY_NOTES },
    pools: {
      practice: Math.min(practicePool, config.practiceCount),
      challenge: Math.min(challengePool, config.challengeCount),
    },
    account: user ? { name: (user.user_metadata?.name as string | undefined) ?? '', email: user.email ?? '' } : null,
    participant: participant ? {
      name: participant.name,
      targetExam: participant.target_exam,
      language: participant.language,
      registeredAt: participant.registered_at,
      classSeconds: participant.class_seconds,
      readingStartedAt: participant.reading_started_at,
      revisionStartedAt: participant.revision_started_at,
      cohortInterestAt: participant.cohort_interest_at,
      enrolledAt: participant.enrolled_at,
    } : null,
    outline,
    missions,
    xp: totalXp(missions),
    maxXp: config.missions.reduce((s, m) => s + m.xp, 0),
    attempts: { practice: attemptSummary(attempts.practice), challenge: attemptSummary(attempts.challenge) },
  })
}
