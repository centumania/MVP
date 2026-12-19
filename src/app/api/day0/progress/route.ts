/**
 * POST /api/day0/progress
 *
 * Records progress on the three study missions (class, reading, revision).
 * The client only says WHAT it is doing; the server decides whether a mission
 * is complete, from its own clock:
 *
 *   class     — heartbeats (`class_ping`) add wall-clock seconds since the last
 *               ping, capped per ping, so study time can never run faster than
 *               real time. `class_complete` succeeds only once the recorded
 *               seconds reach config.classMinSeconds.
 *   reading / revision — `*_start` stamps the time the section was opened;
 *               `*_complete` succeeds only after the configured minimum has
 *               passed since that stamp.
 *
 * A "complete" call that arrives too early returns 409 with the seconds still
 * needed — it never marks the mission done, so clicking a button awards nothing.
 * Missions are sequential: an action on a locked mission is refused.
 *
 * Body: { action: 'class_start' | 'class_ping' | 'class_complete'
 *               | 'reading_start' | 'reading_complete'
 *               | 'revision_start' | 'revision_complete' }
 */
import { NextRequest, NextResponse } from 'next/server'
import { rateLimit } from '@/src/lib/rate-limit'
import type { MissionKey } from '@/src/lib/day0/config'
import { creditedSeconds, minTimeElapsed, missionStates, totalXp } from '@/src/lib/day0/logic'
import { day0Db, json, loadAttempts, loadParticipant, logDay0Event, requireParticipant } from '@/src/lib/day0/server'

export const dynamic = 'force-dynamic'

const ACTIONS: Record<string, MissionKey> = {
  class_start: 'class', class_ping: 'class', class_complete: 'class',
  reading_start: 'reading', reading_complete: 'reading',
  revision_start: 'revision', revision_complete: 'revision',
}

export async function POST(request: NextRequest) {
  const ctx = await requireParticipant(request)
  if (ctx instanceof NextResponse) return ctx
  const { user, config, participant: p } = ctx

  const limiter = await rateLimit(`day0-progress:${user.id}`, { limit: 600, window: '1 h' })
  if (!limiter.success) return json({ error: 'Too many requests.' }, 429)

  const body = (await request.json().catch(() => ({}))) as { action?: unknown }
  const action = typeof body.action === 'string' ? body.action : ''
  const mission = ACTIONS[action]
  if (!mission) return json({ error: 'Unknown action' }, 400)

  const attempts = await loadAttempts(user.id)
  const status = missionStates(config, p, attempts).find((m) => m.key === mission)!.status
  if (status === 'locked') return json({ error: 'Finish the previous mission first.', reason: 'locked' }, 409)

  const db = day0Db()
  const nowMs = Date.now()
  const now = new Date(nowMs).toISOString()
  const update = (patch: Record<string, unknown>) => db.from('day0_participants').update(patch).eq('user_id', user.id)
  let tooEarly: number | null = null

  if (status !== 'completed') {
    switch (action) {
      case 'class_start':
        await update({ class_started_at: p.class_started_at ?? now, class_last_ping_at: now })
        if (!p.class_started_at) await logDay0Event('class_started', { userId: user.id })
        break
      case 'class_ping':
        if (p.class_started_at) {
          await update({ class_seconds: p.class_seconds + creditedSeconds(p.class_last_ping_at, nowMs), class_last_ping_at: now })
        }
        break
      case 'class_complete': {
        const seconds = p.class_seconds + (p.class_started_at ? creditedSeconds(p.class_last_ping_at, nowMs) : 0)
        if (seconds >= config.classMinSeconds) {
          await update({ class_seconds: seconds, class_last_ping_at: now, class_completed_at: now })
          await logDay0Event('class_completed', { userId: user.id })
        } else {
          await update({ class_seconds: seconds, class_last_ping_at: now })
          tooEarly = config.classMinSeconds - seconds
        }
        break
      }
      case 'reading_start':
        if (!p.reading_started_at) { await update({ reading_started_at: now }); await logDay0Event('materials_opened', { userId: user.id }) }
        break
      case 'reading_complete':
        if (minTimeElapsed(p.reading_started_at, config.readingMinSeconds, nowMs)) await update({ reading_completed_at: now })
        else tooEarly = p.reading_started_at
          ? Math.ceil(config.readingMinSeconds - (nowMs - Date.parse(p.reading_started_at)) / 1000) : config.readingMinSeconds
        break
      case 'revision_start':
        if (!p.revision_started_at) await update({ revision_started_at: now })
        break
      case 'revision_complete':
        if (minTimeElapsed(p.revision_started_at, config.revisionMinSeconds, nowMs)) await update({ revision_completed_at: now })
        else tooEarly = p.revision_started_at
          ? Math.ceil(config.revisionMinSeconds - (nowMs - Date.parse(p.revision_started_at)) / 1000) : config.revisionMinSeconds
        break
    }
  }

  const fresh = await loadParticipant(user.id)
  const missions = missionStates(config, fresh, attempts)
  const payload = { missions, xp: totalXp(missions), classSeconds: fresh?.class_seconds ?? 0 }
  if (tooEarly !== null) return json({ ...payload, error: 'Not complete yet.', reason: 'too_early', secondsNeeded: Math.max(1, tooEarly) }, 409)
  return json({ ok: true, ...payload })
}
