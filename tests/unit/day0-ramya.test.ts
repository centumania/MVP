import { describe, expect, it } from 'vitest'
import {
  buildFeedback, completionPct, creditHeartbeat, drawPaper, evaluate, replayedRanges, repeatedlyMissed, segmentStatus,
  toStudentQuestion, watchedInRange, coveredInRange, retryNeeds, watchedUntil, unwatchedRanges, paperDeadlineMs, paperSeconds, MAX_RATE, MIN_WATCH_PCT, type Concept, type SegQuestion,
} from '@/src/lib/day0/ramya'

const seg = { startS: 100, endS: 160 } // 60 s → 12 buckets
const empty = { last_ping_at: null as string | null, buckets: [] as number[], rate_seconds: {} }
const T0 = Date.parse('2026-12-15T10:00:00Z')
const at = (s: number) => new Date(T0 + s * 1000).toISOString()

describe('Nila Monitor', () => {
  it('credits foreground playback that real time allows', () => {
    const r = creditHeartbeat({ ...empty, last_ping_at: at(0) }, [{ from: 100, to: 110, rate: 1, visible: true }], T0 + 10_000, seg)
    expect(r.foreground).toBeCloseTo(10); expect(r.background).toBe(0)
    expect(r.buckets.slice(0, 3)).toEqual([5, 5, 0])
    expect(completionPct(r.buckets, 100, 160)).toBe(17)
  })
  it('refuses more media than wall-clock time allows (a script cannot claim the whole class)', () => {
    const r = creditHeartbeat({ ...empty, last_ping_at: at(0) }, [{ from: 100, to: 160, rate: 1, visible: true }], T0 + 2_000, seg)
    expect(r.foreground).toBeLessThanOrEqual(3.01)
    expect(completionPct(r.buckets, 100, 160)).toBe(0)
  })
  it('allows more media at 1.5× but never above the speed cap', () => {
    expect(MAX_RATE).toBe(1.5)
    const fast = creditHeartbeat({ ...empty, last_ping_at: at(0) }, [{ from: 100, to: 115, rate: 1.5, visible: true }], T0 + 10_000, seg)
    expect(fast.foreground).toBeCloseTo(15)
    // a page that claims 2× is credited as 1.5× at most
    const two = creditHeartbeat({ ...empty, last_ping_at: at(0) }, [{ from: 100, to: 120, rate: 2, visible: true }], T0 + 10_000, seg)
    expect(two.foreground).toBeLessThanOrEqual(16.51)
    const lie = creditHeartbeat({ ...empty, last_ping_at: at(0) }, [{ from: 100, to: 160, rate: 16, visible: true }], T0 + 10_000, seg)
    expect(lie.foreground).toBeLessThanOrEqual(16.51)
  })
  it('keeps background playback apart: it never counts towards completion', () => {
    const r = creditHeartbeat({ ...empty, last_ping_at: at(0) }, [{ from: 100, to: 110, rate: 1, visible: false }], T0 + 10_000, seg)
    expect(r.background).toBeCloseTo(10); expect(r.foreground).toBe(0)
    expect(completionPct(r.buckets, 100, 160)).toBe(0)
  })
  it('does not credit seeking: only the spans actually played', () => {
    const r = creditHeartbeat({ ...empty, last_ping_at: at(0) }, [{ from: 100, to: 105, rate: 1, visible: true }, { from: 150, to: 155, rate: 1, visible: true }], T0 + 10_000, seg)
    expect(r.foreground).toBeCloseTo(10)
    expect(r.buckets[0]).toBe(5); expect(r.buckets[10]).toBe(5); expect(r.buckets[5]).toBe(0)
  })
  it('records paused time with the player open, and clips playback to the segment', () => {
    const paused = creditHeartbeat({ ...empty, last_ping_at: at(0) }, [], T0 + 10_000, seg)
    expect(paused.paused).toBeCloseTo(10); expect(paused.foreground).toBe(0)
    const outside = creditHeartbeat({ ...empty, last_ping_at: at(0) }, [{ from: 90, to: 104, rate: 1, visible: true }, { from: 'x', to: 3 }, null], T0 + 15_000, seg)
    expect(outside.foreground).toBeCloseTo(4)
  })
  it('finds replayed ranges and re-watched seconds', () => {
    const b = [5, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0]
    expect(replayedRanges(b, 100, 160)).toEqual([{ startS: 105, endS: 115 }])
    expect(watchedInRange([{ pos_from: 100, pos_to: 120, visible: true }, { pos_from: 100, pos_to: 120, visible: false }], 110, 130)).toBe(10)
  })
})

const concepts: Concept[] = [
  { key: 'c1', title: 'Concept one', revisit: { startS: 100, endS: 130 }, noteSheet: 'Sheet A' },
  { key: 'c2', title: 'Concept two', revisit: { startS: 130, endS: 160 }, noteSheet: 'Sheet B' },
]
const Q = (id: string, c: string, correct = 1, qtype = 'standard'): SegQuestion => ({
  id, concept_key: c, qtype, question_text: `Q ${id}`, option_a: 'a', option_b: 'b', option_c: 'c', option_d: 'd',
  correct_option: correct, explanation: 'because', exam_label: null,
})
const pool = [Q('a1', 'c1'), Q('a2', 'c1'), Q('a3', 'c1'), Q('a4', 'c1'), Q('b1', 'c2'), Q('b2', 'c2')]

describe('Nila Evaluator', () => {
  it('draws the same number per concept, prefers unseen questions, and reshuffles', () => {
    const p1 = drawPaper(pool, concepts, new Set(), 'seed-1', 2)
    expect(p1).toHaveLength(4)
    expect(p1.filter((id) => id.startsWith('a'))).toHaveLength(2)
    const p2 = drawPaper(pool, concepts, new Set(p1), 'seed-2', 2)
    expect(p2.filter((id) => id.startsWith('a')).some((id) => p1.includes(id))).toBe(false) // c1 has unseen ones
    expect(p2.filter((id) => id.startsWith('b')).sort()).toEqual(['b1', 'b2'])              // c2 has none left → reused
  })
  it('never sends the key, and shuffles options for every question type', () => {
    const s = toStudentQuestion(Q('a1', 'c1'), 'attempt-x')
    expect(JSON.stringify(s)).not.toMatch(/correct|explanation|because/)
    expect(s.options.map((o) => o.k).sort()).toEqual([0, 1, 2, 3])
    const orders = new Set(['u', 'v', 'w', 'x', 'y', 'z'].map((a) => toStudentQuestion(Q('a1', 'c1'), a).options.map((o) => o.k).join('')))
    expect(orders.size).toBeGreaterThan(1)
    const ar = new Set(['u', 'v', 'w', 'x', 'y', 'z'].map((a) => toStudentQuestion(Q('a1', 'c1', 1, 'assertion_reason'), a).options.map((o) => o.k).join('')))
    expect(ar.size).toBeGreaterThan(1)
  })
  it('grades only the stored paper and ignores anything else the browser sends', () => {
    const ev = evaluate(['a1', 'b1'], pool, { a1: 1, b1: 0, a2: 1, zz: 1, score: 999 }, { a1: 4000, b1: 6000 }, 60_000)
    expect(ev).toMatchObject({ correct: 1, total: 2, accuracyPct: 50, wrongIds: ['b1'], wrongConcepts: ['c2'], mastered: false, avgResponseMs: 5000 })
    expect(evaluate(['a1', 'b1'], pool, { a1: 1, b1: 1 }, {}, 1000).mastered).toBe(true)
    expect(evaluate(['a1'], pool, { a1: '1' }, {}, 1000).correct).toBe(0)
  })
  it('caps reported response times by the real time taken', () => {
    const ev = evaluate(['a1', 'b1'], pool, { a1: 1, b1: 1 }, { a1: 500_000, b1: 500_000 }, 10_000)
    expect(ev.responseMs.a1 + ev.responseMs.b1).toBeLessThanOrEqual(10_000)
  })
  it('unlocks in order: watch → assess → retry → mastered', () => {
    expect(segmentStatus(false, null, 0, 80)).toBe('locked')
    expect(segmentStatus(true, { completion_pct: 40, mastered_at: null }, 0, 80)).toBe('watch')
    expect(segmentStatus(true, { completion_pct: 80, mastered_at: null }, 0, 80)).toBe('assess')
    expect(segmentStatus(true, { completion_pct: 80, mastered_at: null }, 2, 80)).toBe('retry')
    expect(segmentStatus(true, { completion_pct: 80, mastered_at: 'x' }, 2, 80)).toBe('mastered')
  })
  it('finds concepts missed in two or more attempts', () => {
    expect(repeatedlyMissed([{ submitted_at: 'x', wrong_concepts: ['c1', 'c2'] }, { submitted_at: 'x', wrong_concepts: ['c1'] }, { submitted_at: null, wrong_concepts: ['c2'] }])).toEqual({ c1: 2 })
  })
})

describe('Nila Mentor', () => {
  const base = { segment: { title: 'Seg', concepts, pdf_url: '' }, paperConcepts: ['c1', 'c2'], unseenByConcept: { c1: 2, c2: 0 } }
  it('first attempt below 100%: names the concept, the timestamp and the notes, and says what it cannot provide', () => {
    const fb = buildFeedback({ ...base, attemptNo: 1, evaluation: { correct: 3, total: 4, accuracyPct: 75, wrongConcepts: ['c2'], mastered: false }, previous: [], sincePrevious: {} })
    expect(fb.mastered).toBe(false)
    expect(fb.wentWell).toEqual(['You answered “Concept one” correctly.'])
    expect(fb.weak[0]).toMatchObject({ conceptKey: 'c2', repeated: false, notes: 'Sheet B', video: { startS: 130, endS: 160, label: '2:10–2:40' }, moreQuestions: 0 })
    expect(fb.nextAction).toContain('2:10–2:40')
    expect(fb.unavailable.join(' ')).toMatch(/no verified PDF/)
    expect(fb.unavailable.join(' ')).toMatch(/No further verified questions on “Concept two”/)
    expect(fb.improvement).toBeNull()
  })
  it('retry after revising: reports the follow-up and the improvement, and keeps the first attempt', () => {
    const fb = buildFeedback({
      ...base, attemptNo: 2, evaluation: { correct: 4, total: 4, accuracyPct: 100, wrongConcepts: [], mastered: true },
      previous: [{ attempt_no: 1, accuracy_pct: 75, wrong_concepts: ['c2'] }], sincePrevious: { c2: { rewatchedS: 20, openedNotes: false } },
    })
    expect(fb.mastered).toBe(true)
    expect(fb.followUp[0]).toMatchObject({ conceptKey: 'c2', followed: true, improved: true, neededS: 15 })
    expect(fb.improvement?.text).toContain('75% → 100%'); expect(fb.improvement?.firstPct).toBe(75)
  })
  it('repeated mistake without revision: says so from the records', () => {
    const fb = buildFeedback({
      ...base, attemptNo: 2, evaluation: { correct: 3, total: 4, accuracyPct: 75, wrongConcepts: ['c2'], mastered: false },
      previous: [{ attempt_no: 1, accuracy_pct: 75, wrong_concepts: ['c2'] }], sincePrevious: { c2: { rewatchedS: 3, openedNotes: false } },
    })
    expect(fb.weak[0]).toMatchObject({ repeated: true, timesWrong: 2 })
    expect(fb.weak[0].why).toMatch(/without re-watching 2:10–2:40/)
    expect(fb.followUp[0]).toMatchObject({ followed: false, improved: false })
  })
})

describe('Nila regulation (no loopholes)', () => {
  const full = Array.from({ length: 12 }, () => 5)
  it('opens the questions only when the whole class is verified', () => {
    expect(MIN_WATCH_PCT).toBe(100)
    const oneShort = full.map((v, i) => (i === 7 ? 0 : v))
    expect(completionPct(oneShort, 100, 160)).toBe(92)
    expect(segmentStatus(true, { completion_pct: completionPct(oneShort, 100, 160), mastered_at: null }, 0, MIN_WATCH_PCT)).toBe('watch')
    expect(segmentStatus(true, { completion_pct: completionPct(full, 100, 160), mastered_at: null }, 0, MIN_WATCH_PCT)).toBe('assess')
  })
  it('knows how far the class is verified without a gap, and what is missing', () => {
    const gap = full.map((v, i) => (i === 3 || i === 4 || i === 9 ? 0 : v))
    expect(watchedUntil(gap, 100, 160)).toBe(115)
    expect(unwatchedRanges(gap, 100, 160)).toEqual([{ startS: 115, endS: 125 }, { startS: 145, endS: 150 }])
    expect(watchedUntil(full, 100, 160)).toBe(160)
    expect(unwatchedRanges(full, 100, 160)).toEqual([])
  })
  it('counts the same seconds once however often they are replayed', () => {
    const loop = Array.from({ length: 10 }, () => ({ pos_from: 100, pos_to: 105, visible: true }))
    expect(watchedInRange(loop, 100, 140)).toBe(50)
    expect(coveredInRange(loop, 100, 140)).toBe(5)
    expect(coveredInRange([{ pos_from: 100, pos_to: 120, visible: true }, { pos_from: 110, pos_to: 130, visible: true }, { pos_from: 135, pos_to: 150, visible: true }], 100, 140)).toBe(35)
    expect(coveredInRange([{ pos_from: 100, pos_to: 140, visible: false }], 100, 140)).toBe(0)
  })
  it('keeps a retry shut until the missed parts are re-watched', () => {
    const concepts: Concept[] = [
      { key: 'a', title: 'A', revisit: { startS: 100, endS: 140 }, noteSheet: 'A' },
      { key: 'b', title: 'B', revisit: { startS: 200, endS: 220 }, noteSheet: 'B' },
    ]
    const none = retryNeeds(concepts, ['a'], [])
    expect(none).toHaveLength(1); expect(none[0].neededS).toBe(36); expect(none[0].done).toBe(false)
    const looped = retryNeeds(concepts, ['a'], Array.from({ length: 20 }, () => ({ pos_from: 100, pos_to: 105, visible: true })))
    expect(looped[0].coveredS).toBe(5); expect(looped[0].done).toBe(false)
    const hidden = retryNeeds(concepts, ['a'], [{ pos_from: 100, pos_to: 140, visible: false }])
    expect(hidden[0].done).toBe(false)
    const ok = retryNeeds(concepts, ['a', 'b'], [{ pos_from: 100, pos_to: 137, visible: true }, { pos_from: 200, pos_to: 219, visible: true }])
    expect(ok.every((n) => n.done)).toBe(true)
    const half = retryNeeds(concepts, ['a', 'b'], [{ pos_from: 100, pos_to: 140, visible: true }])
    expect(half.map((n) => n.done)).toEqual([true, false])
  })
  it('puts every paper on a clock', () => {
    expect(paperSeconds(6)).toBe(540)
    expect(paperDeadlineMs('2026-12-15T10:00:00Z', 6)).toBe(T0 + 540_000)
  })
  it('records a timed-out paper and how it was sat', () => {
    const fb = buildFeedback({
      segment: { title: 'S', concepts: [{ key: 'a', title: 'A', revisit: { startS: 100, endS: 140 }, noteSheet: 'A' }], pdf_url: '' },
      attemptNo: 1, evaluation: { correct: 0, total: 2, accuracyPct: 0, wrongConcepts: ['a'], mastered: false },
      paperConcepts: ['a'], previous: [], unseenByConcept: { a: 2 }, sincePrevious: {}, timedOut: true, leftPage: 3,
    })
    expect(fb.headline).toMatch(/Time ran out/)
    expect(fb.integrity).toEqual({ timedOut: true, leftPage: 3 })
    expect(fb.nextAction).toMatch(/retry opens only after/)
  })
})
