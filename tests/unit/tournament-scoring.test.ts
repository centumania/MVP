import { describe, expect, it } from 'vitest'
import { centumIndex, paperIndex, settleRefunds, slabFor, type DayRecord, type RefundEntry, type TaskRecord, type TestRecord } from '@/src/lib/tournament/scoring'

const tasks = (n: number, t: Partial<TaskRecord> = {}): TaskRecord[] => Array.from({ length: n }, () => ({ due: true, done: 'on_day', firstScore: 1, ...t }))
const days = (pattern: string): DayRecord[] => [...pattern].map((c) => ({ due: c !== '.', full: c === 'x' }))   // x full day, o broken day, . not yet due
const tests = (n: number, t: Partial<TestRecord> = {}): TestRecord[] => Array.from({ length: n }, () => ({ due: true, attended: true, score: 1, ...t }))

describe('paperIndex', () => {
  it('is half course work and half daily test, 100 for perfect work', () => {
    const ix = paperIndex(tasks(60), days('x'.repeat(30)), tests(30))
    expect(ix.final).toBe(100)
    expect(ix.parts).toEqual({ completion: 20, accuracy: 20, consistency: 10, attendance: 25, testAccuracy: 25 })
  })
  it('scores full discipline with 70% marks at 86.5', () => {
    // 20 + 14 + 10 from the course, 25 + 17.5 from the daily test
    expect(paperIndex(tasks(60, { firstScore: 0.7 }), days('x'.repeat(30)), tests(30, { score: 0.7 })).final).toBe(86.5)
  })
  it('loses a missed test slot for good: no attendance and no marks for it', () => {
    const t = [...tests(27), ...tests(3, { attended: false, score: null })]
    const ix = paperIndex(tasks(60), days('x'.repeat(30)), t)
    expect(ix.parts.attendance).toBe(22.5); expect(ix.parts.testAccuracy).toBe(22.5); expect(ix.final).toBe(95)
  })
  it('measures consistency by the longest unbroken streak', () => {
    // one broken day in the middle of 30 leaves a longest streak of 15
    const ix = paperIndex(tasks(60), days('x'.repeat(15) + 'o' + 'x'.repeat(14)), tests(30))
    expect(ix.streak).toEqual({ current: 14, longest: 15 }); expect(ix.parts.consistency).toBe(5)
  })
  it('counts a task cleared late at half its completion points', () => {
    expect(paperIndex(tasks(40, { done: 'late' }), days('o'.repeat(20)), tests(20)).parts.completion).toBe(10)
  })
  it('reports the index so far and what is still reachable', () => {
    const notDue = { due: false, done: null, firstScore: null } as const
    // day 1 of 4 done perfectly
    const a = paperIndex([...tasks(1), ...tasks(3, notDue)], days('x...'), [...tests(1), ...tests(3, { due: false, attended: false, score: null })])
    expect(a.now).toBe(100); expect(a.reachable).toBe(100); expect(a.final).toBe(25)
    // day 1 skipped altogether: its test is gone, its streak day is gone, the task can only be done late
    const b = paperIndex([...tasks(1, { done: null, firstScore: null }), ...tasks(3, notDue)], days('o...'), [...tests(1, { attended: false, score: null }), ...tests(3, { due: false, attended: false, score: null })])
    expect(b.now).toBe(0); expect(b.reachable).toBe(82.5)
  })
})

describe('refund', () => {
  const e = (userId: string, centum: number, o: Partial<RefundEntry> = {}): RefundEntry =>
    ({ userId, centum, missedP1: 0, missedP2: 0, mocksTaken: 6, mocksScheduled: 6, feePaise: 399900, mockAvg: 0.7, avgSubmitMs: 0, ...o })

  it('maps the Centum Index to the approved slabs', () => {
    expect([77.9, 78, 84.9, 85, 91.9, 92].map(slabFor)).toEqual([0, 25, 25, 50, 50, 100])
    expect(centumIndex(90, 80)).toBe(85)
  })
  it('pays the slab to everyone who qualifies while the pool lasts', () => {
    const r = settleRefunds([e('a', 93), e('b', 86), e('c', 80), e('d', 70)], 10_000_000)
    expect(r.map((x) => x.pct)).toEqual([100, 50, 25, 0])
    expect(r[0].amountPaise).toBe(399900); expect(r[1].basis).toBe('slab'); expect(r[3].basis).toBe('none')
  })
  it('refuses anyone below the floor, whatever the index', () => {
    const r = settleRefunds([e('a', 95, { missedP2: 3 }), e('b', 95, { mocksTaken: 5 })], 10_000_000)
    expect(r.every((x) => x.pct === 0 && x.basis === 'none')).toBe(true)
  })
  it('falls back to leaderboard ranks when the slabs exceed the pool', () => {
    const many = Array.from({ length: 10 }, (_, i) => e(`u${i}`, 95 - i * 0.1))       // ten students all in the 100% slab
    const r = settleRefunds(many, 3 * 399900)                                          // pool of exactly three fees
    expect(r.map((x) => x.pct)).toEqual([100, 50, 50, 25, 25, 25, 25, 0, 0, 0])
    expect(r.reduce((s, x) => s + x.amountPaise, 0)).toBe(3 * 399900)
    expect(r[0].basis).toBe('rank')
  })
  it('stops paying when a small pool is empty and breaks ties by mock average', () => {
    const r = settleRefunds([e('a', 93, { mockAvg: 0.6 }), e('b', 93, { mockAvg: 0.9 }), e('c', 93)], 399900)
    expect(r.find((x) => x.userId === 'b')!.pct).toBe(100)
    expect(r.reduce((s, x) => s + x.amountPaise, 0)).toBe(399900)
  })
})
