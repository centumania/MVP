'use client'

/**
 * Day 0 — the three study missions: the class, the assigned reading and the
 * revision. Each step tells the server what the student is doing; the server
 * (not this file) decides when a mission is complete — see /api/day0/progress.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Day0Config } from '@/src/lib/day0/config'
import type { MissionState } from '@/src/lib/day0/logic'
import { api, BackLink, Bar, Btn, Card, Eyebrow, fmtClock, getToken, H2, Notice } from './shared'

type ProgressResponse = { missions?: MissionState[]; xp?: number; classSeconds?: number; error?: string; reason?: string; secondsNeeded?: number }

interface StepProps {
  config: Day0Config
  mission: MissionState
  onBack: () => void
  onMissions: (missions: MissionState[], xp: number) => void
  onNext: () => void
}

function ytId(url: string): string | null {
  if (/^[\w-]{11}$/.test(url)) return url
  const m = url.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{11})/)
  return m ? m[1] : null
}

// ─────────────────────────────────────────────────────────────────────────────
// Mission 1 — the class
// ─────────────────────────────────────────────────────────────────────────────
const PING_MS = 20_000

export function ClassStep({ config, mission, onBack, onMissions, onNext, initialSeconds }: StepProps & { initialSeconds: number }) {
  const [seconds, setSeconds] = useState(initialSeconds)
  const [lessonReady, setLessonReady] = useState(!config.lessonPath.startsWith('/study/'))
  const [lessonError, setLessonError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const done = mission.status === 'completed'
  const needed = config.classMinSeconds

  const send = useCallback(async (action: string) => {
    const r = await api<ProgressResponse>('/api/day0/progress', { action })
    if (r.data.missions) onMissions(r.data.missions, r.data.xp ?? 0)
    if (typeof r.data.classSeconds === 'number') setSeconds(r.data.classSeconds)
    return r
  }, [onMissions])

  // /study lessons sit behind the cm_access cookie; this is the route that sets it.
  useEffect(() => {
    if (lessonReady) return
    let cancelled = false
    ;(async () => {
      const token = await getToken()
      const res = await fetch('/api/materials/status', { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store' }).catch(() => null)
      if (cancelled) return
      if (res?.ok) setLessonReady(true)
      else setLessonError('The lesson could not be opened. Refresh the page, or sign in again.')
    })()
    return () => { cancelled = true }
  }, [lessonReady])

  // Start the class, then heartbeat while this tab is visible. Hidden-tab time
  // is not credited: the server only adds a capped number of seconds per ping.
  useEffect(() => {
    if (done) return
    const first = window.setTimeout(() => void send('class_start'), 0)
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') void send('class_ping') }, PING_MS)
    return () => { window.clearTimeout(first); window.clearInterval(id) }
  }, [done, send])

  // Smooth local counter between pings (display only — the server's number wins).
  useEffect(() => {
    if (done) return
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') setSeconds((s) => s + 1) }, 1000)
    return () => window.clearInterval(id)
  }, [done])

  const complete = async () => {
    setBusy(true); setMsg(null)
    const r = await send('class_complete')
    setBusy(false)
    if (!r.ok) setMsg(r.data.reason === 'too_early'
      ? `Keep studying — about ${fmtClock(r.data.secondsNeeded ?? 0)} more of class time is needed.`
      : r.data.error ?? 'Could not record the class. Try again.')
  }

  const vid = config.videoUrl ? ytId(config.videoUrl) : null
  const remaining = Math.max(0, needed - seconds)

  return (
    <div>
      <BackLink onClick={onBack} />
      <Eyebrow>Mission 1 · Today’s class</Eyebrow>
      <H2>{config.topic}</H2>
      <p className="mt-1 text-[13.5px] text-gray-600">
        {config.subject} · {config.chapter}{config.instructor ? ` · ${config.instructor}` : ''}
      </p>

      <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_300px]">
        <div className="space-y-4">
          {/* Class video */}
          {config.videoUrl ? (
            <div className="overflow-hidden rounded-lg border border-gray-200/80 bg-black" style={{ aspectRatio: '16 / 9' }}>
              {vid ? (
                <iframe className="h-full w-full" style={{ border: 0 }} title={`${config.topic} — class video`}
                  src={`https://www.youtube-nocookie.com/embed/${vid}?rel=0&modestbranding=1`}
                  allow="encrypted-media; picture-in-picture; web-share" allowFullScreen />
              ) : (
                <video className="h-full w-full" controls src={config.videoUrl} />
              )}
            </div>
          ) : (
            <Notice tone="info">
              <strong>Class video: not available yet.</strong> The recorded class for this topic has not been published.
              Today’s class is the interactive lesson below.
            </Notice>
          )}

          {/* The lesson itself */}
          <div className="overflow-hidden rounded-lg border border-gray-200/80 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
            {lessonError ? (
              <div className="p-5"><Notice tone="error">{lessonError}</Notice></div>
            ) : lessonReady ? (
              <iframe src={config.lessonPath} title={`${config.topic} — interactive lesson`} className="block w-full" style={{ height: '78vh', minHeight: 520, border: 0 }} />
            ) : (
              <div className="flex h-64 items-center justify-center text-[13px] text-gray-500">Opening the lesson…</div>
            )}
          </div>
          <p className="text-[12.5px] leading-relaxed text-gray-500">
            {mission.description} Nodes for today: {config.keyConcepts.join(' · ')}.
          </p>
        </div>

        <div className="space-y-4">
          <Card ivory>
            <p className="text-[12px] font-bold uppercase tracking-wider text-gray-500">Class time</p>
            <p className="mt-1 text-[26px] font-semibold tabular-nums text-gray-900">{fmtClock(Math.min(seconds, needed))} <span className="text-[14px] font-semibold text-gray-500">/ {fmtClock(needed)}</span></p>
            <div className="mt-3"><Bar value={seconds} max={needed} label="Class time recorded" /></div>
            <p className="mt-3 text-[12.5px] leading-relaxed text-gray-600">
              {done ? 'Class completed and recorded.' : remaining > 0
                ? 'Time is recorded by the server while this page is open and visible. The class is marked complete once the minimum is reached.'
                : 'Minimum class time reached. Mark the class complete to unlock the reading.'}
            </p>
            {msg && <div className="mt-3"><Notice tone="warn">{msg}</Notice></div>}
            <div className="mt-4">
              {done
                ? <Btn full onClick={onNext}>Go to the reading →</Btn>
                : <Btn full onClick={complete} loading={busy} disabled={remaining > 0}>Mark class complete</Btn>}
            </div>
          </Card>

          <Card>
            <p className="text-[13px] font-bold text-gray-900">Learning objectives</p>
            <ul className="mt-2 space-y-2 text-[13px] leading-relaxed text-gray-700">
              {config.objectives.map((o) => <li key={o} className="flex gap-2"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-gray-900" aria-hidden />{o}</li>)}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared timing for the reading and revision missions
// ─────────────────────────────────────────────────────────────────────────────
function useTimedMission(kind: 'reading' | 'revision', mission: MissionState, minSeconds: number, startedAt: string | null, onMissions: StepProps['onMissions']) {
  const done = mission.status === 'completed'
  const [startMs, setStartMs] = useState<number | null>(startedAt ? Date.parse(startedAt) : null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const sent = useRef(false)

  useEffect(() => {
    if (done || sent.current) return
    sent.current = true
    void api<ProgressResponse>('/api/day0/progress', { action: `${kind}_start` }).then((r) => {
      if (r.data.missions) onMissions(r.data.missions, r.data.xp ?? 0)
      setStartMs((s) => s ?? Date.now())
    })
  }, [done, kind, onMissions])

  useEffect(() => {
    if (done) return
    const id = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [done])

  const elapsed = startMs ? Math.floor((nowMs - startMs) / 1000) : 0
  const remaining = Math.max(0, minSeconds - elapsed)

  const complete = async () => {
    setBusy(true); setMsg(null)
    const r = await api<ProgressResponse>('/api/day0/progress', { action: `${kind}_complete` })
    setBusy(false)
    if (r.data.missions) onMissions(r.data.missions, r.data.xp ?? 0)
    if (!r.ok) setMsg(r.data.reason === 'too_early'
      ? `Not yet — the server needs about ${fmtClock(r.data.secondsNeeded ?? 0)} more of study time.`
      : r.data.error ?? 'Could not record this. Try again.')
  }
  return { done, elapsed, remaining, msg, busy, complete }
}

function TimedFooter({ t, minSeconds, doneLabel, nextLabel, onNext }: {
  t: ReturnType<typeof useTimedMission>; minSeconds: number; doneLabel: string; nextLabel: string; onNext: () => void
}) {
  return (
    <Card ivory className="mt-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-bold text-gray-900">{t.done ? 'Completed and recorded.' : t.remaining > 0 ? `Study time: ${fmtClock(Math.min(t.elapsed, minSeconds))} of ${fmtClock(minSeconds)}` : 'Minimum study time reached.'}</p>
          {!t.done && <div className="mt-2 max-w-sm"><Bar value={t.elapsed} max={minSeconds} label="Study time" /></div>}
        </div>
        {t.done ? <Btn onClick={onNext}>{nextLabel} →</Btn> : <Btn onClick={t.complete} loading={t.busy} disabled={t.remaining > 0}>{doneLabel}</Btn>}
      </div>
      {t.msg && <div className="mt-3"><Notice tone="warn">{t.msg}</Notice></div>}
    </Card>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Mission 2 — assigned reading (note sheets, timeline, one-liners)
// ─────────────────────────────────────────────────────────────────────────────
export function ReadingStep({ config, mission, onBack, onMissions, onNext, startedAt }: StepProps & { startedAt: string | null }) {
  const t = useTimedMission('reading', mission, config.readingMinSeconds, startedAt, onMissions)
  const { sections, timeline, oneLiners } = config.notes
  const groups = [...new Set(oneLiners.map((o) => o.group))]

  return (
    <div>
      <BackLink onClick={onBack} />
      <Eyebrow>Mission 2 · Assigned reading</Eyebrow>
      <H2>Topic notes — {config.topic}</H2>
      <p className="mt-1 text-[13.5px] text-gray-600">{config.subject} · {config.chapter}. These notes are yours to keep — come back to this page any time.</p>
      {config.pdfUrl && (
        <a href={config.pdfUrl} target="_blank" rel="noopener noreferrer"
          className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-4 text-[13px] font-bold text-gray-900 ring-1 ring-inset ring-gray-300 hover:bg-gray-50">
          Download the notes (PDF)
        </a>
      )}

      {sections.length === 0 && oneLiners.length === 0 && (
        <div className="mt-5"><Notice tone="warn">The notes for this topic have not been published yet.</Notice></div>
      )}

      <div className="mt-5 space-y-4">
        {sections.map((s, i) => (
          <Card key={s.name}>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-900">Note sheet {i + 1}</p>
            <h3 className="mt-0.5 text-[16px] font-semibold text-gray-900">{s.name}</h3>
            {/* Trusted in-repo lesson HTML: seeded by migration 037 from the published lesson,
                tag-whitelisted at build time (scripts/build-day0-seed.mjs), not admin-editable. */}
            <div className="d0-notes mt-3" dangerouslySetInnerHTML={{ __html: s.html }} />
          </Card>
        ))}

        {timeline.length > 0 && (
          <Card>
            <h3 className="text-[16px] font-semibold text-gray-900">Important dates and facts</h3>
            <ol className="mt-3 space-y-3">
              {timeline.map((r) => (
                <li key={r.year + r.label} className="grid grid-cols-[72px_1fr] gap-3 border-b border-gray-100 pb-3 last:border-0 last:pb-0">
                  <span className="text-[13px] font-semibold tabular-nums text-gray-900">{r.year}</span>
                  <span>
                    <span className="block text-[13.5px] font-bold text-gray-900">{r.label}</span>
                    {r.exam && <span className="mt-0.5 block text-[13px] leading-relaxed text-gray-600">{r.exam}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        )}

        {groups.map((g) => (
          <Card key={g}>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-900">Important one-liners</p>
            <h3 className="mt-0.5 text-[16px] font-semibold text-gray-900">{g}</h3>
            <dl className="mt-3 space-y-3">
              {oneLiners.filter((o) => o.group === g).map((o) => (
                <div key={o.q} className="rounded-xl bg-gray-50 px-4 py-3">
                  <dt className="text-[13px] font-bold text-gray-900">{o.q}</dt>
                  <dd className="mt-1 text-[13px] leading-relaxed text-gray-700">{o.a}</dd>
                </div>
              ))}
            </dl>
          </Card>
        ))}
      </div>

      <TimedFooter t={t} minSeconds={config.readingMinSeconds} doneLabel="I have finished the reading" nextLabel="Go to revision" onNext={onNext} />
      <NotesStyle />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Mission 3 — revision (exam traps and frequently confused facts)
// ─────────────────────────────────────────────────────────────────────────────
export function RevisionStep({ config, mission, onBack, onMissions, onNext, startedAt }: StepProps & { startedAt: string | null }) {
  const t = useTimedMission('revision', mission, config.revisionMinSeconds, startedAt, onMissions)
  const { traps } = config.notes
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const groups = [...new Set(traps.map((x) => x.group))]

  return (
    <div>
      <BackLink onClick={onBack} />
      <Eyebrow>Mission 3 · Revision</Eyebrow>
      <H2>Exam traps and frequently confused facts</H2>
      <p className="mt-1 text-[13.5px] leading-relaxed text-gray-600">
        Each statement below contains one factual error of the kind examiners set. Find it yourself first, then reveal the correction.
      </p>

      {traps.length === 0 && <div className="mt-5"><Notice tone="warn">The revision set for this topic has not been published yet.</Notice></div>}

      <div className="mt-5 space-y-5">
        {groups.map((g) => (
          <section key={g}>
            <h3 className="text-[14px] font-semibold text-gray-900">{g}</h3>
            <ul className="mt-2 space-y-2.5">
              {traps.filter((x) => x.group === g).map((x) => {
                const id = g + x.stmt, shown = !!open[id]
                return (
                  <li key={id} className="rounded-lg border border-gray-200/80 bg-white p-4">
                    <p className="text-[13.5px] leading-relaxed text-gray-900">{x.stmt}</p>
                    {shown ? (
                      <div className="mt-3 space-y-1.5 rounded-xl bg-white px-4 py-3 text-[13px] leading-relaxed">
                        <p><span className="font-bold text-red-700">Wrong part:</span> <span className="text-gray-800">{x.error}</span></p>
                        <p><span className="font-bold text-emerald-700">Correct:</span> <span className="text-gray-800">{x.correct}</span></p>
                        {x.tip && <p className="text-gray-600"><span className="font-bold text-gray-700">Remember:</span> {x.tip}</p>}
                      </div>
                    ) : (
                      <button type="button" onClick={() => setOpen((o) => ({ ...o, [id]: true }))}
                        className="mt-2 inline-flex min-h-[44px] items-center text-[13px] font-bold text-gray-900 hover:underline">
                        Reveal the error
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>

      <TimedFooter t={t} minSeconds={config.revisionMinSeconds} doneLabel="I have finished revising" nextLabel="Go to the topic MCQs" onNext={onNext} />
    </div>
  )
}

/** Styles for the lesson's own note markup (rd-* classes) inside .d0-notes. */
export function NotesStyle() {
  return (
    <style>{`
      .d0-notes { font-size: 13.5px; line-height: 1.6; color: #374151; overflow-x: auto; }
      .d0-notes .rd-sec + .rd-sec { margin-top: 18px; }
      .d0-notes .rd-h { font-weight: 800; color: #111827; font-size: 14px; margin-bottom: 8px; }
      .d0-notes .rd-table { width: 100%; border-collapse: collapse; font-size: 13px; }
      .d0-notes .rd-table th { text-align: left; background: #F0F9FF; color: #075985; font-weight: 700; padding: 8px 10px; border: 1px solid #E5E7EB; white-space: nowrap; }
      .d0-notes .rd-table td { padding: 8px 10px; border: 1px solid #E5E7EB; vertical-align: top; }
      .d0-notes .rd-table td:first-child { font-weight: 600; color: #111827; white-space: nowrap; }
      .d0-notes .rd-mnem, .d0-notes .rd-box { margin-top: 10px; padding: 10px 12px; border-radius: 12px; background: #FFFBEB; border: 1px solid #FDE68A; color: #78350F; font-size: 13px; }
      @media (max-width: 480px) { .d0-notes .rd-table td:first-child { white-space: normal; } }
    `}</style>
  )
}
