import { describe, expect, it } from 'vitest'
import { clearedAs, dateOfDay, dayOn, istDate } from '@/src/lib/tournament/calendar'

describe('tournament calendar', () => {
  it('counts study days from Day 1 in India time', () => {
    expect(dayOn('2026-12-21', [], 30, '2026-12-20')).toBe(0)
    expect(dayOn('2026-12-21', [], 30, '2026-12-21')).toBe(1)
    expect(dateOfDay('2026-12-21', [], 30)).toBe('2027-01-19')
    expect(dayOn('2026-12-21', [], 30, '2027-01-25')).toBe(31)
    expect(dateOfDay('2026-12-21', [], 34)).toBe('2027-01-23')   // Paper II's last day, before the 24 Jan exam
    expect(istDate(Date.parse('2026-12-20T19:00:00Z'))).toBe('2026-12-21')   // 00:30 on the 21st in India
  })
  it('sorts a cleared task into the window, the day, or late', () => {
    const w = { start: '06:00', end: '07:00' }, at = (t: string) => Date.parse(`2026-12-21T${t}:00+05:30`)
    expect(clearedAs(at('06:00'), '2026-12-21', w)).toBe('in_window')
    expect(clearedAs(at('06:59'), '2026-12-21', w)).toBe('in_window')
    expect(clearedAs(at('07:00'), '2026-12-21', w)).toBe('on_day')
    expect(clearedAs(at('05:59'), '2026-12-21', w)).toBe('on_day')
    expect(clearedAs(at('06:30'), '2026-12-20', w)).toBe('late')
    expect(clearedAs(at('23:50'), '2026-12-21', null)).toBe('in_window')
  })
  it('skips a paused date, so later days move one calendar day on', () => {
    const pause = ['2027-01-24']
    expect(dateOfDay('2026-12-21', pause, 34)).toBe('2027-01-23')
    expect(dateOfDay('2026-12-21', pause, 35)).toBe('2027-01-25')
    expect(dayOn('2026-12-21', pause, 35, '2027-01-24')).toBe(34)
    expect(dayOn('2026-12-21', pause, 35, '2027-01-25')).toBe(35)
  })
})
