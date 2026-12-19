/**
 * Tournament calendar: which study day a calendar date is. Days are counted in
 * India time; a paused date (an exam day, say) is skipped, so the day numbers
 * after it move one calendar day later. Pure functions.
 */
const DAY_MS = 86_400_000
const IST_OFFSET_MS = 5.5 * 3_600_000

/** The calendar date in India for an instant, as YYYY-MM-DD. */
export const istDate = (ms: number) => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10)
/** Minutes past midnight in India for an instant. */
export const istMinutes = (ms: number) => { const d = new Date(ms + IST_OFFSET_MS); return d.getUTCHours() * 60 + d.getUTCMinutes() }
/**
 * How a task cleared at `ms` counts for a task scheduled on `taskDate`: inside
 * the daily window, the same day outside it, or late. With no window the whole
 * day is the window.
 */
export function clearedAs(ms: number, taskDate: string, window: { start: string; end: string } | null): 'in_window' | 'on_day' | 'late' {
  if (istDate(ms) !== taskDate) return 'late'
  if (!window) return 'in_window'
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  const m = istMinutes(ms)
  return m >= mins(window.start) && m < mins(window.end) ? 'in_window' : 'on_day'
}
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`)

/** The calendar date of study day `dayNo` (1-based). */
export function dateOfDay(startsOn: string, pauses: string[], dayNo: number): string {
  const skip = new Set(pauses)
  let t = utc(startsOn), n = 0
  for (;;) {
    const d = new Date(t).toISOString().slice(0, 10)
    if (!skip.has(d) && ++n === dayNo) return d
    t += DAY_MS
  }
}

/**
 * The study day running on a calendar date: 0 before Day 1, days + 1 once the
 * course is over. On a paused date it is the last day that has started.
 */
export function dayOn(startsOn: string, pauses: string[], days: number, today: string): number {
  if (today < startsOn) return 0
  const skip = new Set(pauses)
  let n = 0
  for (let t = utc(startsOn); t <= utc(today); t += DAY_MS) if (!skip.has(new Date(t).toISOString().slice(0, 10))) n++
  return Math.min(n, days + 1)
}
