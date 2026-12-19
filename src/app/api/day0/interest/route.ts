/**
 * POST /api/day0/interest
 *
 * Records that a Day 0 student wants to join the cohort.
 *
 *   { action: 'interest', note?: string }  — "I'm interested" (lead for follow-up)
 *   { action: 'enroll_click' }             — pressed JOIN THE UPCOMING COHORT
 *
 * Returns the enrolment link from settings. Payment itself stays with the
 * existing /payment flow; a student is only marked "enrolled" by an admin
 * (or by that flow) — never by this route.
 */
import { NextRequest, NextResponse } from 'next/server'
import { rateLimit } from '@/src/lib/rate-limit'
import { day0Db, json, logDay0Event, requireParticipant } from '@/src/lib/day0/server'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const ctx = await requireParticipant(request)
  if (ctx instanceof NextResponse) return ctx
  const { user, config, participant } = ctx

  const limiter = await rateLimit(`day0-interest:${user.id}`, { limit: 20, window: '10 m' })
  if (!limiter.success) return json({ error: 'Too many requests.' }, 429)

  const body = (await request.json().catch(() => ({}))) as { action?: unknown; note?: unknown }
  const now = new Date().toISOString()
  const db = day0Db()

  if (body.action === 'interest') {
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : ''
    await db.from('day0_participants').update({
      cohort_interest_at: participant.cohort_interest_at ?? now,
      ...(note ? { cohort_interest_note: note } : {}),
    }).eq('user_id', user.id)
  } else if (body.action === 'enroll_click') {
    await db.from('day0_participants').update({
      enroll_clicked_at: participant.enroll_clicked_at ?? now,
      cohort_interest_at: participant.cohort_interest_at ?? now,
    }).eq('user_id', user.id)
    if (!participant.enroll_clicked_at) await logDay0Event('enroll_clicked', { userId: user.id })
  } else {
    return json({ error: 'Invalid request' }, 400)
  }

  return json({ ok: true, enrollUrl: config.cohort.enrollUrl || '/payment' })
}
