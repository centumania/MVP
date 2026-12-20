/**
 * Tournament — server-only. Builds what one student sees for both courses from
 * the stored schedule and their stored results. The tournament_* tables are
 * reached through the service-role client (RLS on, no policies). Never import
 * this file from a Client Component.
 */
import { day0Db } from '@/src/lib/day0/server'
import { clearedAs, dateOfDay, dayOn, istDate } from './calendar'
import { centumIndex, paperIndex, SLABS, slabFor, type DayRecord, type PaperIndex, type PaperKey, type TaskRecord, type TestRecord } from './scoring'

interface CourseRow {
  key: PaperKey; title: string; kind: 'tests' | 'segments'; days: number; starts_on: string | null; pause_dates: string[]
  trial_days: number; entry_closes_at: string | null; field_size: number; is_published: boolean
  window_start: string | null; window_end: string | null
}
interface DayRow { course_key: PaperKey; day_no: number; title: string; kind: string }
interface TaskRow { id: string; course_key: PaperKey; day_no: number; position: number; kind: string; code: string; title: string; status: string; counts_as: 'task' | 'mock' | 'daily' }
/** The 7 AM cohort test: the one test common to both papers, on the previous day's topics. One mark. */
interface DailyRow { test_date: string; submitted_at: string; score: number | null; total: number | null }
interface ResultRow { task_id: string; first_score: number | null; cleared_at: string | null; cleared_on_day: boolean | null; cleared_in_window: boolean | null; attempts: number | null }

/** One day of a student's survival record, counted from their stored results. */
export interface DayStat {
  dayNo: number; date: string | null
  total: number; cleared: number; onTime: number      // the day's tasks: how many exist, are cleared, were cleared on time
  papers: number; retries: number                     // question papers submitted for the day's tasks, and how many of those were retries
  firstPct: number | null                             // first-attempt accuracy over the tasks attempted, 0..100
  test: { attended: boolean; score: number | null; total: number | null } | null   // that morning's 7 AM test; null when the day has none or it is still ahead
  status: 'survived' | 'late' | 'open' | 'missed'     // every task on time / every task, some late / still inside its time / its time has passed
}

export interface TaskView {
  id: string; position: number; kind: string; code: string; title: string
  open: boolean                       // content is loaded and approved
  state: 'cleared' | 'current' | 'locked'
}
export interface CourseView {
  key: PaperKey; title: string; kind: 'tests' | 'segments'; days: number
  startsOn: string | null; endsOn: string | null; trialDays: number; entryClosesAt: string | null; entryOpen: boolean
  fieldSize: number
  window: { start: string; end: string } | null   // the 7 AM test slot, India time
  testCovers: { code: string; title: string }[]   // this course's share of what this morning's common test asks about: yesterday's topics
  today: number                       // study day running now: 0 = not started, days + 1 = over
  room: number                        // the room shown: today, kept inside 1..days
  roomTitle: string; roomDate: string | null
  tasks: TaskView[]                   // the tasks of that room
  otherDays: { dayNo: number; title: string; date: string | null; tasks: TaskView[] }[]   // every other open day: the trial pack, and earlier days to catch up on
  joined: boolean
  needsPayment: boolean               // the room is past the trial and the student has not paid
  index: PaperIndex | null            // null until the student has joined
  record: DayStat[]                   // one row per day that has opened; empty until the student has joined
  rank: number                        // game rank on the field, from the index points earned
}
export interface TournamentState {
  signedIn: boolean
  courses: CourseView[]
  centum: { now: number; reachable: number; slabNow: number; nextSlab: { min: number; pct: number } | null } | null
  slabs: { min: number; pct: number }[]
}

/** The game rank: the whole field at 0 points, #1 at 100. */
export const rankFor = (fieldSize: number, points: number) => Math.max(1, Math.round(fieldSize - (fieldSize - 1) * (Math.min(100, Math.max(0, points)) / 100)))

export async function loadTournament(userId: string | null, nowMs: number, includeUnpublished = false): Promise<TournamentState> {
  const db = day0Db()
  const [{ data: c }, { data: d }, { data: t }] = await Promise.all([
    db.from('tournament_courses').select('*').order('key'),
    db.from('tournament_days').select('*'),
    db.from('tournament_tasks').select('*').order('position'),
  ])
  const courses = ((c ?? []) as CourseRow[]).filter((x) => x.is_published || includeUnpublished)
  const days = (d ?? []) as DayRow[], tasks = (t ?? []) as TaskRow[]

  let entries = new Set<string>(), results = new Map<string, ResultRow>(), paid = false
  const daily = new Map<string, DailyRow>()   // by date
  if (userId) {
    const [{ data: e }, { data: r }, { data: p }, { data: ds }] = await Promise.all([
      db.from('tournament_entries').select('course_key').eq('user_id', userId),
      db.from('tournament_results').select('task_id, first_score, cleared_at, cleared_on_day, cleared_in_window, attempts').eq('user_id', userId),
      db.from('profiles').select('payment_verified').eq('id', userId).maybeSingle(),
      db.from('tournament_daily_results').select('test_date, submitted_at, score, total').eq('user_id', userId),
    ])
    for (const row of (ds ?? []) as DailyRow[]) daily.set(row.test_date, row)
    entries = new Set(((e ?? []) as { course_key: string }[]).map((x) => x.course_key))
    results = new Map(((r ?? []) as ResultRow[]).map((x) => [x.task_id, x]))
    paid = (p as { payment_verified?: boolean } | null)?.payment_verified === true
  }

  const todayDate = istDate(nowMs)
  const views: CourseView[] = courses.map((course) => {
    const today = course.starts_on ? dayOn(course.starts_on, course.pause_dates ?? [], course.days, todayDate) : 0
    const room = Math.min(course.days, Math.max(1, today))
    const mine = tasks.filter((x) => x.course_key === course.key)
    const joined = entries.has(course.key)

    const rec = (x: TaskRow) => results.get(x.id)
    // Course half: the course's own tasks (mocks included). Daily-test half: the one common
    // cohort test of each calendar day, counted as attended only if submitted inside the slot.
    const course_ = mine.filter((x) => x.counts_as !== 'daily')
    const slot = course.window_start && course.window_end ? { start: course.window_start.slice(0, 5), end: course.window_end.slice(0, 5) } : null
    const taskRecs: TaskRecord[] = course_.map((x) => {
      const r = rec(x)
      return { due: x.day_no <= today, done: r?.cleared_at ? (r.cleared_on_day ? 'on_day' : 'late') : null, firstScore: r?.first_score ?? null }
    })
    const dayRecs: DayRecord[] = Array.from({ length: course.days }, (_, i) => {
      const list = course_.filter((x) => x.day_no === i + 1)
      return { due: i + 1 <= today, full: list.length > 0 && list.every((x) => rec(x)?.cleared_at && rec(x)?.cleared_on_day) }
    })
    // The test on the morning of day N asks about day N−1, so the first test is on Day 2.
    const testRecs: TestRecord[] = Array.from({ length: Math.max(0, course.days - 1) }, (_, i) => {
      const dayNo = i + 2
      const date = course.starts_on ? dateOfDay(course.starts_on, course.pause_dates ?? [], dayNo) : null
      const row = date ? daily.get(date) : undefined
      const attended = !!row && !!date && clearedAs(Date.parse(row.submitted_at), date, slot) === 'in_window'
      return { due: dayNo <= today, attended, score: attended && row && row.score !== null && row.total ? Number(row.score) / row.total : null }
    })
    const index = joined ? paperIndex(taskRecs, dayRecs, testRecs) : null

    // Inside the trial pack every task is open at once; after it, a day's tasks open in order.
    const tasksOf = (dayNo: number): TaskView[] => {
      let unlocked = true
      return mine.filter((x) => x.day_no === dayNo).map((x) => {
        const cleared = !!rec(x)?.cleared_at
        const state: TaskView['state'] = cleared ? 'cleared' : unlocked || dayNo <= course.trial_days ? 'current' : 'locked'
        if (!cleared) unlocked = false
        return { id: x.id, position: x.position, kind: x.kind, code: x.code, title: x.title, open: x.status === 'ready', state }
      })
    }
    const roomTasks = tasksOf(room)
    const openThrough = today >= 1 ? Math.min(course.days, Math.max(today, course.trial_days)) : 0
    const otherDays = Array.from({ length: openThrough }, (_, i) => i + 1).filter((n) => n !== room && (n <= course.trial_days || paid)).map((n) => ({
      dayNo: n, title: days.find((x) => x.course_key === course.key && x.day_no === n)?.title ?? '',
      date: course.starts_on ? dateOfDay(course.starts_on, course.pause_dates ?? [], n) : null, tasks: tasksOf(n),
    }))
    // The survival record: a day is survived when every task of it was cleared on time.
    const inGrace = (dayNo: number) => dayNo >= today || (dayNo <= course.trial_days && today <= course.trial_days + 1)
    const record: DayStat[] = !joined ? [] : Array.from({ length: openThrough }, (_, i) => i + 1).map((dayNo) => {
      const list = course_.filter((x) => x.day_no === dayNo), recs = list.map(rec)
      const cleared = recs.filter((r) => r?.cleared_at).length, onTime = recs.filter((r) => r?.cleared_at && r.cleared_on_day).length
      const tried = recs.filter((r) => (r?.attempts ?? 0) > 0), firsts = recs.filter((r) => r?.first_score != null)
      const date = course.starts_on ? dateOfDay(course.starts_on, course.pause_dates ?? [], dayNo) : null
      const row = date ? daily.get(date) : undefined
      const sat = !!row && !!date && clearedAs(Date.parse(row.submitted_at), date, slot) === 'in_window'
      const testDue = dayNo >= 2 && !!date && (date < todayDate || (date === todayDate && (!!row || !slot || new Date(nowMs + 5.5 * 3600e3).toISOString().slice(11, 16) > slot.end)))
      const all = list.length > 0 && cleared === list.length
      return {
        dayNo, date, total: list.length, cleared, onTime,
        papers: tried.reduce((n, r) => n + (r!.attempts ?? 0), 0), retries: tried.reduce((n, r) => n + Math.max(0, (r!.attempts ?? 0) - 1), 0),
        firstPct: firsts.length ? Math.round((firsts.reduce((n, r) => n + Number(r!.first_score), 0) / firsts.length) * 100) : null,
        test: testDue ? { attended: sat, score: sat && row!.score !== null ? Number(row!.score) : null, total: sat ? row!.total : null } : null,
        status: all && onTime === list.length ? 'survived' : all ? 'late' : inGrace(dayNo) ? 'open' : 'missed',
      }
    })
    const closes = course.entry_closes_at ? Date.parse(course.entry_closes_at) : NaN
    return {
      key: course.key, title: course.title, kind: course.kind, days: course.days,
      startsOn: course.starts_on, endsOn: course.starts_on ? dateOfDay(course.starts_on, course.pause_dates ?? [], course.days) : null,
      trialDays: course.trial_days, entryClosesAt: course.entry_closes_at, entryOpen: !Number.isFinite(closes) || nowMs < closes,
      fieldSize: course.field_size, today, room,
      window: slot,
      testCovers: room >= 2 ? mine.filter((x) => x.day_no === room - 1 && x.kind !== 'mock').map((x) => ({ code: x.code, title: x.title.replace(/ — timed test$/, '') })) : [],
      roomTitle: days.find((x) => x.course_key === course.key && x.day_no === room)?.title ?? '',
      roomDate: course.starts_on ? dateOfDay(course.starts_on, course.pause_dates ?? [], room) : null,
      tasks: roomTasks, otherDays, joined, needsPayment: room > course.trial_days && !paid,
      index, record, rank: rankFor(course.field_size, index?.final ?? 0),
    }
  })

  const p1 = views.find((v) => v.key === 'p1')?.index, p2 = views.find((v) => v.key === 'p2')?.index
  let centum: TournamentState['centum'] = null
  if (p1 && p2) {
    const now = centumIndex(p1.now, p2.now), reachable = centumIndex(p1.reachable, p2.reachable)
    centum = { now, reachable, slabNow: slabFor(now), nextSlab: [...SLABS].reverse().find((s) => s.min > now && s.min <= reachable) ?? null }
  }
  return { signedIn: !!userId, courses: views, centum, slabs: SLABS }
}

/** Enter a course. Refused once the cohort has closed. */
export async function joinCourse(userId: string, key: string, nowMs: number): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const db = day0Db()
  const { data } = await db.from('tournament_courses').select('key, entry_closes_at, is_published').eq('key', key).maybeSingle()
  const course = data as { key: string; entry_closes_at: string | null; is_published: boolean } | null
  if (!course || !course.is_published) return { ok: false, status: 404, error: 'This tournament is not open.' }
  const { data: have } = await db.from('tournament_entries').select('user_id').eq('user_id', userId).eq('course_key', key).maybeSingle()
  if (have) return { ok: true }
  if (course.entry_closes_at && nowMs >= Date.parse(course.entry_closes_at)) return { ok: false, status: 403, error: 'Entry to this tournament has closed.' }
  const { error } = await db.from('tournament_entries').insert({ user_id: userId, course_key: key })
  return error ? { ok: false, status: 500, error: 'Could not enter the tournament. Try again.' } : { ok: true }
}
