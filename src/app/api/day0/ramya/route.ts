/**
 * /api/day0/ramya — the Day 0 learning-intelligence endpoint.
 *
 *   GET                 segment states for the signed-in participant
 *   GET ?report=1       the complete Day 0 performance report
 *   POST { action }
 *     'playback'  Monitor: player heartbeat (spans of real playback + player events)
 *     'activity'  Monitor: notes / revision activity
 *     'start'     Evaluator: open an attempt (new paper, options reshuffled)
 *     'submit'    Evaluator + Mentor: grade, store immutably, return feedback
 *
 * Nothing here calls an AI model. Grading and feedback are deterministic and
 * computed on the server from stored rows; the browser never receives an
 * answer key for a question it can still be asked.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { rateLimit } from '@/src/lib/rate-limit'
import {
  creditHeartbeat, completionPct, drawPaper, paperDeadlineMs, paperSizeFor, paperSeconds, segmentStatus, SUBMIT_GRACE_S, toStudentQuestion,
  type ProgressRow, type SegAttemptRow,
} from '@/src/lib/day0/ramya'
import {
  attemptView, monitorView, buildRamyaReport, buildRewards, buildSegmentViews, buildSegReview, DAY0_GROUP, ensureProgress, expireOpenAttempts, finalizeAttempt, groupOfSegment, loadPool, loadProgress, loadRetryGate, loadSegAttempts, loadSegments,
} from '@/src/lib/day0/ramya-server'
import { day0Db, json, logDay0Event as logEvent, requireParticipant } from '@/src/lib/day0/server'
import { recordLessonResult, requireLesson } from '@/src/lib/tournament/lesson'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const ctx = await requireParticipant(request)
  if (ctx instanceof NextResponse) return ctx
  const { user, config } = ctx
  await expireOpenAttempts(user.id)
  if (request.nextUrl.searchParams.get('report')) {
    const report = await buildRamyaReport(user.id, config)
    if (report.ready && !ctx.participant.report_viewed_at) {
      await day0Db().from('day0_participants').update({ report_viewed_at: new Date().toISOString() }).eq('user_id', user.id)
      await logEvent('report_viewed', { userId: user.id })
    }
    return json({ ...report, student: ctx.participant.name, rewards: await buildRewards(user.id, config) })
  }
  const [segs, rewards] = await Promise.all([buildSegmentViews(user.id, config), buildRewards(user.id, config)])
  return json({ minWatchPct: config.segmentMinWatchPct, segments: segs, rewards })
}

const ACTIVITY_KINDS = ['notes_open', 'notes_close', 'concept_notes', 'revisit_video', 'feedback_view'] as const
const PLAYER_EVENTS = ['play', 'pause', 'seek', 'rate', 'ended', 'hidden', 'visible'] as const
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null)

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const action = body.action
  // The segment decides whose rules apply: the Day 0 demo, or a tournament lesson (its group is the topic code).
  const group = typeof body.segment === 'string' ? await groupOfSegment(body.segment) : null
  if (!group) return json({ error: 'Unknown segment' }, 400)
  const day0 = group === DAY0_GROUP
  const ctx = day0 ? await requireParticipant(request) : await requireLesson(request, group)
  if (ctx instanceof NextResponse) return ctx
  const { user, config } = ctx
  // Day 0 funnel events are not written for tournament lessons.
  const logDay0Event: typeof logEvent = async (...a) => { if (day0) await logEvent(...a) }

  const limiter = await rateLimit(`day0-ramya:${action === 'playback' ? 'pb' : 'x'}:${user.id}`, { limit: action === 'playback' ? 300 : 80, window: '10 m' })
  if (!limiter.success) return json({ error: 'Too many requests. Please wait a moment.' }, 429)

  const segments = await loadSegments(group)
  const seg = segments.find((s) => s.key === body.segment)
  if (!seg) return json({ error: 'Unknown segment' }, 400)
  const db = day0Db()
  const nowMs = Date.now(), now = new Date(nowMs).toISOString()

  // A segment is reachable only when every earlier one is mastered.
  const progressAll = await loadProgress(user.id)
  const unlocked = segments.filter((s) => s.position < seg.position).every((s) => !!progressAll.get(s.key)?.mastered_at)
  if (!unlocked) return json({ error: 'Master the previous segment to unlock this one.' }, 409)

  // ── Monitor: playback ─────────────────────────────────────────────────────
  if (action === 'playback') {
    const p = await ensureProgress(user.id, seg.key)
    const range = { startS: seg.video_start_s, endS: seg.video_end_s }
    const segAttempts = (await loadSegAttempts(user.id)).filter((a) => a.segment_key === seg.key)
    const beat = async (row: ProgressRow) => {
      const done = completionPct(row.buckets, range.startS, range.endS)
      return json({
        ok: true, completionPct: done, verifiedSeconds: Math.round(row.foreground_s), backgroundSeconds: Math.round(row.background_s),
        assessmentOpen: done >= config.segmentMinWatchPct, monitor: monitorView(seg, row),
        retry: row.mastered_at ? null : await loadRetryGate(user.id, seg, segAttempts.filter((a) => a.submitted_at)),
      })
    }
    // Nothing is credited while a paper is open: the class cannot be played alongside the questions.
    if (segAttempts.some((a) => !a.submitted_at)) return beat(p)
    const session = typeof body.session === 'string' ? body.session.slice(0, 40) : null
    // One playing session per account. If another page of this account has been playing in the last
    // 45 seconds and it started after this one, this one is stopped and earns nothing: the newest wins.
    if (session) {
      const first = async (sid: string) => (await db.from('day0_playback_events').select('id').eq('user_id', user.id).eq('session_id', sid).order('id', { ascending: true }).limit(1).maybeSingle()).data as { id: number } | null
      const { data: other } = await db.from('day0_playback_events').select('session_id').eq('user_id', user.id).eq('type', 'span').neq('session_id', session)
        .gt('created_at', new Date(nowMs - 45_000).toISOString()).order('id', { ascending: false }).limit(1).maybeSingle()
      const otherId = (other as { session_id: string | null } | null)?.session_id
      if (otherId) {
        const [mine, theirs] = await Promise.all([first(session), first(otherId)])
        if (mine && theirs && mine.id < theirs.id) return json({ error: 'This account started playing on another device or tab, so playback has stopped here. Reload this page to continue here.', displaced: true }, 409)
      }
    }
    const credit = creditHeartbeat(p, body.spans, nowMs, range)
    let endedSeen = false
    const events = (Array.isArray(body.events) ? body.events.slice(0, 40) : [])
      .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object' && (PLAYER_EVENTS as readonly unknown[]).includes((e as Record<string, unknown>).type))
      // at most one "ended" per heartbeat, whatever the page sends
      .filter((e) => (e.type !== 'ended' ? true : endedSeen ? false : (endedSeen = true)))
    const pauses = events.filter((e) => e.type === 'pause').length
    const plays = events.filter((e) => e.type === 'play').length
    const seeks = events.filter((e) => e.type === 'seek')
    const backSeeks = seeks.filter((e) => typeof e.from === 'number' && typeof e.to === 'number' && e.to < e.from - 1).length
    const firstPlay = !p.first_play_at && (plays > 0 || credit.spans.length > 0)

    const rows = [
      ...credit.spans.map((s) => ({ user_id: user.id, segment_key: seg.key, session_id: session, type: 'span', pos_from: num(s.from), pos_to: num(s.to), rate: s.rate, visible: s.visible, credited_s: s.credited })),
      ...events.map((e) => ({ user_id: user.id, segment_key: seg.key, session_id: session, type: e.type as string, pos_from: num(e.from), pos_to: num(e.to), rate: num(e.rate), visible: null, credited_s: null })),
    ]

    const pct = completionPct(credit.buckets, range.startS, range.endS)
    const completedNow = !p.video_completed_at && pct >= config.segmentMinWatchPct
    const pos = num(body.position)
    const upd = db.from('day0_segment_progress').update({
      first_play_at: p.first_play_at ?? (firstPlay ? now : null),
      last_ping_at: now,
      last_position_s: pos !== null ? Math.min(range.endS, Math.max(range.startS, pos)) : p.last_position_s,
      foreground_s: Math.round((p.foreground_s + credit.foreground) * 100) / 100,
      background_s: Math.round((p.background_s + credit.background) * 100) / 100,
      paused_s: Math.round((p.paused_s + credit.paused) * 100) / 100,
      buckets: credit.buckets, rate_seconds: credit.rateSeconds,
      pause_count: p.pause_count + pauses,
      // The first play starts the segment; every later play is a resume.
      resume_count: p.resume_count + Math.max(0, plays - (p.first_play_at ? 0 : Math.min(1, plays))),
      seek_count: p.seek_count + seeks.length,
      replay_count: p.replay_count + backSeeks,
      completion_pct: pct,
      video_completed_at: p.video_completed_at ?? (completedNow ? now : null),
      updated_at: now,
    }).eq('user_id', user.id).eq('segment_key', seg.key)
    // One heartbeat at a time: the row is taken only if nobody else has moved last_ping_at since it was read.
    // A second tab or a parallel script loses the race and gets no credit for the same real seconds.
    const { data: won } = await (p.last_ping_at ? upd.eq('last_ping_at', p.last_ping_at) : upd.is('last_ping_at', null)).select('segment_key')
    if (!won || won.length === 0) return beat(await ensureProgress(user.id, seg.key))
    if (rows.length > 0) await db.from('day0_playback_events').insert(rows)

    if (firstPlay && seg.position === 1) await logDay0Event('class_started', { userId: user.id })
    if (completedNow && seg.position === segments.length) await logDay0Event('class_completed', { userId: user.id })
    return beat(await ensureProgress(user.id, seg.key))
  }

  // ── Monitor: notes and revision activity ──────────────────────────────────
  if (action === 'activity') {
    const kind = (ACTIVITY_KINDS as readonly unknown[]).includes(body.kind) ? (body.kind as (typeof ACTIVITY_KINDS)[number]) : null
    if (!kind) return json({ error: 'Invalid request' }, 400)
    const concept = typeof body.concept === 'string' && seg.concepts.some((c) => c.key === body.concept) ? body.concept : null
    const p = await ensureProgress(user.id, seg.key)
    let seconds: number | null = null
    const patch: Record<string, unknown> = { updated_at: now }
    if (kind === 'notes_open') {
      patch.notes_open_count = p.notes_open_count + 1
      patch.notes_first_at = p.notes_first_at ?? now
      if (![...progressAll.values()].some((x) => x.notes_first_at)) await logDay0Event('materials_opened', { userId: user.id })
    } else if (kind === 'notes_close') {
      // Reading time = time since the matching open, as measured by the server.
      const { data: lastOpen } = await db.from('day0_activity').select('created_at, kind').eq('user_id', user.id).eq('segment_key', seg.key)
        .in('kind', ['notes_open', 'notes_close']).order('id', { ascending: false }).limit(1).maybeSingle()
      if (lastOpen?.kind === 'notes_open') {
        seconds = Math.min(3600, Math.max(0, Math.round((nowMs - Date.parse(lastOpen.created_at)) / 1000)))
        patch.notes_seconds = p.notes_seconds + seconds
      }
    } else if (kind === 'concept_notes' || kind === 'revisit_video') {
      patch.revision_count = p.revision_count + 1
    }
    await db.from('day0_activity').insert({ user_id: user.id, segment_key: seg.key, kind, concept_key: concept, seconds })
    await db.from('day0_segment_progress').update(patch).eq('user_id', user.id).eq('segment_key', seg.key)
    return json({ ok: true })
  }

  if (action !== 'start' && action !== 'submit') return json({ error: 'Invalid request' }, 400)

  // ── Evaluator ─────────────────────────────────────────────────────────────
  await expireOpenAttempts(user.id)
  const [pool, allAttempts] = await Promise.all([loadPool(seg.key), loadSegAttempts(user.id)])
  const mine = allAttempts.filter((a) => a.segment_key === seg.key)
  const submitted = mine.filter((a) => a.submitted_at)
  const open = mine.find((a) => !a.submitted_at)
  const p = await ensureProgress(user.id, seg.key)
  const byId = new Map(pool.map((q) => [q.id, q]))
  const paper = (a: SegAttemptRow) => json({
    submitted: false, segment: seg.key, attemptId: a.id, attemptNo: a.attempt_no, startedAt: a.started_at,
    limitSeconds: paperSeconds(a.question_ids.length),
    secondsLeft: Math.max(0, Math.round((paperDeadlineMs(a.started_at, a.question_ids.length) - Date.now()) / 1000)),
    questions: a.question_ids.map((id) => byId.get(id)).filter((q): q is NonNullable<typeof q> => !!q).map((q) => toStudentQuestion(q, a.id)),
  })
  const result = async (a: SegAttemptRow, history: SegAttemptRow[]) => json({
    rewards: await buildRewards(user.id, config, group),
    submitted: true, segment: seg.key, attempt: attemptView(a), mastered: a.correct === a.total,
    firstAttempt: attemptView(history[0] ?? a), attempts: history.map(attemptView),
    feedback: a.feedback, review: buildSegReview(a, pool, seg, a.correct === a.total || !!p.mastered_at),
    retry: a.correct === a.total || p.mastered_at ? null : await loadRetryGate(user.id, seg, history),
  })

  if (action === 'start') {
    if (open) return paper(open)
    if (p.mastered_at) return json({ error: 'You have already mastered this segment.' }, 409)
    const status = segmentStatus(true, { completion_pct: completionPct(p.buckets, seg.video_start_s, seg.video_end_s), mastered_at: null }, submitted.length, config.segmentMinWatchPct)
    if (status === 'watch') return json({ error: `Watch at least ${config.segmentMinWatchPct}% of this segment to open its assessment.` }, 409)
    if (submitted.length > 0) {
      const gate = await loadRetryGate(user.id, seg, submitted)
      if (gate && !gate.ready) {
        const todo = gate.needs.filter((n) => !n.done).map((n) => `${n.label} (“${n.title}”)`).join(', ')
        return json({ error: `The retry opens after you re-watch the parts you missed: ${todo}.`, retry: gate }, 409)
      }
    }
    const id = randomUUID()
    const seen = new Set(mine.flatMap((a) => a.question_ids))
    const segPool = pool.filter((q) => q.segment_key === seg.key)
    const size = paperSizeFor(seg.concepts.map((c) => segPool.filter((q) => q.concept_key === c.key).length), seg.video_end_s - seg.video_start_s, config.segmentQuestionsPerConcept)
    const ids = drawPaper(segPool, seg.concepts, seen, id, config.segmentQuestionsPerConcept, size)
    if (ids.length === 0) return json({ error: 'No approved questions are available for this segment yet.' }, 409)
    const { data: created, error } = await db.from('day0_segment_attempts')
      .insert({ id, user_id: user.id, segment_key: seg.key, attempt_no: submitted.length + 1, question_ids: ids }).select('*').maybeSingle()
    if (error || !created) {
      // Two tabs started at once: the unique index let one through — use that one.
      const { data: existing } = await db.from('day0_segment_attempts').select('*').eq('user_id', user.id).eq('segment_key', seg.key).is('submitted_at', null).maybeSingle()
      if (!existing) return json({ error: 'Could not start the assessment. Please try again.' }, 500)
      return paper(existing as SegAttemptRow)
    }
    if (allAttempts.length === 0) await logDay0Event('mcq_started', { userId: user.id })
    return paper(created as SegAttemptRow)
  }

  // submit
  if (!open) {
    const last = submitted[submitted.length - 1]
    if (last && (!body.attemptId || body.attemptId === last.id)) return result(last, submitted) // double submit → stored result
    return json({ error: 'No assessment is in progress.' }, 409)
  }
  if (body.attemptId && body.attemptId !== open.id) return json({ error: 'This paper is no longer current. Reload the page.' }, 409)

  // A paper handed in after its time is stored with no answers. The page submits by itself at zero.
  const timedOut = nowMs > paperDeadlineMs(open.started_at, open.question_ids.length) + SUBMIT_GRACE_S * 1000
  const leftPage = typeof body.leftPage === 'number' && body.leftPage > 0 ? Math.min(99, Math.round(body.leftPage)) : 0
  const saved = await finalizeAttempt({
    userId: user.id, seg, segments, pool, mine, open,
    answers: timedOut ? {} : body.answers, responseMs: timedOut ? {} : body.responseMs, nowMs, timedOut, leftPage,
  })
  if (saved.correct === saved.total && !p.mastered_at) p.mastered_at = now
  if (!day0) await recordLessonResult(user.id, group, nowMs)
  return result(saved, [...submitted, saved])
}
