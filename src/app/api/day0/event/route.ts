/**
 * POST /api/day0/event
 *
 * Public funnel beacon. The ONLY event a browser may report is `landing_view`
 * — every later funnel step is recorded by the server route that actually
 * performs it (register, class, attempt, report, enrol), so the funnel cannot
 * be inflated from the client.
 *
 * Body: { visitorId: string }  — a random id kept in localStorage, no PII.
 * Always answers 200 so a blocked or rate-limited beacon never disturbs the page.
 */
import { NextRequest, NextResponse } from 'next/server'
import { rateLimit } from '@/src/lib/rate-limit'
import { clientIp, loadConfig, logDay0Event } from '@/src/lib/day0/server'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const limiter = await rateLimit(`day0-event:${clientIp(request)}`, { limit: 30, window: '10 m' })
    if (!limiter.success) return NextResponse.json({ ok: true })

    const body = (await request.json().catch(() => ({}))) as { visitorId?: unknown }
    const visitorId = typeof body.visitorId === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(body.visitorId) ? body.visitorId : null
    if (!visitorId) return NextResponse.json({ ok: true })

    const { published } = await loadConfig()
    if (!published) return NextResponse.json({ ok: true })
    await logDay0Event('landing_view', { visitorId })
    return NextResponse.json({ ok: true, recorded: true })
  } catch { /* swallow */ }
  return NextResponse.json({ ok: true })
}
