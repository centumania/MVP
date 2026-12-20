/**
 * GET /api/tournament/state
 *
 * The read endpoint behind /tournament. Signed-out visitors get the two
 * courses and today's room; a signed-in student also gets their own entries,
 * task states, indexes and rank. Never a question or another student's data.
 */
import { NextRequest } from 'next/server'
import { getAuthUser, isAdminUser, json } from '@/src/lib/day0/server'
import { closeLeftOpenSittings } from '@/src/lib/tournament/daily'
import { loadTournament } from '@/src/lib/tournament/server'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request)
  const admin = user ? await isAdminUser(user.id) : false
  // A 7 AM sitting left open after its slot is marked on its saved answers before the index is read.
  if (user) await closeLeftOpenSittings(user.id, Date.now())
  return json(await loadTournament(user?.id ?? null, Date.now(), admin))
}
