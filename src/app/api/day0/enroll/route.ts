/**
 * POST /api/day0/enroll
 *
 * Registers the signed-in student for Day 0 (the lead record). Account
 * creation itself stays with the existing /api/auth/register + Supabase
 * sign-in; this route only adds the two Day 0 answers and starts the demo.
 *
 * Body: { targetExam: string, language: string, visitorId?: string }
 * Name, mobile and email are read from the verified account — never from the
 * request — so one student cannot register under another's details.
 *
 * Idempotent: calling it again updates exam/language and returns ok.
 */
import { NextRequest } from 'next/server'
import { rateLimit } from '@/src/lib/rate-limit'
import { LANGUAGES, TARGET_EXAMS } from '@/src/lib/day0/config'
import { day0Db, getAuthUser, isAdminUser, json, loadConfig, loadParticipant, logDay0Event } from '@/src/lib/day0/server'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request)
  if (!user) return json({ error: 'Unauthorized' }, 401)

  const limiter = await rateLimit(`day0-enroll:${user.id}`, { limit: 10, window: '10 m' })
  if (!limiter.success) return json({ error: 'Too many attempts. Please try again in a few minutes.' }, 429)

  const { published } = await loadConfig()
  if (!published && !(await isAdminUser(user.id))) return json({ error: 'Day 0 is not available right now.' }, 404)

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const targetExam = (TARGET_EXAMS as readonly string[]).includes(body.targetExam as string) ? (body.targetExam as string) : null
  const language = (LANGUAGES as readonly string[]).includes(body.language as string) ? (body.language as string) : null
  if (!targetExam || !language) return json({ error: 'Please choose your target exam and preferred language.' }, 400)
  const visitorId = typeof body.visitorId === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(body.visitorId) ? body.visitorId : null

  const db = day0Db()
  const existing = await loadParticipant(user.id)
  if (existing) {
    await db.from('day0_participants').update({ target_exam: targetExam, language }).eq('user_id', user.id)
    return json({ ok: true, alreadyRegistered: true })
  }

  const { data: profile } = await db.from('profiles').select('name, phone, email').eq('id', user.id).maybeSingle()
  const name = (profile?.name as string | null)?.trim() || (user.user_metadata?.name as string | undefined)?.trim() || user.email?.split('@')[0] || 'Student'
  const phone = (profile?.phone as string | null) || (user.user_metadata?.phone as string | undefined) || null
  const now = new Date().toISOString()

  const { error } = await db.from('day0_participants').insert({
    user_id: user.id, name: name.slice(0, 120), phone, email: (profile?.email as string | null) ?? user.email ?? null,
    target_exam: targetExam, language, registered_at: now, demo_started_at: now,
  })
  // 23505 = a parallel request already created the row — treat as success.
  if (error && error.code !== '23505') return json({ error: 'Could not register you for Day 0. Please try again.' }, 500)

  if (!error) {
    await logDay0Event('registered', { userId: user.id, visitorId })
    await logDay0Event('demo_started', { userId: user.id, visitorId })
  }
  return json({ ok: true })
}
