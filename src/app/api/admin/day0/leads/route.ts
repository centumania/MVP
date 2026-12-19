/**
 * PATCH /api/admin/day0/leads   { userId, enrolled: boolean }
 *
 * Marks a Day 0 student as enrolled in the cohort (or undoes it). Payment is a
 * manual UPI check today, so this is the one place a "successful enrolment" is
 * recorded for the Day 0 funnel. It does NOT change profiles.payment_verified
 * — that stays with the existing Payments admin page.
 */
import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/src/lib/admin'
import { auditDay0, day0Db, json, logDay0Event } from '@/src/lib/day0/server'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function PATCH(request: NextRequest) {
  const ctx = await requireAdmin(request)
  if (ctx instanceof NextResponse) return ctx
  const body = (await request.json().catch(() => ({}))) as { userId?: unknown; enrolled?: unknown }
  if (typeof body.userId !== 'string' || !UUID.test(body.userId) || typeof body.enrolled !== 'boolean') {
    return json({ error: 'Invalid request' }, 400)
  }
  const db = day0Db()
  const { data: before } = await db.from('day0_participants').select('enrolled_at').eq('user_id', body.userId).maybeSingle()
  if (!before) return json({ error: 'Student not found.' }, 404)

  const enrolledAt = body.enrolled ? (before.enrolled_at ?? new Date().toISOString()) : null
  const { error } = await db.from('day0_participants')
    .update({ enrolled_at: enrolledAt, enrolled_marked_by: body.enrolled ? ctx.userId : null }).eq('user_id', body.userId)
  if (error) return json({ error: 'Could not update the student.' }, 500)

  if (body.enrolled && !before.enrolled_at) await logDay0Event('enrolled', { userId: body.userId })
  if (!body.enrolled && before.enrolled_at) {
    await db.from('day0_events').delete().eq('event_name', 'enrolled').eq('user_id', body.userId)
  }
  await auditDay0(ctx.userId, body.enrolled ? 'day0_mark_enrolled' : 'day0_unmark_enrolled', {}, body.userId)
  return json({ ok: true, enrolledAt })
}
