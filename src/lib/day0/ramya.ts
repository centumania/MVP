/**
 * Nila — Day 0 learning intelligence. Pure logic only (no I/O), unit-tested.
 *
 *   Monitor   — turns player heartbeats into server-credited playback
 *   Evaluator — grades an attempt, keeps first attempt and retries separate
 *   Mentor    — rule-based feedback built from the segment's own content
 *
 * No AI model is called anywhere in Nila: every sentence is a template filled
 * from persisted records and the segment's verified content.
 */

// ── Content shapes (day0_segments) ──────────────────────────────────────────
export interface Concept {
  key: string
  title: string
  revisit: { startS: number; endS: number }
  noteSheet: string
}
export interface SegmentRow {
  key: string; position: number; lesson_code: string; title: string; summary: string
  video_url: string; video_start_s: number; video_end_s: number; pdf_url: string
  concepts: Concept[]; notes: Array<{ name: string; html: string }>
}

// ── Monitor ─────────────────────────────────────────────────────────────────
export const BUCKET_S = 5
export const MAX_PING_GAP_S = 20   // wall time one heartbeat may account for
/**
 * A heartbeat that reaches the server late leaves real time unused, and the next one then
 * looks too fast. Up to this many seconds of that unused time carry over, so a slow network
 * does not leave unverified holes in a class that was played in full. It is capped, so a
 * long pause buys nothing more than these few seconds.
 */
export const SLACK_CAP_S = 4
export const SLACK_KEY = '_slack'
export const MIN_RATE = 0.5
export const MAX_RATE = 1.5
/** The whole class must be verified before the questions open (owner's rule, 17 Dec 2026). */
export const MIN_WATCH_PCT = 100
/** Share of a missed concept's part of the class that must be re-watched before a retry opens. */
export const RETRY_REWATCH_FRACTION = 0.9
/** Time allowed per question, and the slack given to a slow network at submission. */
export const SECONDS_PER_QUESTION = 90
export const SUBMIT_GRACE_S = 20
export const paperSeconds = (questions: number) => questions * SECONDS_PER_QUESTION
export const paperDeadlineMs = (startedAt: string, questions: number) => Date.parse(startedAt) + paperSeconds(questions) * 1000

export interface Span { from: number; to: number; rate: number; visible: boolean }
export interface ProgressRow {
  user_id: string; segment_key: string
  first_play_at: string | null; last_ping_at: string | null; last_position_s: number | null
  foreground_s: number; background_s: number; paused_s: number
  buckets: number[]; rate_seconds: Record<string, number>
  pause_count: number; resume_count: number; seek_count: number; replay_count: number
  completion_pct: number; video_completed_at: string | null
  notes_first_at: string | null; notes_open_count: number; notes_seconds: number
  revision_count: number; mastered_at: string | null
}

export const bucketCount = (startS: number, endS: number) => Math.ceil((endS - startS) / BUCKET_S)

/** Seconds of a bucket that exist inside the segment (the last one may be short). */
function bucketSize(i: number, startS: number, endS: number) {
  return Math.min(BUCKET_S, endS - startS - i * BUCKET_S)
}

/** A slice counts as watched once 80% of it has been played in the foreground. */
export function completionPct(buckets: number[], startS: number, endS: number): number {
  const n = bucketCount(startS, endS)
  if (n <= 0) return 0
  let done = 0
  for (let i = 0; i < n; i++) if ((buckets[i] ?? 0) >= bucketSize(i, startS, endS) * 0.8) done++
  return Math.round((done / n) * 100)
}

/** Stretches of the segment played more than once (absolute video seconds). */
export function replayedRanges(buckets: number[], startS: number, endS: number): Array<{ startS: number; endS: number }> {
  const out: Array<{ startS: number; endS: number }> = []
  const n = bucketCount(startS, endS)
  for (let i = 0; i < n; i++) {
    if ((buckets[i] ?? 0) < bucketSize(i, startS, endS) * 1.8) continue
    const s = startS + i * BUCKET_S, e = Math.min(endS, s + BUCKET_S)
    const last = out[out.length - 1]
    if (last && last.endS === s) last.endS = e
    else out.push({ startS: s, endS: e })
  }
  return out
}

/** The class is verified from its first second up to here without a gap (absolute video seconds). */
export function watchedUntil(buckets: number[], startS: number, endS: number): number {
  const n = bucketCount(startS, endS)
  let i = 0
  while (i < n && (buckets[i] ?? 0) >= bucketSize(i, startS, endS) * 0.8) i++
  return Math.min(endS, startS + i * BUCKET_S)
}

/** Stretches of the segment not yet verified (absolute video seconds). */
export function unwatchedRanges(buckets: number[], startS: number, endS: number): Array<{ startS: number; endS: number }> {
  const out: Array<{ startS: number; endS: number }> = []
  const n = bucketCount(startS, endS)
  for (let i = 0; i < n; i++) {
    if ((buckets[i] ?? 0) >= bucketSize(i, startS, endS) * 0.8) continue
    const s = startS + i * BUCKET_S, e2 = Math.min(endS, s + BUCKET_S)
    const last = out[out.length - 1]
    if (last && last.endS === s) last.endS = e2
    else out.push({ startS: s, endS: e2 })
  }
  return out
}

/** Media seconds of [from,to] that fall inside [a,b]. */
export const overlap = (from: number, to: number, a: number, b: number) => Math.max(0, Math.min(to, b) - Math.max(from, a))

export interface CreditResult {
  spans: Array<Span & { credited: number }>
  foreground: number; background: number; paused: number
  buckets: number[]; rateSeconds: Record<string, number>
  wallUsed: number
}

/**
 * Credit one heartbeat. The browser reports stretches of continuous playback;
 * the server only accepts as much as real time allows since the last ping
 * (at the stated speed), so a script cannot claim an 11-minute segment in a
 * few seconds. Seeking is never credited: a seek ends one span and starts
 * another, and only the media actually played between them counts.
 * Background playback (tab hidden) is recorded separately and does not count
 * towards completion.
 */
export function creditHeartbeat(
  prev: Pick<ProgressRow, 'last_ping_at' | 'buckets' | 'rate_seconds'>,
  rawSpans: unknown, nowMs: number, seg: { startS: number; endS: number },
): CreditResult {
  const n = bucketCount(seg.startS, seg.endS)
  const buckets = Array.from({ length: n }, (_, i) => Number(prev.buckets?.[i] ?? 0))
  const rateSeconds: Record<string, number> = { ...(prev.rate_seconds ?? {}) }

  const spans: Span[] = []
  if (Array.isArray(rawSpans)) {
    for (const r of rawSpans.slice(0, 40)) {
      if (!r || typeof r !== 'object') continue
      const s = r as Record<string, unknown>
      const from = Number(s.from), to = Number(s.to), rate = Number(s.rate ?? 1)
      if (!Number.isFinite(from) || !Number.isFinite(to) || !Number.isFinite(rate)) continue
      const f = Math.max(seg.startS, from), t = Math.min(seg.endS, to)
      if (t - f < 0.05) continue
      spans.push({ from: f, to: t, rate: Math.min(MAX_RATE, Math.max(MIN_RATE, rate)), visible: s.visible !== false })
    }
  }

  const lastMs = prev.last_ping_at ? Date.parse(prev.last_ping_at) : NaN
  const wallAvail = Number.isFinite(lastMs) ? Math.min(MAX_PING_GAP_S, Math.max(0, (nowMs - lastMs) / 1000)) : MAX_PING_GAP_S / 2
  const wallClaimed = spans.reduce((sum, s) => sum + (s.to - s.from) / s.rate, 0)
  // 1 s tolerance for timer jitter, plus the time carried over from late heartbeats; beyond that every span is scaled down.
  const slack = Math.min(SLACK_CAP_S, Math.max(0, Number(rateSeconds[SLACK_KEY] ?? 0)))
  const allowed = wallAvail + 1 + slack
  const factor = wallClaimed > allowed ? allowed / wallClaimed : 1
  rateSeconds[SLACK_KEY] = Number.isFinite(lastMs) ? Math.round(Math.min(SLACK_CAP_S, Math.max(0, slack + wallAvail - wallClaimed * factor)) * 100) / 100 : 0

  let foreground = 0, background = 0
  const credited = spans.map((s) => {
    const to = s.from + (s.to - s.from) * factor
    const media = to - s.from
    if (s.visible) {
      foreground += media
      const first = Math.floor((s.from - seg.startS) / BUCKET_S), last = Math.floor((to - seg.startS - 1e-6) / BUCKET_S)
      for (let i = Math.max(0, first); i <= Math.min(n - 1, last); i++) {
        const bs = seg.startS + i * BUCKET_S
        buckets[i] = Math.round((buckets[i] + overlap(s.from, to, bs, bs + BUCKET_S)) * 100) / 100
      }
    } else background += media
    const rk = String(Math.round(s.rate * 100) / 100)
    rateSeconds[rk] = Math.round(((rateSeconds[rk] ?? 0) + media) * 100) / 100
    return { ...s, to, credited: Math.round(media * 100) / 100 }
  })
  const wallUsed = Math.min(wallAvail, wallClaimed * factor)
  return {
    spans: credited, foreground, background, paused: Number.isFinite(lastMs) ? Math.max(0, wallAvail - wallUsed) : 0,
    buckets, rateSeconds, wallUsed,
  }
}

/** Foreground media seconds inside a range, from stored span events. */
export function watchedInRange(events: Array<{ pos_from: number | null; pos_to: number | null; visible: boolean | null }>, startS: number, endS: number): number {
  let s = 0
  for (const e of events) if (e.visible !== false && e.pos_from !== null && e.pos_to !== null) s += overlap(Number(e.pos_from), Number(e.pos_to), startS, endS)
  return s
}

type SpanEvent = { pos_from: number | string | null; pos_to: number | string | null; visible: boolean | null }
/**
 * Distinct foreground seconds of a range that were played, from stored span
 * events. Playing the same five seconds ten times counts as five seconds.
 */
export function coveredInRange(events: SpanEvent[], startS: number, endS: number): number {
  const iv: Array<[number, number]> = []
  for (const e of events) {
    if (e.visible === false || e.pos_from === null || e.pos_to === null) continue
    const a = Math.max(startS, Number(e.pos_from)), b = Math.min(endS, Number(e.pos_to))
    if (b > a) iv.push([a, b])
  }
  iv.sort((x, y) => x[0] - y[0])
  let total = 0, curA = NaN, curB = NaN
  for (const [a, b] of iv) {
    if (Number.isNaN(curA)) { curA = a; curB = b }
    else if (a <= curB) curB = Math.max(curB, b)
    else { total += curB - curA; curA = a; curB = b }
  }
  return Number.isNaN(curA) ? total : total + (curB - curA)
}

export interface RetryNeed {
  conceptKey: string; title: string; startS: number; endS: number; label: string
  coveredS: number; neededS: number; done: boolean
}
/**
 * What must be re-watched before a retry opens: for every concept missed in
 * the last attempt, most of its part of the class, played on screen since
 * that attempt. Without this a student could re-roll papers until one passes.
 */
export function retryNeeds(concepts: Concept[], wrongKeys: string[], eventsSince: SpanEvent[]): RetryNeed[] {
  const out: RetryNeed[] = []
  for (const k of wrongKeys) {
    const c = concepts.find((x) => x.key === k)
    if (!c) continue
    const len = c.revisit.endS - c.revisit.startS
    if (len <= 0) continue
    const neededS = Math.floor(len * RETRY_REWATCH_FRACTION)
    const coveredS = Math.floor(coveredInRange(eventsSince, c.revisit.startS, c.revisit.endS) + 0.05)
    out.push({
      conceptKey: k, title: c.title, startS: c.revisit.startS, endS: c.revisit.endS,
      label: `${clock(c.revisit.startS)}–${clock(c.revisit.endS)}`, coveredS, neededS, done: coveredS >= neededS,
    })
  }
  return out
}

// ── Evaluator ───────────────────────────────────────────────────────────────
export interface SegQuestion {
  id: string; concept_key: string | null; qtype: string
  question_text: string; option_a: string; option_b: string; option_c: string; option_d: string
  correct_option: number; explanation: string; exam_label: string | null
}
export interface SegAttemptRow {
  id: string; user_id: string; segment_key: string; attempt_no: number; question_ids: string[]
  started_at: string; submitted_at: string | null
  answers: Record<string, number | null> | null; response_ms: Record<string, number> | null
  correct: number | null; total: number | null; accuracy_pct: number | null; avg_response_ms: number | null
  wrong_concepts: string[] | null; feedback: Feedback | null
}

function mulberry(seed: number) {
  return () => { let t = (seed += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
export function seededShuffle<T>(items: T[], seed: string): T[] {
  const a = [...items], rnd = mulberry(hash(seed))
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

/** A paper asks at least this many questions for every minute of class. */
export const QUESTIONS_PER_MINUTE = 1
/**
 * How many questions a segment's paper holds: at least `perConcept` for each
 * concept and at least one for every minute of class, never more than the
 * approved pool contains.
 */
export function paperSizeFor(poolByConcept: number[], classSeconds: number, perConcept = 2): number {
  const base = poolByConcept.reduce((n, c) => n + Math.min(perConcept, c), 0)
  const all = poolByConcept.reduce((n, c) => n + c, 0)
  return Math.min(all, Math.max(base, Math.ceil((classSeconds / 60) * QUESTIONS_PER_MINUTE)))
}

/**
 * Draw a paper: `perConcept` questions per concept, then more (spread across
 * the concepts) until the paper reaches `total`, in random order. On a retry the
 * draw avoids questions the student has already seen for as long as the
 * concept still has unseen ones, so a retry is a different paper — not the
 * same questions to be answered from memory.
 */
export function drawPaper(pool: SegQuestion[], concepts: Concept[], seen: Set<string>, seed: string, perConcept = 2, total = 0): string[] {
  const picks: string[] = []
  const rest: string[][] = []
  for (const c of concepts) {
    const mine = pool.filter((q) => q.concept_key === c.key)
    const fresh = seededShuffle(mine.filter((q) => !seen.has(q.id)), `${seed}:${c.key}`)
    const old = seededShuffle(mine.filter((q) => seen.has(q.id)), `${seed}:${c.key}:seen`)
    const order = [...fresh, ...old].map((q) => q.id)
    picks.push(...order.slice(0, perConcept)); rest.push(order.slice(perConcept))
  }
  // Top up to the paper size, one concept at a time, so no concept crowds out the others.
  for (let i = 0; picks.length < total && rest.some((r) => r.length > 0); i++) {
    const next = rest[i % rest.length].shift()
    if (next) picks.push(next)
  }
  return seededShuffle(picks, `${seed}:order`)
}

/**
 * What the browser gets: no answer key, no explanation. k is the stored option
 * index. Options are reshuffled for every attempt and every question type —
 * each option is a full sentence, so its position carries no meaning.
 */
export function toStudentQuestion(q: SegQuestion, attemptId: string) {
  const opts = [q.option_a, q.option_b, q.option_c, q.option_d].map((text, k) => ({ k, text }))
  return {
    id: q.id, qtype: q.qtype, label: q.exam_label ?? 'Practice question', q: q.question_text,
    options: seededShuffle(opts, `${attemptId}:${q.id}`),
  }
}

export interface Evaluation {
  answers: Record<string, number | null>; responseMs: Record<string, number>
  correct: number; total: number; accuracyPct: number; avgResponseMs: number
  wrongIds: string[]; wrongConcepts: string[]; mastered: boolean
}

/**
 * Grade from the stored paper and the stored key. Only answers for questions
 * on the paper count; anything that is not an integer 0–3 is unanswered.
 * Per-question times are reported by the page, so they are capped by the real
 * time between start and submit.
 */
export function evaluate(paperIds: string[], questions: SegQuestion[], rawAnswers: unknown, rawMs: unknown, wallMs: number): Evaluation {
  const byId = new Map(questions.map((q) => [q.id, q]))
  const a = rawAnswers && typeof rawAnswers === 'object' && !Array.isArray(rawAnswers) ? (rawAnswers as Record<string, unknown>) : {}
  const m = rawMs && typeof rawMs === 'object' && !Array.isArray(rawMs) ? (rawMs as Record<string, unknown>) : {}
  const answers: Record<string, number | null> = {}, responseMs: Record<string, number> = {}
  const wrongIds: string[] = [], wrongConcepts = new Set<string>()
  let correct = 0, total = 0, msSum = 0
  for (const id of paperIds) {
    const q = byId.get(id)
    if (!q) continue
    total++
    const v = a[id]
    const chosen = typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 3 ? v : null
    answers[id] = chosen
    const t = Number(m[id])
    responseMs[id] = Number.isFinite(t) && t > 0 ? Math.round(t) : 0
    msSum += responseMs[id]
    if (chosen === q.correct_option) correct++
    else { wrongIds.push(id); if (q.concept_key) wrongConcepts.add(q.concept_key) }
  }
  const cap = Math.max(0, wallMs)
  if (msSum > cap && msSum > 0) { const f = cap / msSum; msSum = 0; for (const id of Object.keys(responseMs)) { responseMs[id] = Math.round(responseMs[id] * f); msSum += responseMs[id] } }
  return {
    answers, responseMs, correct, total,
    accuracyPct: total > 0 ? Math.round((correct / total) * 100) : 0,
    avgResponseMs: total > 0 ? Math.round(msSum / total) : 0,
    wrongIds, wrongConcepts: [...wrongConcepts], mastered: total > 0 && correct === total,
  }
}

// ── Mentor ──────────────────────────────────────────────────────────────────
export function clock(s: number) { return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` }


export interface WeakConcept {
  conceptKey: string; title: string
  timesWrong: number            // attempts (including this one) with a mistake on this concept
  repeated: boolean
  video: { startS: number; endS: number; label: string }
  notes: string                 // name of the note sheet that covers it
  pdf: string | null
  moreQuestions: number         // verified questions on this concept the student has not yet seen
  why: string
}
export interface FollowUp {
  conceptKey: string; title: string
  rewatchedS: number; neededS: number; openedNotes: boolean
  followed: boolean; improved: boolean
}
export interface Feedback {
  mastered: boolean
  headline: string
  wentWell: string[]
  weak: WeakConcept[]
  improvement: { firstPct: number; previousPct: number | null; nowPct: number; text: string } | null
  followUp: FollowUp[]          // what happened to the previous attempt's recommendations
  nextAction: string
  unavailable: string[]         // things Nila cannot provide from verified material
  /** How the paper was sat. leftPage is reported by the page; timedOut is measured by the server. */
  integrity?: { timedOut: boolean; leftPage: number }
}

export interface MentorInput {
  segment: Pick<SegmentRow, 'title' | 'concepts' | 'pdf_url'>
  attemptNo: number
  evaluation: Pick<Evaluation, 'correct' | 'total' | 'accuracyPct' | 'wrongConcepts' | 'mastered'>
  paperConcepts: string[]                       // concepts on this paper
  previous: Array<Pick<SegAttemptRow, 'attempt_no' | 'accuracy_pct' | 'wrong_concepts'>>  // submitted, oldest first
  unseenByConcept: Record<string, number>
  /** Per concept recommended last time: foreground seconds re-watched in its range and whether its notes were opened, since that attempt. */
  sincePrevious: Record<string, { rewatchedS: number; openedNotes: boolean }>
  timedOut?: boolean
  leftPage?: number
}

/** A recommendation counts as followed when half of the range was re-watched, or its notes were opened. */
export const FOLLOW_FRACTION = 0.5

export function buildFeedback(inp: MentorInput): Feedback {
  const { segment, evaluation: ev, previous } = inp
  const byKey = new Map(segment.concepts.map((c) => [c.key, c]))
  const title = (k: string) => byKey.get(k)?.title ?? k
  const wrong = new Set(ev.wrongConcepts)
  const prev = previous[previous.length - 1]
  const first = previous[0]
  const unavailable: string[] = []

  const wentWell = inp.paperConcepts.filter((k) => !wrong.has(k)).map((k) => `You answered “${title(k)}” correctly.`)

  // Follow-up on the previous attempt's recommendations.
  const followUp: FollowUp[] = (prev?.wrong_concepts ?? []).map((k) => {
    const c = byKey.get(k), act = inp.sincePrevious[k] ?? { rewatchedS: 0, openedNotes: false }
    const neededS = c ? Math.round((c.revisit.endS - c.revisit.startS) * FOLLOW_FRACTION) : 0
    const followed = (c ? act.rewatchedS >= neededS : false) || act.openedNotes
    return { conceptKey: k, title: title(k), rewatchedS: Math.round(act.rewatchedS), neededS, openedNotes: act.openedNotes, followed, improved: !wrong.has(k) }
  })
  const followByKey = new Map(followUp.map((f) => [f.conceptKey, f]))

  const weak: WeakConcept[] = ev.wrongConcepts.map((k) => {
    const c = byKey.get(k)
    const timesWrong = 1 + previous.filter((p) => (p.wrong_concepts ?? []).includes(k)).length
    const repeated = timesWrong >= 2
    const f = followByKey.get(k)
    let why: string
    if (!repeated) why = 'First mistake on this concept. Revisit the part of the class below, then read its note sheet before you retry.'
    else if (f && !f.followed) why = `You have now missed this concept in ${timesWrong} attempts, and the records show you retried without re-watching ${c ? `${clock(c.revisit.startS)}–${clock(c.revisit.endS)}` : 'the recommended part'} or opening its notes. Do that before the next attempt.`
    else if (f && f.followed) why = `You have now missed this concept in ${timesWrong} attempts even after revising it. Read the note sheet line by line this time and say each rule aloud before you retry; the questions test the exact wording.`
    else why = `You have now missed this concept in ${timesWrong} attempts.`
    if (!c) unavailable.push(`No verified class timestamp is recorded for “${title(k)}”.`)
    const more = inp.unseenByConcept[k] ?? 0
    return {
      conceptKey: k, title: title(k), timesWrong, repeated,
      video: c ? { startS: c.revisit.startS, endS: c.revisit.endS, label: `${clock(c.revisit.startS)}–${clock(c.revisit.endS)}` } : { startS: 0, endS: 0, label: 'not available' },
      notes: c?.noteSheet ?? '', pdf: segment.pdf_url || null, moreQuestions: more, why,
    }
  })
  if (weak.length > 0 && !segment.pdf_url) unavailable.push('There is no verified PDF for this segment yet, so I cannot point you to a PDF page. Use the note sheets named above.')
  for (const w of weak) if (w.moreQuestions === 0) unavailable.push(`No further verified questions on “${w.title}” are in the bank yet; the retry will reuse the ones you have seen.`)

  let improvement: Feedback['improvement'] = null
  if (prev && first) {
    const firstPct = first.accuracy_pct ?? 0, previousPct = prev.accuracy_pct ?? 0, d = ev.accuracyPct - previousPct
    improvement = {
      firstPct, previousPct, nowPct: ev.accuracyPct,
      text: d > 0 ? `Up ${d} points on your previous attempt (${previousPct}% → ${ev.accuracyPct}%). Your first attempt stays on record at ${firstPct}%.`
        : d === 0 ? `Same as your previous attempt (${ev.accuracyPct}%). Your first attempt stays on record at ${firstPct}%.`
        : `Down ${-d} points on your previous attempt (${previousPct}% → ${ev.accuracyPct}%). Your first attempt stays on record at ${firstPct}%.`,
    }
  }

  const headline = inp.timedOut
    ? `Time ran out on attempt ${inp.attemptNo}. It is recorded as ${ev.correct} of ${ev.total}.`
    : ev.mastered
    ? inp.attemptNo === 1 ? `Mastered on your first attempt: ${ev.correct} of ${ev.total}.` : `Mastered on attempt ${inp.attemptNo}: ${ev.correct} of ${ev.total}.`
    : `${ev.correct} of ${ev.total} correct on attempt ${inp.attemptNo}. This class is cleared at ${ev.total} of ${ev.total}.`

  let nextAction: string
  if (ev.mastered) nextAction = 'This class is complete. Your first attempt stays on your record.'
  else {
    const w = [...weak].sort((a, b) => b.timesWrong - a.timesWrong)[0]
    nextAction = `The retry opens only after you re-watch the parts you missed. Start with ${w.video.label} of the class (“${w.title}”), then open the “${w.notes}” note sheet.` +
      (weak.length === 2 ? ' Do the same for the other concept listed.' : weak.length > 2 ? ` Do the same for the other ${weak.length - 1} concepts listed.` : '') +
      ' The retry is a new paper with the options in a new order.'
  }
  return { mastered: ev.mastered, headline, wentWell, weak, improvement, followUp, nextAction, unavailable, integrity: { timedOut: !!inp.timedOut, leftPage: inp.leftPage ?? 0 } }
}

/** Concepts missed in two or more attempts of a segment. */
export function repeatedlyMissed(attempts: Array<Pick<SegAttemptRow, 'wrong_concepts' | 'submitted_at'>>): Record<string, number> {
  const count: Record<string, number> = {}
  for (const a of attempts) if (a.submitted_at) for (const k of a.wrong_concepts ?? []) count[k] = (count[k] ?? 0) + 1
  return Object.fromEntries(Object.entries(count).filter(([, n]) => n >= 2))
}

export type SegmentStatus = 'locked' | 'watch' | 'assess' | 'retry' | 'mastered'
/** Segment N opens only when segment N−1 is mastered; the assessment opens once enough of the video is verified. */
export function segmentStatus(prevMastered: boolean, progress: Pick<ProgressRow, 'completion_pct' | 'mastered_at'> | null, attemptsSubmitted: number, minWatchPct: number): SegmentStatus {
  if (!prevMastered) return 'locked'
  if (progress?.mastered_at) return 'mastered'
  if ((progress?.completion_pct ?? 0) < minWatchPct) return 'watch'
  return attemptsSubmitted > 0 ? 'retry' : 'assess'
}
