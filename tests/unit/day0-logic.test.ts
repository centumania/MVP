import { describe, it, expect } from 'vitest'
import { DEFAULT_CONFIG, mergeConfig, safeUrl, sanitizeConfigPatch } from '@/src/lib/day0/config'
import {
  breakdownBy, buildFunnel, creditedSeconds, gradeAttempt, maskName, minTimeElapsed, missionStates,
  rankBoard, strengthsAndGaps, toPaperQuestion, totalXp,
  type AttemptRow, type ParticipantRow, type QuestionRow,
} from '@/src/lib/day0/logic'

const q = (id: string, correct: number, over: Partial<QuestionRow> = {}): QuestionRow => ({
  id, qtype: 'statement', subtopic: 'Writs', question_text: `Q ${id}`,
  option_a: 'a', option_b: 'b', option_c: 'c', option_d: 'd', correct_option: correct, explanation: 'why', ...over,
})
const participant = (over: Partial<ParticipantRow> = {}): ParticipantRow => ({
  user_id: 'u1', name: 'Test Student', class_started_at: null, class_seconds: 0, class_completed_at: null,
  reading_started_at: null, reading_completed_at: null, revision_started_at: null, revision_completed_at: null, ...over,
})
const attempt = (kind: 'practice' | 'challenge', submitted: boolean): AttemptRow => ({
  id: 'a-' + kind, user_id: 'u1', kind, question_ids: ['1'], started_at: '2026-01-01T00:00:00Z', deadline_at: null,
  submitted_at: submitted ? '2026-01-01T00:05:00Z' : null, answers: null, correct: 1, wrong: 0, skipped: 0, score: 1, accuracy_pct: 100, time_taken_s: 300,
})

describe('gradeAttempt', () => {
  const paper = ['1', '2', '3', '4']
  const bank = [q('1', 0), q('2', 1), q('3', 2), q('4', 3)]

  it('scores +1 correct, minus the negative mark for wrong, 0 for skipped', () => {
    const g = gradeAttempt(paper, bank, { '1': 0, '2': 0, '3': null }, 0.25)
    expect(g).toMatchObject({ correct: 1, wrong: 1, skipped: 2, score: 0.75, maxScore: 4, accuracyPct: 50 })
  })
  it('ignores answers for questions that are not on the paper', () => {
    const g = gradeAttempt(['1'], bank, { '1': 0, '2': 1, '999': 0 }, 0.25)
    expect(g.correct).toBe(1)
    expect(Object.keys(g.cleanAnswers)).toEqual(['1'])
  })
  it('treats anything that is not an integer 0-3 as skipped', () => {
    const g = gradeAttempt(paper, bank, { '1': '0', '2': 7, '3': -1, '4': 1.5 }, 0.25)
    expect(g.skipped).toBe(4)
    expect(g.score).toBe(0)
  })
  it('never trusts a client-supplied score or malformed body', () => {
    expect(gradeAttempt(paper, bank, null, 0.25).skipped).toBe(4)
    expect(gradeAttempt(paper, bank, [0, 1, 2, 3], 0.25).skipped).toBe(4)
    expect(gradeAttempt(paper, bank, { score: 100, correct: 4 }, 0.25).score).toBe(0)
  })
})

describe('toPaperQuestion', () => {
  it('never exposes the answer key or explanation', () => {
    const p = toPaperQuestion(q('1', 2), 'attempt-1') as unknown as Record<string, unknown>
    expect(p).not.toHaveProperty('correct_option')
    expect(p).not.toHaveProperty('explanation')
    expect(JSON.stringify(p)).not.toContain('why')
  })
  it('keeps the conventional option order for assertion-reason and statement questions', () => {
    expect(toPaperQuestion(q('1', 0, { qtype: 'assertion_reason' }), 'x').options.map((o) => o.k)).toEqual([0, 1, 2, 3])
  })
  it('shuffles other types the same way on every load of the same attempt', () => {
    const a = toPaperQuestion(q('1', 0, { qtype: 'standard' }), 'attempt-1').options.map((o) => o.k)
    const b = toPaperQuestion(q('1', 0, { qtype: 'standard' }), 'attempt-1').options.map((o) => o.k)
    expect(a).toEqual(b)
    expect([...a].sort()).toEqual([0, 1, 2, 3])
  })
})

describe('missionStates', () => {
  it('locks everything before registration', () => {
    expect(missionStates(DEFAULT_CONFIG, null, {}).every((m) => m.status === 'locked')).toBe(true)
  })
  it('opens only the first mission after registration', () => {
    expect(missionStates(DEFAULT_CONFIG, participant(), {}).map((m) => m.status)).toEqual(['available', 'locked', 'locked', 'locked', 'locked'])
  })
  it('unlocks strictly in order and awards XP only for completed missions', () => {
    const p = participant({ class_started_at: 'x', class_completed_at: 'x', reading_started_at: 'x' })
    const m = missionStates(DEFAULT_CONFIG, p, {})
    expect(m.map((x) => x.status)).toEqual(['completed', 'in_progress', 'locked', 'locked', 'locked'])
    expect(totalXp(m)).toBe(DEFAULT_CONFIG.missions[0].xp)
  })
  it('does not count an unsubmitted test as complete', () => {
    const p = participant({ class_completed_at: 'x', reading_completed_at: 'x', revision_completed_at: 'x' })
    const m = missionStates(DEFAULT_CONFIG, p, { practice: attempt('practice', false) })
    expect(m[3].status).toBe('in_progress')
    expect(m[4].status).toBe('locked')
    expect(m[3].earnedXp).toBe(0)
  })
})

describe('server-side time checks', () => {
  const now = Date.parse('2026-01-01T00:10:00Z')
  it('credits wall-clock time since the last ping, capped', () => {
    expect(creditedSeconds('2026-01-01T00:09:40Z', now)).toBe(20)
    expect(creditedSeconds('2026-01-01T00:00:00Z', now)).toBe(45) // a long gap is not study time
    expect(creditedSeconds(null, now)).toBe(0)
    expect(creditedSeconds('2026-01-01T00:11:00Z', now)).toBe(0) // clock skew never credits
  })
  it('requires the minimum time to have really passed', () => {
    expect(minTimeElapsed('2026-01-01T00:09:30Z', 60, now)).toBe(false)
    expect(minTimeElapsed('2026-01-01T00:08:00Z', 60, now)).toBe(true)
    expect(minTimeElapsed(null, 60, now)).toBe(false)
  })
})

describe('report helpers', () => {
  it('builds per-label accuracy from attempted questions only', () => {
    const rows = breakdownBy([
      { label: 'Writs', outcome: 'correct' }, { label: 'Writs', outcome: 'wrong' }, { label: 'Writs', outcome: 'skipped' },
      { label: 'Art 32', outcome: 'correct' }, { label: 'Art 32', outcome: 'correct' },
    ])
    expect(rows.find((r) => r.label === 'Writs')).toMatchObject({ total: 3, attempted: 2, correct: 1, accuracyPct: 50 })
    expect(strengthsAndGaps(rows)).toEqual({ strengths: ['Art 32'], gaps: [] })
  })
  it('does not call a single lucky answer a strength', () => {
    expect(strengthsAndGaps(breakdownBy([{ label: 'X', outcome: 'correct' }])).strengths).toEqual([])
  })
})

describe('leaderboard', () => {
  it('shows first name and initial only', () => {
    expect(maskName('Anandha Murugan')).toBe('Anandha M.')
    expect(maskName('  priya ')).toBe('priya')
    expect(maskName('')).toBe('Student')
    expect(maskName(null)).toBe('Student')
  })
  it('ranks by score, then faster time, and flags the caller', () => {
    const rows = [
      { user_id: 'a', score: 10, accuracy_pct: 80, time_taken_s: 300, submitted_at: '2026-01-01T00:00:00Z' },
      { user_id: 'b', score: 12, accuracy_pct: 90, time_taken_s: 500, submitted_at: '2026-01-01T00:00:00Z' },
      { user_id: 'c', score: 10, accuracy_pct: 80, time_taken_s: 200, submitted_at: '2026-01-01T00:00:00Z' },
    ]
    const board = rankBoard(rows, new Map([['a', 'Arun K'], ['b', 'Bala S'], ['c', 'Chitra R']]), 'c')
    expect(board.map((e) => e.name)).toEqual(['Bala S.', 'Chitra R.', 'Arun K.'])
    expect(board[1]).toMatchObject({ rank: 2, isMe: true })
    expect(JSON.stringify(board)).not.toContain('user_id')
  })
})

describe('funnel', () => {
  it('counts unique people per step and the share continuing', () => {
    const f = buildFunnel([
      { event_name: 'landing_view', user_id: null, visitor_id: 'v1' },
      { event_name: 'landing_view', user_id: null, visitor_id: 'v1' },
      { event_name: 'landing_view', user_id: null, visitor_id: 'v2' },
      { event_name: 'registered', user_id: 'u1', visitor_id: 'v1' },
    ])
    expect(f[0].count).toBe(2)
    expect(f[1]).toMatchObject({ count: 1, pctOfPrevious: 50, pctOfFirst: 50 })
    expect(f[2].count).toBe(0)
  })
})

describe('admin settings', () => {
  it('rejects script and data URLs', () => {
    expect(safeUrl('javascript:alert(1)')).toBeUndefined()
    expect(safeUrl('data:text/html,x')).toBeUndefined()
    expect(safeUrl('//evil.example')).toBeUndefined()
    expect(safeUrl('http://insecure.example')).toBeUndefined()
    expect(safeUrl('https://youtu.be/abc')).toBe('https://youtu.be/abc')
    expect(safeUrl('/payment')).toBe('/payment')
  })
  it('drops unknown keys, bounds numbers and only allows listed lessons', () => {
    const p = sanitizeConfigPatch({ evil: 1, notes: { sections: [{ name: 'x', html: '<script>' }] }, challengeMinutes: 99999, lessonPath: '/study/some-paid-lesson.html', title: 'T' }) as Record<string, unknown>
    expect(p).toEqual({ title: 'T', challengeMinutes: 180 })
  })
  it('keeps unconfirmed commercial facts empty', () => {
    const c = mergeConfig({ cohort: { priceINR: 2999 } })
    expect(c.cohort.priceINR).toBe(2999)
    expect(c.cohort.startDate).toBeNull()
    expect(DEFAULT_CONFIG.cohort.priceINR).toBeNull()
    expect(sanitizeConfigPatch({ cohort: { startDate: '31-12-2026', priceINR: '' } })).toEqual({ cohort: { priceINR: null } })
    expect(sanitizeConfigPatch({ cohort: { priceINR: -5, days: 0, originalINR: 1999.5 } })).toEqual({ cohort: {} })
  })
})
