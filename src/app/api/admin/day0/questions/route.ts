/**
 * /api/admin/day0/questions — the Day 0 question approval workflow.
 *
 *   GET    ?search=text      → matching html_question_bank rows to add (max 30)
 *   POST   { bankId, useIn }                       → copy a bank question in
 *          { useIn, qtype, subtopic, questionText, options[4], correctOption, explanation }
 *                                                  → add a newly written question
 *   PATCH  { id, isApproved?, useIn?, qtype?, subtopic? }
 *   DELETE ?id=uuid
 *
 * Approval rule: a question copied from the existing bank is approved on
 * arrival (it is already published material). A newly written question is
 * saved UNAPPROVED and is never served until an admin approves it — so nothing
 * unreviewed can reach a student as CentuMania academic material.
 */
import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/src/lib/admin'
import { QUESTION_TYPES } from '@/src/lib/day0/config'
import { auditDay0, day0Db, json } from '@/src/lib/day0/server'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUse = (v: unknown): v is 'practice' | 'challenge' => v === 'practice' || v === 'challenge'
const isType = (v: unknown): v is string => QUESTION_TYPES.some((t) => t.value === v)
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export async function GET(request: NextRequest) {
  const ctx = await requireAdmin(request)
  if (ctx instanceof NextResponse) return ctx
  // Strip characters that have meaning in a PostgREST filter / LIKE pattern.
  const search = (request.nextUrl.searchParams.get('search') ?? '').replace(/[%_,()*\\]/g, ' ').trim().slice(0, 80)
  if (search.length < 3) return json({ results: [] })
  const { data } = await day0Db().from('html_question_bank')
    .select('id, topic, source_file, question_text, option_a, option_b, option_c, option_d, correct_option, explanation, is_trap')
    .ilike('question_text', `%${search}%`).limit(30)
  return json({ results: data ?? [] })
}

export async function POST(request: NextRequest) {
  const ctx = await requireAdmin(request)
  if (ctx instanceof NextResponse) return ctx
  const db = day0Db()
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  if (!isUse(body.useIn)) return json({ error: 'Choose practice or challenge.' }, 400)
  const now = new Date().toISOString()

  if (typeof body.bankId === 'string') {
    if (!UUID.test(body.bankId)) return json({ error: 'Invalid question id.' }, 400)
    const { data: b } = await db.from('html_question_bank').select('*').eq('id', body.bankId).maybeSingle()
    if (!b) return json({ error: 'Bank question not found.' }, 404)
    const { data: dup } = await db.from('day0_questions').select('id').eq('source_question_id', b.id).maybeSingle()
    if (dup) return json({ error: 'That question is already in Day 0.' }, 409)
    const { data, error } = await db.from('day0_questions').insert({
      source_question_id: b.id, origin: `bank:${b.source_file}`,
      qtype: b.is_trap ? 'tricky' : 'standard', subtopic: text(body.subtopic, 80) || b.topic || 'General',
      question_text: b.question_text, option_a: b.option_a, option_b: b.option_b, option_c: b.option_c, option_d: b.option_d,
      correct_option: b.correct_option, explanation: b.explanation ?? '', use_in: body.useIn,
      is_approved: true, approved_by: ctx.userId, approved_at: now, created_by: ctx.userId,
    }).select('*').single()
    if (error) return json({ error: 'Could not add the question.' }, 500)
    await auditDay0(ctx.userId, 'day0_question_add_from_bank', { useIn: body.useIn }, data.id)
    return json({ question: data })
  }

  const options = Array.isArray(body.options) ? body.options.map((o) => text(o, 500)) : []
  const questionText = text(body.questionText, 2000)
  const correct = body.correctOption
  if (!questionText || options.length !== 4 || options.some((o) => !o)) return json({ error: 'Enter the question and all four options.' }, 400)
  if (!Number.isInteger(correct) || (correct as number) < 0 || (correct as number) > 3) return json({ error: 'Mark the correct option.' }, 400)
  if (!isType(body.qtype)) return json({ error: 'Choose a question type.' }, 400)
  const explanation = text(body.explanation, 2000)
  if (!explanation) return json({ error: 'An explanation is required — students see it after submitting.' }, 400)

  const { data, error } = await db.from('day0_questions').insert({
    origin: 'admin', qtype: body.qtype, subtopic: text(body.subtopic, 80) || 'General',
    question_text: questionText, option_a: options[0], option_b: options[1], option_c: options[2], option_d: options[3],
    correct_option: correct, explanation, use_in: body.useIn,
    is_approved: false, created_by: ctx.userId, // written questions always start unapproved
  }).select('*').single()
  if (error) return json({ error: 'Could not add the question.' }, 500)
  await auditDay0(ctx.userId, 'day0_question_create', { useIn: body.useIn, qtype: body.qtype }, data.id)
  return json({ question: data })
}

export async function PATCH(request: NextRequest) {
  const ctx = await requireAdmin(request)
  if (ctx instanceof NextResponse) return ctx
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  if (typeof body.id !== 'string' || !UUID.test(body.id)) return json({ error: 'Invalid question id.' }, 400)

  const patch: Record<string, unknown> = {}
  if (typeof body.isApproved === 'boolean') {
    patch.is_approved = body.isApproved
    patch.approved_by = body.isApproved ? ctx.userId : null
    patch.approved_at = body.isApproved ? new Date().toISOString() : null
  }
  if (isUse(body.useIn)) patch.use_in = body.useIn
  if (isType(body.qtype)) patch.qtype = body.qtype
  const sub = text(body.subtopic, 80); if (sub) patch.subtopic = sub
  if (Object.keys(patch).length === 0) return json({ error: 'Nothing to change.' }, 400)

  const { data, error } = await day0Db().from('day0_questions').update(patch).eq('id', body.id).select('*').maybeSingle()
  if (error || !data) return json({ error: 'Could not update the question.' }, error ? 500 : 404)
  await auditDay0(ctx.userId, 'day0_question_update', patch, body.id)
  return json({ question: data })
}

export async function DELETE(request: NextRequest) {
  const ctx = await requireAdmin(request)
  if (ctx instanceof NextResponse) return ctx
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!UUID.test(id)) return json({ error: 'Invalid question id.' }, 400)
  const db = day0Db()
  // A question that is on a student's paper must stay, or their review would lose it.
  const { count } = await db.from('day0_attempts').select('id', { count: 'exact', head: true }).contains('question_ids', [id])
  if ((count ?? 0) > 0) return json({ error: 'This question is on a student’s paper. Un-approve it instead of deleting.' }, 409)
  const { error } = await db.from('day0_questions').delete().eq('id', id)
  if (error) return json({ error: 'Could not delete the question.' }, 500)
  await auditDay0(ctx.userId, 'day0_question_delete', {}, id)
  return json({ ok: true })
}
