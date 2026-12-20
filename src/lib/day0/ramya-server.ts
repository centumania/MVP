/**
 * Nila — server-only data access and assembly. Pure rules live in ./ramya.ts.
 * Every number returned from here is read or computed from persisted rows.
 * Never import this file from a Client Component.
 */
import type { Day0Config } from './config'
import { resolvePlaybackUrl } from '@/src/lib/video-links'
import { day0Db, logDay0Event } from './server'
import {
  buildFeedback, clock, completionPct, coveredInRange, evaluate, paperDeadlineMs, paperSeconds, paperSizeFor, replayedRanges, repeatedlyMissed, retryNeeds, segmentStatus,
  SUBMIT_GRACE_S, unwatchedRanges, watchedUntil,
  type RetryNeed, type Feedback, type ProgressRow, type SegAttemptRow, type SegmentRow, type SegQuestion, type SegmentStatus,
} from './ramya'
import { climbState, rankXpBoard, scoreStudent, starsFor, type RewardSegment, type XpBoardEntry } from './rewards'

const Q_COLS = 'id, concept_key, segment_key, qtype, question_text, option_a, option_b, option_c, option_d, correct_option, explanation, exam_label'
export type PoolQuestion = SegQuestion & { segment_key: string }

/** The Day 0 demo's group. A tournament lesson's group is its topic code (e.g. POL-01). */
export const DAY0_GROUP = 'day0'

/** The segments of one lesson group, in order. Pass null for every group. */
export async function loadSegments(group: string | null = DAY0_GROUP): Promise<SegmentRow[]> {
  const q = day0Db().from('day0_segments').select('*')
  const { data } = await (group === null ? q : q.eq('lesson_group', group)).order('position')
  return (data ?? []) as SegmentRow[]
}

/** The group a segment belongs to, or null when there is no such segment. */
export async function groupOfSegment(segmentKey: string): Promise<string | null> {
  const { data } = await day0Db().from('day0_segments').select('lesson_group').eq('key', segmentKey).maybeSingle()
  return (data as { lesson_group?: string } | null)?.lesson_group ?? null
}

/** Approved questions mapped to a segment concept. */
export async function loadPool(segmentKey?: string, group: string = DAY0_GROUP): Promise<PoolQuestion[]> {
  const base = () => day0Db().from('day0_questions').select(Q_COLS).eq('is_approved', true).not('concept_key', 'is', null)
  if (segmentKey) return ((await base().eq('segment_key', segmentKey)).data ?? []) as PoolQuestion[]
  const keys = (await loadSegments(group)).map((s) => s.key)
  if (keys.length === 0) return []
  return ((await base().in('segment_key', keys).limit(5000)).data ?? []) as PoolQuestion[]
}

export async function loadProgress(userId: string): Promise<Map<string, ProgressRow>> {
  const { data } = await day0Db().from('day0_segment_progress').select('*').eq('user_id', userId)
  return new Map(((data ?? []) as ProgressRow[]).map((p) => [p.segment_key, numeric(p)]))
}
/** numeric columns arrive as strings from PostgREST. */
function numeric(p: ProgressRow): ProgressRow {
  return {
    ...p, foreground_s: Number(p.foreground_s), background_s: Number(p.background_s), paused_s: Number(p.paused_s),
    last_position_s: p.last_position_s === null ? null : Number(p.last_position_s),
    buckets: Array.isArray(p.buckets) ? p.buckets.map(Number) : [],
  }
}

/** Get-or-create the Monitor roll-up row for a student and segment. */
export async function ensureProgress(userId: string, segmentKey: string): Promise<ProgressRow> {
  const db = day0Db()
  const { data } = await db.from('day0_segment_progress').select('*').eq('user_id', userId).eq('segment_key', segmentKey).maybeSingle()
  if (data) return numeric(data as ProgressRow)
  await db.from('day0_segment_progress').upsert({ user_id: userId, segment_key: segmentKey }, { onConflict: 'user_id,segment_key', ignoreDuplicates: true })
  const { data: made } = await db.from('day0_segment_progress').select('*').eq('user_id', userId).eq('segment_key', segmentKey).single()
  return numeric(made as ProgressRow)
}

export async function loadSegAttempts(userId: string): Promise<SegAttemptRow[]> {
  const { data } = await day0Db().from('day0_segment_attempts').select('*').eq('user_id', userId).order('attempt_no')
  return (data ?? []) as SegAttemptRow[]
}

export interface SegmentView {
  key: string; position: number; title: string; summary: string
  videoUrl: string; startS: number; endS: number; pdfUrl: string
  concepts: SegmentRow['concepts']; notes: SegmentRow['notes']
  status: SegmentStatus; poolSize: number; paperSize: number
  monitor: ReturnType<typeof monitorView>
  attempts: ReturnType<typeof attemptView>[]
  openAttempt: boolean
  latestFeedback: Feedback | null
  /** After a failed attempt: what must be re-watched before the retry opens. null when no retry is pending. */
  retry: RetryGate | null
  paperSeconds: number
}

export interface RetryGate { ready: boolean; needs: RetryNeed[] }
/** The retry gate for a segment, from the Monitor's own span records since the last submitted attempt. */
export async function loadRetryGate(userId: string, seg: SegmentRow, submitted: SegAttemptRow[]): Promise<RetryGate | null> {
  const prev = submitted[submitted.length - 1]
  if (!prev?.submitted_at || (prev.total !== null && prev.correct === prev.total)) return null
  const wrong = prev.wrong_concepts ?? []
  if (wrong.length === 0) return { ready: true, needs: [] }
  const { data } = await day0Db().from('day0_playback_events').select('pos_from, pos_to, visible')
    .eq('user_id', userId).eq('segment_key', seg.key).eq('type', 'span').gt('created_at', prev.submitted_at).limit(5000)
  const needs = retryNeeds(seg.concepts, wrong, (data ?? []) as Parameters<typeof retryNeeds>[2])
  return { ready: needs.every((n) => n.done), needs }
}

/**
 * Grade an open attempt and store it, exactly once. Used by a normal submit and
 * by the clock: a paper whose time has run out is stored with no answers.
 */
export async function finalizeAttempt(x: {
  userId: string; seg: SegmentRow; segments: SegmentRow[]; pool: PoolQuestion[]; mine: SegAttemptRow[]; open: SegAttemptRow
  answers: unknown; responseMs: unknown; nowMs: number; timedOut: boolean; leftPage: number
}): Promise<SegAttemptRow> {
  const db = day0Db(), now = new Date(x.nowMs).toISOString()
  const { seg, pool, open, userId } = x
  const byId = new Map(pool.map((q) => [q.id, q]))
  const submitted = x.mine.filter((a) => a.submitted_at)
  const ev = evaluate(open.question_ids, pool, x.answers, x.responseMs, x.nowMs - Date.parse(open.started_at))
  const prev = submitted[submitted.length - 1]
  const paperConcepts = [...new Set(open.question_ids.map((id) => byId.get(id)?.concept_key).filter((k): k is string => !!k))]
  const seenAfter = new Set(x.mine.flatMap((a) => a.question_ids))
  const unseenByConcept: Record<string, number> = {}
  for (const c of seg.concepts) unseenByConcept[c.key] = pool.filter((q) => q.concept_key === c.key && !seenAfter.has(q.id)).length

  // Did the student act on the previous feedback? Read it from the Monitor's own records.
  const sincePrevious: Record<string, { rewatchedS: number; openedNotes: boolean }> = {}
  if (prev?.submitted_at && (prev.wrong_concepts ?? []).length > 0) {
    const [{ data: spans }, { data: acts }] = await Promise.all([
      db.from('day0_playback_events').select('pos_from, pos_to, visible').eq('user_id', userId).eq('segment_key', seg.key).eq('type', 'span').gt('created_at', prev.submitted_at).limit(5000),
      db.from('day0_activity').select('kind, concept_key').eq('user_id', userId).eq('segment_key', seg.key).gt('created_at', prev.submitted_at),
    ])
    for (const k of prev.wrong_concepts ?? []) {
      const c = seg.concepts.find((q) => q.key === k)
      sincePrevious[k] = {
        rewatchedS: c ? coveredInRange((spans ?? []) as Parameters<typeof coveredInRange>[0], c.revisit.startS, c.revisit.endS) : 0,
        openedNotes: (acts ?? []).some((a) => a.kind === 'notes_open' || (a.kind === 'concept_notes' && a.concept_key === k)),
      }
    }
  }
  const feedback = buildFeedback({
    segment: seg, attemptNo: open.attempt_no, evaluation: ev, paperConcepts,
    previous: submitted.map((a) => ({ attempt_no: a.attempt_no, accuracy_pct: a.accuracy_pct, wrong_concepts: a.wrong_concepts })),
    unseenByConcept, sincePrevious, timedOut: x.timedOut, leftPage: x.leftPage,
  })

  // Guarded by submitted_at IS NULL, and a database trigger rejects any later
  // change — so an attempt (the first one above all) is written exactly once.
  const { data: saved } = await db.from('day0_segment_attempts').update({
    submitted_at: now, answers: ev.answers, response_ms: ev.responseMs, correct: ev.correct, total: ev.total,
    accuracy_pct: ev.accuracyPct, avg_response_ms: ev.avgResponseMs, wrong_concepts: ev.wrongConcepts, feedback,
  }).eq('id', open.id).is('submitted_at', null).select('*').maybeSingle()
  if (!saved) {
    const { data: existing } = await db.from('day0_segment_attempts').select('*').eq('id', open.id).single()
    return existing as SegAttemptRow
  }
  if (ev.mastered) {
    const { data: first } = await db.from('day0_segment_progress').update({ mastered_at: now, updated_at: now })
      .eq('user_id', userId).eq('segment_key', seg.key).is('mastered_at', null).select('segment_key')
    if (first && first.length > 0) {
      const progress = await loadProgress(userId)
      if ((seg as SegmentRow & { lesson_group?: string }).lesson_group === DAY0_GROUP && x.segments.every((s) => !!progress.get(s.key)?.mastered_at)) await logDay0Event('assessment_completed', { userId })
    }
  }
  return saved as SegAttemptRow
}

/** Close every paper whose time ran out without a submission. Run before anything reads attempts. */
export async function expireOpenAttempts(userId: string): Promise<void> {
  const attempts = await loadSegAttempts(userId)
  const nowMs = Date.now()
  const stale = attempts.filter((a) => !a.submitted_at && nowMs > paperDeadlineMs(a.started_at, a.question_ids.length) + SUBMIT_GRACE_S * 1000)
  if (stale.length === 0) return
  const segments = await loadSegments(null)
  for (const open of stale) {
    const seg = segments.find((s) => s.key === open.segment_key)
    if (!seg) continue
    await finalizeAttempt({
      userId, seg, segments: segments.filter((s) => (s as SegmentRow & { lesson_group?: string }).lesson_group === (seg as SegmentRow & { lesson_group?: string }).lesson_group), pool: await loadPool(seg.key), mine: attempts.filter((a) => a.segment_key === seg.key), open,
      answers: {}, responseMs: {}, nowMs, timedOut: true, leftPage: 0,
    })
  }
}

export function monitorView(seg: SegmentRow, p: ProgressRow | undefined) {
  const buckets = p?.buckets ?? []
  return {
    firstPlayAt: p?.first_play_at ?? null,
    segmentSeconds: seg.video_end_s - seg.video_start_s,
    verifiedSeconds: Math.round(p?.foreground_s ?? 0),
    backgroundSeconds: Math.round(p?.background_s ?? 0),
    pausedSeconds: Math.round(p?.paused_s ?? 0),
    completionPct: p ? completionPct(buckets, seg.video_start_s, seg.video_end_s) : 0,
    watchedUntilS: watchedUntil(buckets, seg.video_start_s, seg.video_end_s),
    missing: unwatchedRanges(buckets, seg.video_start_s, seg.video_end_s).map((r) => ({ ...r, label: `${clock(r.startS)}–${clock(r.endS)}` })),
    pauseCount: p?.pause_count ?? 0, resumeCount: p?.resume_count ?? 0, seekCount: p?.seek_count ?? 0,
    replayCount: p?.replay_count ?? 0,
    replayed: replayedRanges(buckets, seg.video_start_s, seg.video_end_s).map((r) => ({ ...r, label: `${clock(r.startS)}–${clock(r.endS)}` })),
    rates: Object.fromEntries(Object.entries(p?.rate_seconds ?? {}).filter(([k]) => !k.startsWith('_'))),
    lastPositionS: p?.last_position_s ?? null,
    notesOpenCount: p?.notes_open_count ?? 0, notesSeconds: p?.notes_seconds ?? 0, notesFirstAt: p?.notes_first_at ?? null,
    revisionCount: p?.revision_count ?? 0,
    masteredAt: p?.mastered_at ?? null,
  }
}

export function attemptView(a: SegAttemptRow) {
  return {
    no: a.attempt_no, startedAt: a.started_at, submittedAt: a.submitted_at,
    correct: a.correct ?? 0, total: a.total ?? a.question_ids.length, accuracyPct: a.accuracy_pct ?? 0,
    avgResponseMs: a.avg_response_ms ?? 0, wrongConcepts: a.wrong_concepts ?? [],
    durationS: a.submitted_at ? Math.round((Date.parse(a.submitted_at) - Date.parse(a.started_at)) / 1000) : null,
  }
}

/** Everything the Day 0 page needs about the day's segments for one student. */
export async function buildSegmentViews(userId: string, config: Day0Config, group: string = DAY0_GROUP): Promise<SegmentView[]> {
  await expireOpenAttempts(userId)
  const [segments, pool, progress, attempts] = await Promise.all([loadSegments(group), loadPool(undefined, group), loadProgress(userId), loadSegAttempts(userId)])
  const gates = new Map<string, RetryGate | null>()
  await Promise.all(segments.map(async (seg) => {
    if (progress.get(seg.key)?.mastered_at) return
    gates.set(seg.key, await loadRetryGate(userId, seg, attempts.filter((a) => a.segment_key === seg.key && a.submitted_at)))
  }))
  const links = new Map(await Promise.all(segments.map(async (seg) => [seg.key, await resolvePlaybackUrl(seg.video_url)] as const)))
  let prevMastered = true
  return segments.map((seg) => {
    const p = progress.get(seg.key)
    const mine = attempts.filter((a) => a.segment_key === seg.key)
    const submitted = mine.filter((a) => a.submitted_at)
    const segPool = pool.filter((q) => q.segment_key === seg.key)
    const monitor = monitorView(seg, p)
    const status = segmentStatus(prevMastered, p ? { completion_pct: monitor.completionPct, mastered_at: p.mastered_at } : null, submitted.length, config.segmentMinWatchPct)
    prevMastered = !!p?.mastered_at
    const paperSize = paperSizeFor(seg.concepts.map((c) => segPool.filter((q) => q.concept_key === c.key).length), seg.video_end_s - seg.video_start_s, config.segmentQuestionsPerConcept)
    return {
      key: seg.key, position: seg.position, title: seg.title, summary: seg.summary,
      videoUrl: status === 'locked' ? '' : (links.get(seg.key) ?? ''), startS: seg.video_start_s, endS: seg.video_end_s, pdfUrl: seg.pdf_url,
      concepts: seg.concepts, notes: status === 'locked' ? [] : seg.notes,
      status, poolSize: segPool.length, paperSize, monitor,
      attempts: submitted.map(attemptView), openAttempt: mine.some((a) => !a.submitted_at),
      latestFeedback: submitted.length > 0 ? submitted[submitted.length - 1].feedback : null,
      retry: gates.get(seg.key) ?? null, paperSeconds: paperSeconds(paperSize),
    }
  })
}

export interface ReviewRow {
  id: string; label: string; q: string; conceptKey: string | null; conceptTitle: string
  chosen: string | null; isCorrect: boolean; responseMs: number
  /** Present only when the key may be shown (question answered correctly, or segment mastered). */
  answer?: string; explanation?: string
}

/**
 * Per-question review of a submitted attempt. The correct option and the
 * explanation of a question the student got wrong are withheld until the
 * segment is mastered, because the same question can come back in a retry.
 */
export function buildSegReview(a: SegAttemptRow, questions: SegQuestion[], seg: SegmentRow, revealAll: boolean): ReviewRow[] {
  if (!a.submitted_at) return []
  const byId = new Map(questions.map((q) => [q.id, q]))
  const title = new Map(seg.concepts.map((c) => [c.key, c.title]))
  const rows: ReviewRow[] = []
  for (const id of a.question_ids) {
    const q = byId.get(id)
    if (!q) continue
    const opts = [q.option_a, q.option_b, q.option_c, q.option_d]
    const chosen = a.answers?.[id] ?? null
    const isCorrect = chosen === q.correct_option
    rows.push({
      id, label: q.exam_label ?? 'Practice question', q: q.question_text, conceptKey: q.concept_key,
      conceptTitle: (q.concept_key && title.get(q.concept_key)) || '', chosen: chosen === null ? null : opts[chosen],
      isCorrect, responseMs: a.response_ms?.[id] ?? 0,
      ...(isCorrect || revealAll ? { answer: opts[q.correct_option], explanation: q.explanation } : {}),
    })
  }
  return rows
}

/** The complete Day 0 performance report, built only from stored records. */
export async function buildRamyaReport(userId: string, config: Day0Config) {
  const [segments, pool, progress, attempts] = await Promise.all([loadSegments(), loadPool(), loadProgress(userId), loadSegAttempts(userId)])
  const submittedAll = attempts.filter((a) => a.submitted_at)

  const segs = segments.map((seg) => {
    const p = progress.get(seg.key)
    const mine = submittedAll.filter((a) => a.segment_key === seg.key)
    const first = mine[0], last = mine[mine.length - 1]
    const mastered = !!p?.mastered_at
    const title = new Map(seg.concepts.map((c) => [c.key, c.title]))
    const questions = pool.filter((q) => q.segment_key === seg.key)
    const follow = mine.flatMap((a) => (a.feedback?.followUp ?? []).map((f) => ({ ...f, attemptNo: a.attempt_no })))
    return {
      key: seg.key, position: seg.position, title: seg.title, mastered, masteredAt: p?.mastered_at ?? null,
      monitor: monitorView(seg, p),
      attempts: mine.map((a) => ({ ...attemptView(a), wrongConceptTitles: (a.wrong_concepts ?? []).map((k) => title.get(k) ?? k), review: buildSegReview(a, questions, seg, mastered) })),
      firstAttempt: first ? { correct: first.correct ?? 0, total: first.total ?? 0, accuracyPct: first.accuracy_pct ?? 0, avgResponseMs: first.avg_response_ms ?? 0 } : null,
      attemptsToMastery: mastered ? mine.find((a) => a.correct === a.total)?.attempt_no ?? null : null,
      improvementPts: first && last && mine.length > 1 ? (last.accuracy_pct ?? 0) - (first.accuracy_pct ?? 0) : null,
      repeatedlyMissed: Object.entries(repeatedlyMissed(mine)).map(([k, times]) => ({ conceptKey: k, title: title.get(k) ?? k, times })),
      followUp: follow,
    }
  })

  const firsts = segs.map((s) => s.firstAttempt).filter((f): f is NonNullable<typeof f> => !!f)
  const fc = firsts.reduce((n, f) => n + f.correct, 0), ft = firsts.reduce((n, f) => n + f.total, 0)
  const answered = submittedAll.reduce((n, a) => n + (a.total ?? 0), 0)
  const msTotal = submittedAll.reduce((n, a) => n + (a.avg_response_ms ?? 0) * (a.total ?? 0), 0)
  const follow = segs.flatMap((s) => s.followUp)
  return {
    ready: submittedAll.length > 0,
    complete: segs.length > 0 && segs.every((s) => s.mastered),
    lessonCode: segments[0]?.lesson_code ?? '',
    topic: { subject: config.subject, chapter: config.chapter, topic: config.topic },
    minWatchPct: config.segmentMinWatchPct,
    totals: {
      segments: segs.length, mastered: segs.filter((s) => s.mastered).length,
      firstAttemptCorrect: fc, firstAttemptTotal: ft, firstAttemptAccuracyPct: ft > 0 ? Math.round((fc / ft) * 100) : null,
      attempts: submittedAll.length, retries: submittedAll.filter((a) => a.attempt_no > 1).length,
      questionsAnswered: answered, avgResponseMs: answered > 0 ? Math.round(msTotal / answered) : null,
      verifiedWatchSeconds: segs.reduce((n, s) => n + s.monitor.verifiedSeconds, 0),
      backgroundSeconds: segs.reduce((n, s) => n + s.monitor.backgroundSeconds, 0),
      segmentSeconds: segs.reduce((n, s) => n + s.monitor.segmentSeconds, 0),
      notesOpens: segs.reduce((n, s) => n + s.monitor.notesOpenCount, 0),
      notesSeconds: segs.reduce((n, s) => n + s.monitor.notesSeconds, 0),
      revisions: segs.reduce((n, s) => n + s.monitor.revisionCount, 0),
      recommendations: follow.length, recommendationsFollowed: follow.filter((f) => f.followed).length,
      improvedAfterFollowing: follow.filter((f) => f.followed && f.improved).length,
    },
    segments: segs,
  }
}
export type RamyaReport = Awaited<ReturnType<typeof buildRamyaReport>>

// ── Rewards: XP, badges, streak and the Day 0 leaderboard ───────────────────
const BOARD_TOP = 10

function rewardSegments(segments: SegmentRow[], pool: PoolQuestion[], config: Day0Config): RewardSegment[] {
  return segments.map((seg) => ({
    seg,
    paperSize: paperSizeFor(seg.concepts.map((c) => pool.filter((q) => q.segment_key === seg.key && q.concept_key === c.key).length), seg.video_end_s - seg.video_start_s, config.segmentQuestionsPerConcept),
  }))
}

/**
 * The student's XP, badges and streak, and their place among the real Day 0
 * participants. Everything is recomputed from stored rows on each request —
 * no XP total is kept anywhere that could drift from the records.
 */
export async function buildRewards(userId: string, config: Day0Config, group: string = DAY0_GROUP) {
  const db = day0Db()
  const [segments, pool, { data: progRows }, { data: attRows }] = await Promise.all([
    loadSegments(group), loadPool(undefined, group),
    db.from('day0_segment_progress').select('*').limit(20000),
    db.from('day0_segment_attempts').select('*').not('submitted_at', 'is', null).order('attempt_no').limit(20000),
  ])
  const rs = rewardSegments(segments, pool, config)
  const progress = new Map<string, Map<string, ProgressRow>>()
  for (const p of (progRows ?? []) as ProgressRow[]) {
    if (!progress.has(p.user_id)) progress.set(p.user_id, new Map())
    progress.get(p.user_id)!.set(p.segment_key, numeric(p))
  }
  const attempts = new Map<string, SegAttemptRow[]>()
  for (const a of (attRows ?? []) as SegAttemptRow[]) {
    if (!attempts.has(a.user_id)) attempts.set(a.user_id, [])
    attempts.get(a.user_id)!.push(a)
  }
  const score = (id: string) => scoreStudent(rs, progress.get(id) ?? new Map(), attempts.get(id) ?? [], config.segmentMinWatchPct)
  const me = score(userId)

  let board: { visible: false } | { visible: true; participants: number; early: boolean; minParticipants: number; top: XpBoardEntry[]; me: XpBoardEntry | null } = { visible: false }
  if (config.leaderboardVisible) {
    const ids = [...attempts.keys()]
    const { data: people } = ids.length ? await db.from('day0_participants').select('user_id, name').in('user_id', ids) : { data: [] }
    const names = new Map(((people ?? []) as { user_id: string; name: string }[]).map((p) => [p.user_id, p.name]))
    // only enrolled Day 0 participants are listed
    const ranked = rankXpBoard(ids.filter((id) => names.has(id)).map((id) => ({ userId: id, name: names.get(id), r: id === userId ? me : score(id) })), userId)
    board = {
      visible: true, participants: ranked.length, early: ranked.length < config.leaderboardMinParticipants,
      minParticipants: config.leaderboardMinParticipants, top: ranked.slice(0, BOARD_TOP), me: ranked.find((r) => r.isMe) ?? null,
    }
  }
  // Stars per level (from the attempt that cleared it) and the game-rank climb.
  const mine = attempts.get(userId) ?? [], myProg = progress.get(userId) ?? new Map<string, ProgressRow>()
  const stars: Record<string, number> = {}
  for (const seg of segments) {
    const cleared = !!myProg.get(seg.key)?.mastered_at
    stars[seg.key] = starsFor(cleared ? mine.find((a) => a.segment_key === seg.key && a.correct === a.total)?.attempt_no ?? null : null)
  }
  const climb = climbState(config.climbApplicants, config.climbDays, segments.map((s) => stars[s.key] ?? 0))
  return { xp: me.xp, maxXp: me.maxXp, segments: me.segments, badges: me.badges, streakDays: me.streakDays, board, stars, climb, trialDays: config.trialDays, closesAt: config.cohortClosesAt }
}
export type RewardsView = Awaited<ReturnType<typeof buildRewards>>
