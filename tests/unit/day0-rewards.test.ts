import { describe, expect, it } from 'vitest'
import type { ProgressRow, SegAttemptRow } from '@/src/lib/day0/ramya'
import { rankXpBoard, scoreStudent, XP, type RewardSegment } from '@/src/lib/day0/rewards'

// two 60-second segments (12 five-second slices each), 4 questions per paper
const SEGS: RewardSegment[] = [
  { seg: { key: 's1', position: 1, title: 'One', video_start_s: 0, video_end_s: 60 }, paperSize: 4 },
  { seg: { key: 's2', position: 2, title: 'Two', video_start_s: 60, video_end_s: 120 }, paperSize: 4 },
]
const MAX_SEG = XP.classVerified + XP.notesOpened + XP.firstAttemptCorrect * 4 + XP.mastered + XP.firstAttemptMastery

function prog(key: string, slices: number, o: Partial<ProgressRow> = {}): ProgressRow {
  return {
    user_id: 'u', segment_key: key, first_play_at: null, last_ping_at: null, last_position_s: null,
    foreground_s: slices * 5, background_s: 0, paused_s: 0, buckets: Array.from({ length: 12 }, (_, i) => (i < slices ? 5 : 0)),
    rate_seconds: {}, pause_count: 0, resume_count: 0, seek_count: 0, replay_count: 0, completion_pct: 0, video_completed_at: null,
    notes_first_at: null, notes_open_count: 0, notes_seconds: 0, revision_count: 0, mastered_at: null, ...o,
  }
}
function att(key: string, no: number, correct: number, followUp: { conceptKey: string; followed: boolean; improved: boolean }[] = []): SegAttemptRow {
  return {
    id: `${key}-${no}`, user_id: 'u', segment_key: key, attempt_no: no, question_ids: ['a', 'b', 'c', 'd'],
    started_at: '2026-12-16T10:00:00Z', submitted_at: `2026-12-16T10:0${no}:00Z`, answers: {}, response_ms: {},
    correct, total: 4, accuracy_pct: correct * 25, avg_response_ms: 1000, wrong_concepts: [],
    feedback: { followUp } as unknown as SegAttemptRow['feedback'],
  }
}
const map = (...rows: ProgressRow[]) => new Map(rows.map((r) => [r.segment_key, r]))

describe('Day 0 rewards', () => {
  it('gives nothing to a student with no records', () => {
    const r = scoreStudent(SEGS, new Map(), [], 100)
    expect(r.xp).toBe(0); expect(r.streakDays).toBe(0); expect(r.badges.every((b) => !b.earned)).toBe(true)
    expect(r.maxXp).toBe(MAX_SEG * 2)
  })
  it('does not pay for a class that has not reached the watch threshold', () => {
    const r = scoreStudent(SEGS, map(prog('s1', 11)), [], 100) // 92%
    expect(r.xp).toBe(0)
    expect(scoreStudent(SEGS, map(prog('s1', 12)), [], 100).xp).toBe(XP.classVerified) // 100%
  })
  it('a perfect first attempt earns the full segment and the first-attempt badge', () => {
    const r = scoreStudent(SEGS, map(prog('s1', 12, { notes_open_count: 1, notes_seconds: 60, mastered_at: '2026-12-16T10:01:00Z' })), [att('s1', 1, 4)], 100)
    expect(r.segments[0].earned).toBe(MAX_SEG)
    expect(r.badges.find((b) => b.key === 'first_try')?.earned).toBe(true)
    expect(r.badges.find((b) => b.key === 'day0')?.earned).toBe(false)
    expect(r.streakDays).toBe(1)
  })
  it('first-attempt XP never changes after a retry; a comeback is paid separately', () => {
    const p = map(prog('s1', 12, { mastered_at: '2026-12-16T10:02:00Z' }))
    const first = att('s1', 1, 2)
    const retry = att('s1', 2, 4, [{ conceptKey: 'c1', followed: true, improved: true }, { conceptKey: 'c2', followed: false, improved: true }])
    const r = scoreStudent(SEGS, p, [first, retry], 100)
    expect(r.segments[0].earned).toBe(XP.classVerified + XP.firstAttemptCorrect * 2 + XP.mastered + XP.comeback)
    expect(r.firstAttemptCorrect).toBe(2)
    expect(r.badges.find((b) => b.key === 'comeback')?.earned).toBe(true)
    expect(r.badges.find((b) => b.key === 'first_try')?.earned).toBe(false)
  })
  it('a segment can never pay more than its maximum', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ conceptKey: `c${i}`, followed: true, improved: true }))
    const p = map(prog('s1', 12, { notes_open_count: 2, mastered_at: '2026-12-16T10:02:00Z' }))
    const r = scoreStudent(SEGS, p, [att('s1', 1, 3), att('s1', 2, 4, many)], 100)
    expect(r.segments[0].earned).toBe(MAX_SEG)
  })
  it('Day 0 complete, Full class and Sharp start need every segment', () => {
    const p = map(prog('s1', 12, { mastered_at: 'x' }), prog('s2', 12, { mastered_at: 'y' }))
    const r = scoreStudent(SEGS, p, [att('s1', 1, 4), att('s2', 1, 3), att('s2', 2, 4)], 100)
    const has = (k: string) => r.badges.find((b) => b.key === k)?.earned
    expect(has('day0')).toBe(true); expect(has('full_class')).toBe(true); expect(has('sharp')).toBe(true) // 7 of 8
    const half = scoreStudent(SEGS, map(prog('s1', 12, { mastered_at: 'x' })), [att('s1', 1, 4)], 100)
    expect(half.badges.filter((b) => ['day0', 'full_class', 'sharp'].includes(b.key)).some((b) => b.earned)).toBe(false)
  })
  it('ranks real participants only, masks names, and breaks ties on first-attempt accuracy', () => {
    const a = scoreStudent(SEGS, map(prog('s1', 12, { mastered_at: 'x' })), [att('s1', 1, 4)], 100)
    const b = scoreStudent(SEGS, map(prog('s1', 12, { mastered_at: 'x' })), [att('s1', 1, 2), att('s1', 2, 4)], 100)
    const none = scoreStudent(SEGS, map(prog('s1', 12)), [], 100) // watched, never submitted → not listed
    const board = rankXpBoard([{ userId: 'b', name: 'Bala Kumar', r: b }, { userId: 'n', name: 'No One', r: none }, { userId: 'a', name: 'Anandha Murugan', r: a }], 'b')
    expect(board.map((e) => e.name)).toEqual(['Anandha M.', 'Bala K.'])
    expect(board[1]).toMatchObject({ rank: 2, isMe: true, firstAttemptPct: 50 })
  })
})

import { climbState, rankAfterDays, starsFor } from '@/src/lib/day0/rewards'

describe('The Climb', () => {
  it('starts on the start line and ends at #1 on the last day', () => {
    expect(rankAfterDays(40000, 40, 0)).toBe(40000)
    expect(rankAfterDays(40000, 40, 1)).toBe(39000)
    expect(rankAfterDays(40000, 40, 39)).toBe(1000)
    expect(rankAfterDays(40000, 40, 40)).toBe(1)
    expect(rankAfterDays(40000, 40, 99)).toBe(1)
  })
  it('splits a day evenly across its levels, whatever their number', () => {
    const none = climbState(40000, 40, [0, 0, 0])
    expect(none).toMatchObject({ rank: 40000, passed: 0, perDay: 1000, perLevel: [333, 333, 334], rankAfterDay: 39000 })
    expect(climbState(40000, 40, [3, 0, 0]).rank).toBe(39667)
    expect(climbState(40000, 40, [3, 3, 3])).toMatchObject({ rank: 39000, passed: 1000, missed: 0 })
    expect(climbState(40000, 40, [3, 3, 3, 3, 3]).rank).toBe(39000)
  })
  it('pays the full share only for a first-attempt clear: accountability, not attendance', () => {
    const c = climbState(40000, 40, [2, 3, 1]) // 333×0.75 + 333 + 334×0.5
    expect(c.gained).toEqual([250, 333, 167])
    expect(c).toMatchObject({ passed: 750, missed: 250, rank: 39250, cleared: 3 })
    expect(climbState(40000, 40, [1, 0, 0])).toMatchObject({ passed: 167, missed: 166, cleared: 1 })
  })
  it('the last day lands exactly on #1 only with every level cleared first time', () => {
    expect(climbState(40000, 40, [3, 3, 3, 3], 40).rank).toBe(1)
    expect(climbState(12345, 7, [3, 3], 7).rank).toBe(1)
    expect(climbState(40000, 40, [3, 2], 40).rank).toBeGreaterThan(1)
  })
  it('gives 3, 2 or 1 stars by the attempt that cleared the level', () => {
    expect([null, 1, 2, 3, 7].map(starsFor)).toEqual([0, 3, 2, 1, 1])
  })
})

describe('Day 0 rewards regulation', () => {
  it('pays nothing for opening the notes and closing them at once', () => {
    const peek = scoreStudent(SEGS, map(prog('s1', 0, { notes_open_count: 5, notes_seconds: 12 })), [], 100)
    expect(peek.xp).toBe(0)
    const read = scoreStudent(SEGS, map(prog('s1', 0, { notes_open_count: 1, notes_seconds: 60 })), [], 100)
    expect(read.xp).toBe(XP.notesOpened)
  })
})
