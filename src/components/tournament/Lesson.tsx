'use client'
/**
 * One tournament lesson: its parts in order. Each part is the class video
 * followed by its questions, run by the same segment engine as before
 * (SegmentStep). Mobile first.
 */
import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { GAME_BG, GameStyle, Topo } from '@/src/components/day0/game'
import { SegmentStep, type RamyaState } from '@/src/components/day0/Ramya'
import { api } from '@/src/components/day0/shared'

const MONO = 'font-mono tabular-nums'
type LessonState = RamyaState & { code: string; title: string; day: number; date: string; course: string; error?: string }
const mins = (s: number) => `${Math.floor(s / 60)} min`

export default function Lesson({ code }: { code: string }) {
  const [state, setState] = useState<LessonState | null>(null)
  const [error, setError] = useState('')
  const [segKey, setSegKey] = useState<string | null>(null)
  const seq = useRef(0)

  const refresh = useCallback(async () => {
    const n = ++seq.current
    const r = await api<LessonState>(`/api/tournament/lesson?code=${encodeURIComponent(code)}`)
    if (n !== seq.current) return
    if (!r.ok || !Array.isArray(r.data.segments)) { setError(r.data.error ?? (r.status === 401 ? 'Sign in to open this lesson.' : 'Could not load this lesson. Try again.')); return }
    setError(''); setState(r.data)
  }, [code])

  useEffect(() => { const t = window.setTimeout(() => void refresh(), 0); return () => window.clearTimeout(t) }, [refresh])

  // A class with one part opens straight into it; leaving it goes back to the hub.
  const single = state?.segments.length === 1 ? state.segments[0] : null
  const seg = state?.segments.find((s) => s.key === segKey) ?? (single && single.status !== 'locked' ? single : null)
  const toHub = () => { window.location.assign('/tournament') }
  const cleared = state ? state.segments.filter((s) => s.status === 'mastered').length : 0

  return (
    <main className={`${GAME_BG} relative min-h-dvh overflow-x-hidden text-[#E6EAF2]`}>
      <GameStyle />
      <Topo />
      <div className="relative mx-auto w-full max-w-[720px] px-4 pb-16 pt-5">
        {!seg && (
          <>
            <Link href="/tournament" className={`${MONO} text-[12px] uppercase tracking-[0.14em] text-[#8B93A7]`}>← The Tournament</Link>
            {error && <p className="mt-6 rounded-lg border border-[#3A2A1A] bg-[#1A1410] px-4 py-3 text-[14px] text-[#F5C27A]">{error}</p>}
            {!error && !state && <p className={`${MONO} mt-6 text-[13px] text-[#8B93A7]`}>Loading the lesson…</p>}
            {state && (
              <>
                <p className={`${MONO} mt-5 text-[12px] uppercase tracking-[0.14em] text-[#F59E0B]`}>Day {String(state.day).padStart(2, '0')} · {state.code}</p>
                <h1 className="mt-1 text-[24px] font-semibold leading-tight">{state.title}</h1>
                <p className="mt-2 text-[14px] leading-relaxed text-[#A9B1C3]">
                  Watch each part in full, then answer its questions. The questions open only after 100% of the video.
                  {state.segments.length > 1 ? ` ${cleared} of ${state.segments.length} parts cleared.` : ''}
                </p>
                <ol className="mt-5 space-y-3">
                  {state.segments.map((s, i) => {
                    const locked = s.status === 'locked', done = s.status === 'mastered'
                    return (
                      <li key={s.key}>
                        <button type="button" disabled={locked} onClick={() => setSegKey(s.key)}
                          className={`w-full rounded-xl border px-4 py-4 text-left ${done ? 'border-[#1F3A2E] bg-[#0F1A16]' : locked ? 'border-[#1C2230] bg-[#0F131B] opacity-60' : 'border-[#3A2F14] bg-[#15130D]'}`}>
                          <span className={`${MONO} text-[11px] uppercase tracking-[0.14em] ${done ? 'text-[#34D399]' : locked ? 'text-[#6B7385]' : 'text-[#F59E0B]'}`}>
                            Part {String(i + 1).padStart(2, '0')} · {done ? 'Cleared' : locked ? 'Locked' : s.monitor.completionPct >= state.minWatchPct ? 'Questions open' : `Video ${s.monitor.completionPct}%`}
                          </span>
                          <span className="mt-1 block text-[16px] font-medium leading-snug">{s.title}</span>
                          <span className={`${MONO} mt-1 block text-[12px] text-[#8B93A7]`}>{mins(s.endS - s.startS)} of video · {s.paperSize} questions</span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
                {cleared === state.segments.length && state.segments.length > 0 && (
                  <Link href="/tournament" className="mt-5 block rounded-lg bg-[#F59E0B] px-4 py-3 text-center text-[15px] font-semibold text-[#0B0E14]">Lesson cleared — back to today’s tasks</Link>
                )}
              </>
            )}
          </>
        )}
        {seg && state && (
          <SegmentStep arena key={seg.key} seg={seg} minWatchPct={state.minWatchPct} rewards={state.rewards} mark={state.watermark}
            onBack={() => { if (single) toHub(); else { setSegKey(null); void refresh() } }} onChanged={refresh}
            isLast={seg.position === state.segments.length}
            onNext={() => { const n = state.segments.find((s) => s.position === seg.position + 1); if (!n && single) { toHub(); return } void refresh(); setSegKey(n ? n.key : null) }} />
        )}
      </div>
    </main>
  )
}
