import { describe, expect, it } from 'vitest'
import { gradeSitting, slotPhase, toDailyStudentQuestion } from '@/src/lib/tournament/daily'

const W = { start: '07:00', end: '07:30' }
const ist = (hhmm: string) => Date.parse(`2026-12-20T${hhmm}:00+05:30`)

describe('7 AM test', () => {
  it('knows where the slot stands, on India time', () => {
    expect(slotPhase(ist('06:59'), '2026-12-20', W)).toMatchObject({ phase: 'before', opensInS: 60 })
    expect(slotPhase(ist('07:00'), '2026-12-20', W)).toMatchObject({ phase: 'open', closesInS: 1800 })
    expect(slotPhase(ist('07:29'), '2026-12-20', W).phase).toBe('open')
    expect(slotPhase(ist('07:30'), '2026-12-20', W)).toMatchObject({ phase: 'closed', closesInS: 0 })
  })
  it('gives +1 for a correct answer, −0.25 for a wrong one and nothing for a blank or a bad value', () => {
    const keys = new Map([['a', 1], ['b', 2], ['c', 0]])
    expect(gradeSitting(['a', 'b', 'c'], { a: 1, b: 3 }, keys)).toEqual({ score: 0.75, total: 3 })
    expect(gradeSitting(['a', 'b', 'c'], { a: 1, b: 2, c: 0 }, keys)).toEqual({ score: 3, total: 3 })
    expect(gradeSitting(['a', 'b', 'c'], { a: 0, b: 0, c: 1 }, keys)).toEqual({ score: -0.75, total: 3 })
    expect(gradeSitting(['a'], { a: '1' as unknown as number, z: 1 }, keys)).toEqual({ score: 0, total: 1 })
  })
  it('never sends the key, and shuffles options the same way for the same student and day', () => {
    const q = { id: 'x', paper: 'p2' as const, qtype: 'statement', question: 'Q', options: ['a', 'b', 'c', 'd'] }
    const s = toDailyStudentQuestion(q, 'u1:2026-12-20')
    expect(JSON.stringify(s)).not.toMatch(/correct|explanation/)
    expect(s.options.map((o) => o.k).sort()).toEqual([0, 1, 2, 3])
    expect(toDailyStudentQuestion(q, 'u1:2026-12-20')).toEqual(s)
  })
})
