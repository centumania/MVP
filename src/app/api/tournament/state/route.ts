/**
 * GET /api/tournament/state
 *
 * The read endpoint behind /tournament. Signed-out visitors get the two
 * courses and today's room; a signed-in student also gets their own entries,
 * task states, indexes and rank. Never a question or another student's data.
 */
import { NextRequest } from 'next/server'
import { getAuthUser, isAdminUser, json } from '@/src/lib/day0/server'
import { loadTournament } from '@/src/lib/tournament/server'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request)
  const admin = user ? await isAdminUser(user.id) : false
  return json(await loadTournament(user?.id ?? null, Date.now(), admin))
}
