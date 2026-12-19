/**
 * Tournament lessons — who may open one, and what a finished lesson writes to
 * the tournament. The lesson itself (video gate, papers, retries) is run by the
 * segment engine in src/lib/day0; a lesson's group there is its topic code.
 * Server-only.
 */
import { NextRequest, NextResponse } from 'next/server'
import type { User } from '@supabase/supabase-js'
import type { Day0Config } from '@/src/lib/day0/config'
import { loadProgress, loadSegAttempts, loadSegments } from '@/src/lib/day0/ramya-server'
import { day0Db, getAuthUser, loadConfig } from '@/src/lib/day0/server'
import { dateOfDay, dayOn, istDate } from './calendar'

interface TaskRow { id: string; course_key: string; day_no: number; code: string; title: string; status: string }
interface CourseRow { key: string; days: number; starts_on: string | null; pause_dates: string[] | null; trial_days: number; is_published: boolean }
export interface LessonAccess { task: TaskRow; course: CourseRow; taskDate: string }

/** May this student open the lesson with this topic code right now? */
export async function lessonAccess(userId: string, code: string, nowMs: number): Promise<LessonAccess | { error: string; status: number }> {
  const db = day0Db()
  const { data: t } = await db.from('tournament_tasks').select('id, course_key, day_no, code, title, status').eq('code', code).in('kind', ['class', 'science']).limit(1).maybeSingle()
  const task = t as TaskRow | null
  if (!task) return { error: 'There is no such lesson.', status: 404 }
  const [{ data: c }, { data: e }, { data: p }] = await Promise.all([
    db.from('tournament_courses').select('key, days, starts_on, pause_dates, trial_days, is_published').eq('key', task.course_key).maybeSingle(),
    db.from('tournament_entries').select('user_id').eq('user_id', userId).eq('course_key', task.course_key).maybeSingle(),
    db.from('profiles').select('payment_verified').eq('id', userId).maybeSingle(),
  ])
  const course = c as CourseRow | null
  if (!course || !course.is_published || !course.starts_on) return { error: 'This tournament is not open.', status: 404 }
  if (!e) return { error: 'Enter the tournament first.', status: 403 }
  if (task.status !== 'ready') return { error: 'This lesson is not loaded yet.', status: 409 }
  const today = dayOn(course.starts_on, course.pause_dates ?? [], course.days, istDate(nowMs))
  // The trial days open together on Day 1; after them, one day opens each day. Earlier days stay open for catching up.
  const openThrough = today >= 1 ? Math.max(today, course.trial_days) : 0
  if (task.day_no > openThrough) return { error: today < 1 ? 'The tournament has not started yet.' : `This lesson opens on Day ${task.day_no}.`, status: 409 }
  const paid = (p as { payment_verified?: boolean } | null)?.payment_verified === true
  if (task.day_no > course.trial_days && !paid) return { error: 'The trial has ended. Continue to payment to open this lesson.', status: 402 }
  return { task, course, taskDate: dateOfDay(course.starts_on, course.pause_dates ?? [], task.day_no) }
}

/** Route guard for the segment engine when the segment belongs to a tournament lesson. */
export async function requireLesson(request: NextRequest, code: string): Promise<NextResponse | { user: User; config: Day0Config; access: LessonAccess }> {
  const user = await getAuthUser(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const access = await lessonAccess(user.id, code, Date.now())
  if ('error' in access) return NextResponse.json({ error: access.error }, { status: access.status })
  const { config } = await loadConfig()
  return { user, config, access }
}

/**
 * Write what the engine's own records say about this lesson into the tournament.
 * - first_score: first-attempt marks over all the lesson's parts, written once, when every part has a first attempt.
 * - cleared_at: when the last part was cleared; cleared_on_day if that was by the lesson's own calendar day (India time).
 * Both are read from stored attempts and progress rows, never from the browser.
 */
export async function recordLessonResult(userId: string, code: string, nowMs: number): Promise<void> {
  const access = await lessonAccess(userId, code, nowMs)
  if ('error' in access) return
  const db = day0Db()
  const [segments, progress, attempts, { data: have }] = await Promise.all([
    loadSegments(code), loadProgress(userId), loadSegAttempts(userId),
    db.from('tournament_results').select('first_score, cleared_at, attempts').eq('user_id', userId).eq('task_id', access.task.id).maybeSingle(),
  ])
  if (segments.length === 0) return
  const row = have as { first_score: number | null; cleared_at: string | null; attempts: number } | null
  const submitted = attempts.filter((a) => a.submitted_at && segments.some((s) => s.key === a.segment_key))
  const firsts = segments.map((s) => submitted.find((a) => a.segment_key === s.key && a.attempt_no === 1))
  const patch: Record<string, unknown> = { user_id: userId, task_id: access.task.id, attempts: submitted.length }
  if (row?.first_score == null && firsts.every((a) => !!a)) {
    const correct = firsts.reduce((n, a) => n + (a!.correct ?? 0), 0), total = firsts.reduce((n, a) => n + (a!.total ?? 0), 0)
    if (total > 0) {
      patch.first_score = Math.round((correct / total) * 10000) / 10000
      patch.first_at = firsts.map((a) => a!.submitted_at!).sort().pop()
    }
  }
  const masteredAt = segments.map((s) => progress.get(s.key)?.mastered_at ?? null)
  if (!row?.cleared_at && masteredAt.every((m) => !!m)) {
    const clearedAt = (masteredAt as string[]).sort().pop()!
    patch.cleared_at = clearedAt
    // On time = cleared by the lesson's own day. A trial lesson is on time until the day after the last
    // trial day: the whole trial pack is open together, and a late joiner gets one extra day to catch up.
    const { course, task } = access
    const due = task.day_no <= course.trial_days ? dateOfDay(course.starts_on!, course.pause_dates ?? [], Math.min(course.days, course.trial_days + 1)) : access.taskDate
    patch.cleared_on_day = istDate(Date.parse(clearedAt)) <= due
  }
  await db.from('tournament_results').upsert(patch, { onConflict: 'user_id,task_id' })
}
