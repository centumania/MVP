/**
 * /api/admin/day0 — admin control panel for the Day 0 free demo.
 *
 *   GET  → settings, publish state, every Day 0 question (with answers — admin
 *          only), the lead list with each student's progress, and the funnel.
 *   PUT  → { config?: <patch>, isPublished?: boolean }
 *          The patch is whitelisted and bounded by sanitizeConfigPatch(); it is
 *          merged over the stored overrides, so a field that is not sent keeps
 *          its value.
 *
 * Publishing is refused while a question pool is too small to build a paper,
 * so students can never land on a Day 0 with an empty test.
 */
import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/src/lib/admin'
import { mergeConfig, safeUrl, sanitizeConfigPatch } from '@/src/lib/day0/config'
import { loadPool, loadSegments } from '@/src/lib/day0/ramya-server'
import { buildFunnel, MISSION_ORDER, missionStates, type AttemptRow } from '@/src/lib/day0/logic'
import { auditDay0, day0Db, json, loadConfig, type FullParticipant } from '@/src/lib/day0/server'

export const dynamic = 'force-dynamic'

const MIN_POOL = 3

export async function GET(request: NextRequest) {
  const ctx = await requireAdmin(request)
  if (ctx instanceof NextResponse) return ctx
  const db = day0Db()

  const [{ published, config, updatedAt }, questionsRes, peopleRes, attemptsRes, eventsRes] = await Promise.all([
    loadConfig(),
    db.from('day0_questions').select('*').order('use_in').order('subtopic').order('created_at'),
    db.from('day0_participants').select('*').order('registered_at', { ascending: false }).limit(2000),
    db.from('day0_attempts').select('*').limit(5000),
    db.from('day0_events').select('event_name, user_id, visitor_id').limit(100000),
  ])

  const attemptsByUser = new Map<string, Partial<Record<'practice' | 'challenge', AttemptRow>>>()
  for (const a of (attemptsRes.data ?? []) as AttemptRow[]) {
    const entry = attemptsByUser.get(a.user_id) ?? {}
    entry[a.kind] = a
    attemptsByUser.set(a.user_id, entry)
  }

  const leads = ((peopleRes.data ?? []) as FullParticipant[]).map((p) => {
    const at = attemptsByUser.get(p.user_id) ?? {}
    const missions = missionStates(config, p, at)
    const ch = at.challenge?.submitted_at ? at.challenge : null
    return {
      userId: p.user_id, name: p.name, phone: p.phone, email: p.email,
      targetExam: p.target_exam, language: p.language, registeredAt: p.registered_at,
      missionsDone: missions.filter((m) => m.status === 'completed').length,
      missionsTotal: MISSION_ORDER.length,
      classMinutes: Math.round(p.class_seconds / 60),
      challengeScore: ch ? Number(ch.score ?? 0) : null,
      challengeMax: ch ? ch.question_ids.length : null,
      accuracyPct: ch ? ch.accuracy_pct : null,
      reportViewed: !!p.report_viewed_at,
      interestAt: p.cohort_interest_at, interestNote: p.cohort_interest_note,
      enrollClickedAt: p.enroll_clicked_at, enrolledAt: p.enrolled_at,
    }
  })

  const [segments, pool] = await Promise.all([loadSegments(), loadPool()])

  return json({
    published, updatedAt, config,
    segments: segments.map((s) => ({
      key: s.key, position: s.position, title: s.title, lessonCode: s.lesson_code, videoUrl: s.video_url, pdfUrl: s.pdf_url,
      startS: s.video_start_s, endS: s.video_end_s, concepts: s.concepts.length, questions: pool.filter((q) => q.segment_key === s.key).length,
    })),
    questions: questionsRes.data ?? [],
    leads,
    funnel: buildFunnel((eventsRes.data ?? []) as { event_name: string; user_id: string | null; visitor_id: string | null }[]),
  })
}

export async function PUT(request: NextRequest) {
  const ctx = await requireAdmin(request)
  if (ctx instanceof NextResponse) return ctx
  const db = day0Db()

  const body = (await request.json().catch(() => ({}))) as { config?: unknown; isPublished?: unknown; segments?: unknown }

  // Per-segment video and PDF links (https or same-site paths only).
  const segFields: string[] = []
  if (Array.isArray(body.segments)) {
    for (const raw of body.segments.slice(0, 10)) {
      if (!raw || typeof raw !== 'object') continue
      const s = raw as Record<string, unknown>
      const patch: Record<string, unknown> = {}
      const v = safeUrl(s.videoUrl), p = safeUrl(s.pdfUrl)
      if (s.videoUrl !== undefined && v === undefined) return json({ error: 'A segment video link must start with https:// or /.' }, 400)
      if (s.pdfUrl !== undefined && p === undefined) return json({ error: 'A segment PDF link must start with https:// or /.' }, 400)
      if (v !== undefined) patch.video_url = v
      if (p !== undefined) patch.pdf_url = p
      if (typeof s.key !== 'string' || Object.keys(patch).length === 0) continue
      await db.from('day0_segments').update({ ...patch, updated_at: new Date().toISOString() }).eq('key', s.key)
      segFields.push(s.key)
    }
  }
  const { data: row } = await db.from('day0_config').select('data, is_published').eq('id', 1).maybeSingle()
  const stored = (row?.data ?? {}) as Record<string, unknown>

  const patch = sanitizeConfigPatch(body.config) as Record<string, unknown>
  const next: Record<string, unknown> = { ...stored, ...patch }
  if (patch.cohort) next.cohort = { ...((stored.cohort as object) ?? {}), ...(patch.cohort as object) }

  let isPublished = row?.is_published === true
  if (typeof body.isPublished === 'boolean') {
    if (body.isPublished) {
      const missing = (await loadSegments()).filter((s) => !s.video_url)
      if (missing.length > 0) return json({ error: `Cannot publish: segment ${missing.map((s) => s.position).join(', ')} has no class video link.` }, 409)
      for (const kind of ['practice', 'challenge'] as const) {
        const { count } = await db.from('day0_questions').select('id', { count: 'exact', head: true })
          .eq('use_in', kind).eq('is_approved', true)
        if ((count ?? 0) < MIN_POOL) {
          return json({ error: `Cannot publish: the ${kind} set has fewer than ${MIN_POOL} approved questions.` }, 409)
        }
      }
    }
    isPublished = body.isPublished
  }

  const { error } = await db.from('day0_config').upsert({
    id: 1, data: next, is_published: isPublished, updated_at: new Date().toISOString(), updated_by: ctx.userId,
  })
  if (error) return json({ error: 'Could not save settings.' }, 500)

  await auditDay0(ctx.userId, 'day0_config_update', { fields: Object.keys(patch), segments: segFields, isPublished })

  return json({ ok: true, published: isPublished, config: mergeConfig(next) })
}
