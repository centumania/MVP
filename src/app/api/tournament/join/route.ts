/**
 * POST /api/tournament/join  { course: 'p1' | 'p2' }
 *
 * Enters the signed-in student into a course. The server checks the closing
 * time: once the cohort has closed, no one new can enter.
 */
import { NextRequest } from 'next/server'
import { getAuthUser, json } from '@/src/lib/day0/server'
import { joinCourse } from '@/src/lib/tournament/server'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request)
  if (!user) return json({ error: 'Sign in to enter the tournament.' }, 401)
  const body = (await request.json().catch(() => ({}))) as { course?: unknown }
  if (body.course !== 'p1' && body.course !== 'p2') return json({ error: 'Unknown course.' }, 400)
  const r = await joinCourse(user.id, body.course, Date.now())
  return r.ok ? json({ ok: true }) : json({ error: r.error }, r.status)
}
