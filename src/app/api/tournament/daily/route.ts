/**
 * GET  /api/tournament/daily  — today's 7 AM test for the signed-in student
 * POST /api/tournament/daily  — { action: 'start' } | { action: 'answer', id, choice } | { action: 'submit' }
 *
 * All timing is on the server's clock. No answer key is sent before the slot closes.
 */
import { NextRequest } from 'next/server'
import { getAuthUser, json } from '@/src/lib/day0/server'
import { dailyAct, dailyState, type DailyAction } from '@/src/lib/tournament/daily'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request)
  return json(await dailyState(user?.id ?? null, Date.now()))
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request)
  if (!user) return json({ error: 'Sign in to sit the 7 AM test.' }, 401)
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  let act: DailyAction
  if (body?.action === 'start') act = { action: 'start' }
  else if (body?.action === 'submit') act = { action: 'submit' }
  else if (body?.action === 'answer' && typeof body.id === 'string' && typeof body.choice === 'number') act = { action: 'answer', id: body.id.slice(0, 40), choice: body.choice }
  else return json({ error: 'Unknown request.' }, 400)
  const r = await dailyAct(user.id, act, Date.now())
  return 'error' in r ? json({ error: r.error }, r.status) : json(r.state)
}
