/**
 * GET /api/tournament/lesson?code=POL-01
 *
 * One tournament lesson for the signed-in student: its parts with the student's
 * server-verified progress. Never a question or an answer key — papers are
 * served by /api/day0/ramya, which applies the same access rules.
 */
import { NextRequest, NextResponse } from 'next/server'
import { buildRewards, buildSegmentViews } from '@/src/lib/day0/ramya-server'
import { day0Db, json } from '@/src/lib/day0/server'
import { watermarkFor } from '@/src/lib/video-links'
import { recordLessonResult, requireLesson } from '@/src/lib/tournament/lesson'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const code = (request.nextUrl.searchParams.get('code') ?? '').slice(0, 24)
  if (!/^[A-Za-z0-9-]+$/.test(code)) return json({ error: 'There is no such lesson.' }, 404)
  const ctx = await requireLesson(request, code)
  if (ctx instanceof NextResponse) return ctx
  const { user, config, access } = ctx
  // A paper that timed out while the student was away is closed inside buildSegmentViews; keep the tournament in step.
  const segments = await buildSegmentViews(user.id, config, code)
  await recordLessonResult(user.id, code, Date.now())
  // The student's own details, laid over the video so a recording can be traced to its account.
  const { data: me } = await day0Db().from('profiles').select('name, phone, registration_number').eq('id', user.id).maybeSingle()
  return json({
    code, title: access.task.title, day: access.task.day_no, date: access.taskDate, course: access.course.key,
    watermark: watermarkFor({ id: user.id, ...(me as { name?: string | null; phone?: string | null; registration_number?: string | null } | null ?? {}) }),
    minWatchPct: config.segmentMinWatchPct, segments, rewards: await buildRewards(user.id, config, code),
  })
}
