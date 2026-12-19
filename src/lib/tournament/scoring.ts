/**
 * Tournament scoring: the Paper I Index, the Paper II Index, the Centum Index
 * that combines them, and the refund rule (see docs/TOURNAMENT-RULES-AND-SCHEDULE.md).
 * Pure functions over stored records: nothing here reads a clock, a database
 * or the browser.
 *
 * Owner's model (18 Dec 2026): each paper's index is built separately, half
 * from the course itself and half from the daily test.
 *   Course half (50): segments completed, first-attempt accuracy, and
 *     consistency measured by the streak.
 *   Daily-test half (50): attendance at the one cohort test slot each morning,
 *     and the marks in it. There is no second sitting: a missed slot is lost.
 */

export type PaperKey = 'p1' | 'p2'

/** Points each part of a paper's index is worth. They add up to 100. */
export const WEIGHTS = {
  completion: 20,     // course: tasks cleared on their own day
  accuracy: 20,       // course: first-attempt accuracy on the tasks
  consistency: 10,    // course: longest unbroken streak of full days
  attendance: 25,     // daily test: sat in the cohort slot
  testAccuracy: 25,   // daily test: marks, after negative marking
} as const
/** A task cleared after its own day earns this share of its completion points. */
export const LATE_SHARE = 0.5

/** One scheduled course task (a segment, a topic test, a drill). */
export interface TaskRecord {
  due: boolean                 // its day has arrived
  done: 'on_day' | 'late' | null
  firstScore: number | null    // first-attempt mark as a share 0..1; null = not attempted
}
/** One study day, in order. full = every task of that day was cleared on that day. */
export interface DayRecord { due: boolean; full: boolean }
/** One daily test (a mock day's test is the mock). attended = submitted inside the cohort slot. */
export interface TestRecord { due: boolean; attended: boolean; score: number | null }

export interface PaperIndex {
  now: number        // points earned so far ÷ points that were on offer so far, ×100
  reachable: number  // the final index if everything still open is done perfectly
  final: number      // points earned out of 100 (what the index is when the course ends)
  streak: { current: number; longest: number }
  parts: { completion: number; accuracy: number; consistency: number; attendance: number; testAccuracy: number }
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
const r1 = (n: number) => Math.round(n * 10) / 10

export function paperIndex(tasks: TaskRecord[], days: DayRecord[], tests: TestRecord[]): PaperIndex {
  const W = WEIGHTS
  const perC = tasks.length ? W.completion / tasks.length : 0
  const perA = tasks.length ? W.accuracy / tasks.length : 0
  const perAtt = tests.length ? W.attendance / tests.length : 0
  const perTA = tests.length ? W.testAccuracy / tests.length : 0
  const perDay = days.length ? W.consistency / days.length : 0

  let completion = 0, accuracy = 0, attendance = 0, testAccuracy = 0, dueMax = 0, open = 0
  for (const t of tasks) {
    completion += perC * (t.done === 'on_day' ? 1 : t.done === 'late' ? LATE_SHARE : 0)
    accuracy += perA * clamp01(t.firstScore ?? 0)
    if (t.due) {
      dueMax += perC + perA
      // a due task left untouched can still be cleared late, and its first attempt is still unused
      if (t.done === null) open += perC * LATE_SHARE + (t.firstScore === null ? perA : 0)
    } else open += perC + perA
  }
  for (const x of tests) {
    if (x.attended) { attendance += perAtt; testAccuracy += perTA * clamp01(x.score ?? 0) }
    if (x.due) dueMax += perAtt + perTA
    else open += perAtt + perTA              // a missed slot is gone: nothing stays open for it
  }
  // Streak: the longest run of full days so far, and the run still alive today.
  let longest = 0, run = 0, dueDays = 0
  for (const d of days) {
    if (!d.due) break
    dueDays++
    run = d.full ? run + 1 : 0
    longest = Math.max(longest, run)
  }
  const consistency = perDay * longest
  dueMax += perDay * dueDays
  const bestLongest = Math.max(longest, run + (days.length - dueDays))

  const earned = completion + accuracy + attendance + testAccuracy
  return {
    now: dueMax > 0 ? r1(((earned + consistency) / dueMax) * 100) : 0,
    reachable: r1(Math.min(100, earned + open + perDay * bestLongest)),
    final: r1(earned + consistency),
    streak: { current: run, longest },
    parts: { completion: r1(completion), accuracy: r1(accuracy), consistency: r1(consistency), attendance: r1(attendance), testAccuracy: r1(testAccuracy) },
  }
}

/** The two papers weigh the same, as they do in the exam. */
export const centumIndex = (p1: number, p2: number) => r1((p1 + p2) / 2)

// ── Refund ───────────────────────────────────────────────────────────────────
export const SLABS: { min: number; pct: 100 | 50 | 25 }[] = [{ min: 92, pct: 100 }, { min: 85, pct: 50 }, { min: 78, pct: 25 }]
export const MAX_MISSED_DAYS = 2
/** When the pool cannot pay the slabs, the leaderboard pays these, in rank order. */
export const RANK_PAYOUT = [100, 50, 50, 25, 25, 25, 25] as const

export const slabFor = (centum: number): 0 | 25 | 50 | 100 => SLABS.find((s) => centum >= s.min)?.pct ?? 0

export interface RefundEntry {
  userId: string
  centum: number            // final Centum Index
  missedP1: number          // days with nothing done, per course
  missedP2: number
  mocksTaken: number
  mocksScheduled: number
  feePaise: number          // what the student paid, in paise
  mockAvg: number           // tie-break 1: higher wins
  avgSubmitMs: number       // tie-break 2: earlier average submission wins
}
export interface RefundResult { userId: string; pct: number; amountPaise: number; basis: 'slab' | 'rank' | 'none'; reason: string }

export function meetsFloor(e: RefundEntry): string | null {
  if (e.missedP1 > MAX_MISSED_DAYS) return `Missed ${e.missedP1} days in Paper I (limit ${MAX_MISSED_DAYS}).`
  if (e.missedP2 > MAX_MISSED_DAYS) return `Missed ${e.missedP2} days in Paper II (limit ${MAX_MISSED_DAYS}).`
  if (e.mocksTaken < e.mocksScheduled) return `Took ${e.mocksTaken} of ${e.mocksScheduled} mocks.`
  return null
}

/**
 * Settle a cohort. Everyone who meets the floor and reaches a slab is paid the
 * slab — unless those refunds add up to more than the pool. Then the slabs are
 * set aside and the leaderboard pays the qualifiers in rank order (100%, 50%,
 * 50%, 25% ×4) until the pool is empty.
 */
export function settleRefunds(entries: RefundEntry[], poolPaise: number): RefundResult[] {
  const out = new Map<string, RefundResult>()
  const qualified: RefundEntry[] = []
  for (const e of entries) {
    const fail = meetsFloor(e)
    const pct = slabFor(e.centum)
    if (fail) out.set(e.userId, { userId: e.userId, pct: 0, amountPaise: 0, basis: 'none', reason: fail })
    else if (pct === 0) out.set(e.userId, { userId: e.userId, pct: 0, amountPaise: 0, basis: 'none', reason: `Centum Index ${e.centum} is below ${SLABS[SLABS.length - 1].min}.` })
    else qualified.push(e)
  }
  const slabTotal = qualified.reduce((s, e) => s + Math.round((e.feePaise * slabFor(e.centum)) / 100), 0)
  if (slabTotal <= poolPaise) {
    for (const e of qualified) {
      const pct = slabFor(e.centum)
      out.set(e.userId, { userId: e.userId, pct, amountPaise: Math.round((e.feePaise * pct) / 100), basis: 'slab', reason: `Centum Index ${e.centum}.` })
    }
  } else {
    const ranked = [...qualified].sort((a, b) => b.centum - a.centum || b.mockAvg - a.mockAvg || a.avgSubmitMs - b.avgSubmitMs || a.userId.localeCompare(b.userId))
    let left = Math.max(0, poolPaise)
    ranked.forEach((e, i) => {
      const pct = RANK_PAYOUT[i] ?? 0
      const amount = Math.min(left, Math.round((e.feePaise * pct) / 100)); left -= amount
      out.set(e.userId, amount > 0
        ? { userId: e.userId, pct, amountPaise: amount, basis: 'rank', reason: `Pool limit reached: paid by leaderboard rank ${i + 1}.` }
        : { userId: e.userId, pct: 0, amountPaise: 0, basis: 'none', reason: `Pool limit reached: rank ${i + 1} is outside the paid ranks.` })
    })
  }
  return entries.map((e) => out.get(e.userId)!)
}
