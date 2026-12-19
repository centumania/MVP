'use client'

/**
 * /tournament — the two courses as two halls. Phone first: one column, the
 * course switch at the top, the hall, then today's tasks. Everything shown is
 * read back from /api/tournament/state, i.e. what the server has on record.
 */
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { Arena } from '@/src/components/day0/Arena'
import { GAME_BG, GameStyle, Topo } from '@/src/components/day0/game'
import type { BoardLevel } from '@/src/components/day0/RankBoard'
import { api } from '@/src/components/day0/shared'
import type { CourseView, TournamentState } from '@/src/lib/tournament/server'

const CARD = 'rounded-xl border border-white/[0.08] bg-[#131822]'
const LABEL = 'font-mono text-[11px] uppercase tracking-[0.14em] text-[#8B95A7]'
const MONO = 'font-mono tabular-nums'
const day = (d: string | null) => (d ? new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : 'date not announced')

function Tile({ label, value, tone = 'text-[#F3F5F8]' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0 flex-1 px-3 py-3">
      <p className={LABEL}>{label}</p>
      <p className={`mt-1.5 truncate text-[20px] font-semibold leading-none ${MONO} ${tone}`}>{value}</p>
    </div>
  )
}

function Course({ c, signedIn, onJoin, busy, note, onTask }: {
  c: CourseView; signedIn: boolean; onJoin: () => void; busy: boolean; note: string | null; onTask: (id: string) => void
}) {
  const levels: BoardLevel[] = c.tasks.map((t) => ({ key: t.id, position: t.position, title: t.title, state: c.joined && c.today >= 1 ? t.state : 'locked', stars: 0, places: 0, gained: 0 }))
  const notStarted = c.today < 1, over = c.today > c.days
  return (
    <section aria-label={c.title}>
      <div className={`${CARD} flex divide-x divide-white/[0.08]`}>
        <Tile label={c.key === 'p1' ? 'Paper I Index' : 'Paper II Index'} value={c.index ? c.index.now.toFixed(1) : '—'} tone="text-[#F59E0B]" />
        <Tile label="Still reachable" value={c.index ? c.index.reachable.toFixed(1) : '—'} />
        <Tile label="Streak" value={c.index ? `${c.index.streak.current}d` : '—'} />
      </div>

      <div className="mt-3">
        <Arena levels={levels} applicants={c.fieldSize} days={c.days} rank={c.rank} trialDays={c.trialDays} closesAt={c.entryClosesAt}
          dayLabel={`Day ${c.room} · ${day(c.roomDate)}`} room={c.room} storeKey={`cm:tournament:${c.key}`} onOpen={onTask} />
      </div>

      <div className={`${CARD} mt-3 p-4`}>
        <p className={LABEL}>{c.kind === 'tests' ? 'Timed tests only' : 'Classes, then questions'} · {c.days} days</p>
        <p className="mt-1.5 text-[15px] font-semibold text-[#F3F5F8]">Day {c.room}: {c.roomTitle}</p>
        <p className="mt-1 text-[13px] leading-relaxed text-[#8B95A7]">
          {day(c.startsOn)} to {day(c.endsOn)}.{' '}
          {c.kind === 'tests'
            ? 'Each task is a timed test with −0.25 for a wrong answer. Your first attempt is the one that counts.'
            : 'Each class is at least 15 minutes. Its questions open only after you watch 100% of it, with at least one question per minute.'}
        </p>
        {c.window && (
          <p className="mt-2 rounded-lg border border-[#F59E0B]/40 px-3 py-2 text-[13px] leading-relaxed text-[#F3F5F8]">
            The daily test is from <span className={`${MONO} text-[#F59E0B]`}>{c.window.start} to {c.window.end}</span>, the one test common to both papers, one sitting for the whole cohort. It is half of this index. Miss the slot and that day’s test is gone.{' '}
            {c.testCovers.length > 0
              ? `This morning’s questions are on yesterday’s topics of both papers; from this paper: ${c.testCovers.map((x) => x.code || x.title).join(', ')}.`
              : 'Each morning’s questions are on the previous day’s topics of both papers. The first test is on Day 2.'}
          </p>
        )}
        {notStarted && <p className="mt-2 text-[13px] text-[#F59E0B]">Day 1 opens on {day(c.startsOn)}.</p>}
        {over && <p className="mt-2 text-[13px] text-[#8B95A7]">This tournament has finished.</p>}
        {note && <p className="mt-2 text-[13px] text-[#F59E0B]" role="status">{note}</p>}

        {!c.joined && (
          !signedIn ? (
            <Link href="/auth/login" className="d0-cta mt-3 block rounded-lg bg-[#F59E0B] px-4 py-3 text-center text-[15px] font-semibold text-[#0B0E14]">Sign in to enter</Link>
          ) : c.entryOpen ? (
            <button type="button" onClick={onJoin} disabled={busy} className="mt-3 w-full rounded-lg bg-[#F59E0B] px-4 py-3 text-[15px] font-semibold text-[#0B0E14] disabled:opacity-60">
              {busy ? 'Entering…' : `Enter the ${c.key === 'p1' ? 'Paper I' : 'Paper II'} tournament`}
            </button>
          ) : (
            <p className="mt-3 rounded-lg border border-white/[0.08] px-4 py-3 text-center text-[14px] text-[#8B95A7]">Entry to this tournament has closed.</p>
          )
        )}
        {c.joined && c.otherDays.length > 0 && (
          <div className="mt-3 border-t border-white/[0.08] pt-3">
            <p className={LABEL}>{c.today <= c.trialDays ? `Trial pack · Days 1 to ${c.trialDays} are all open` : 'Other open days'}</p>
            {c.otherDays.map((d) => (
              <div key={d.dayNo} className="mt-3">
                <p className="text-[13px] font-semibold text-[#F3F5F8]">Day {d.dayNo} · {day(d.date)} <span className="font-normal text-[#8B95A7]">{d.title}</span></p>
                {d.tasks.map((t) => (
                  <button key={t.id} type="button" onClick={() => onTask(t.id)} disabled={t.state === 'locked'}
                    className="mt-1.5 flex w-full items-center justify-between gap-3 rounded-lg border border-white/[0.08] px-3 py-2.5 text-left text-[14px] text-[#F3F5F8] disabled:opacity-50">
                    <span className="min-w-0 truncate">{t.title}</span>
                    <span className={`shrink-0 text-[12px] ${MONO} ${t.state === 'cleared' ? 'text-[#34D399]' : t.open && t.state === 'current' ? 'text-[#F59E0B]' : 'text-[#8B95A7]'}`}>
                      {t.state === 'cleared' ? 'CLEARED' : t.state === 'locked' ? 'LOCKED' : t.open ? 'OPEN' : 'NOT LOADED'}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
        {c.joined && c.needsPayment && (
          <Link href="/payment" className="mt-3 block rounded-lg bg-[#F59E0B] px-4 py-3 text-center text-[15px] font-semibold text-[#0B0E14]">The trial has ended — continue to payment</Link>
        )}
      </div>
    </section>
  )
}

export default function Tournament() {
  const [state, setState] = useState<TournamentState | null>(null)
  const [failed, setFailed] = useState(false)
  const [tab, setTab] = useState<'p1' | 'p2'>('p2')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await api<TournamentState>('/api/tournament/state')
    if (r.ok) setState(r.data); else setFailed(true)
  }, [])
  useEffect(() => { const id = setTimeout(() => { void load() }, 0); return () => clearTimeout(id) }, [load])

  const course = state?.courses.find((c) => c.key === tab) ?? state?.courses[0]
  const join = async () => {
    if (!course) return
    setBusy(true); setNote(null)
    const r = await api<{ error?: string }>('/api/tournament/join', { course: course.key })
    setBusy(false)
    if (!r.ok) { setNote(r.data.error ?? 'Could not enter. Try again.'); return }
    await load()
  }
  const openTask = (id: string) => {
    if (!course) return
    const t = [...course.tasks, ...course.otherDays.flatMap((d) => d.tasks)].find((x) => x.id === id)
    const why = !course.joined ? 'Enter the tournament first.'
      : course.today < 1 ? 'This room opens on Day 1.'
      : course.needsPayment ? 'The trial has ended. Continue to payment to open this room.'
      : t?.state === 'locked' ? 'Clear the task before it first.'
      : !t?.open ? 'This task is not open yet.' : null
    setNote(why)
    // A class lesson opens on its own page; timed tests and mocks have no screen yet.
    if (!why && t && (t.kind === 'class' || t.kind === 'science') && t.code) window.location.assign(`/tournament/lesson/${encodeURIComponent(t.code)}`)
    else if (!why && t) setNote('This kind of task has no screen yet.')
  }

  return (
    <div className="relative min-h-screen text-[#F3F5F8]" style={{ backgroundColor: GAME_BG }}>
      <GameStyle />
      <Topo />
      <main className="relative z-10 mx-auto w-full max-w-[440px] px-3 pb-10 pt-4">
        <p className={LABEL}>CentuMania · Puducherry UDC</p>
        <h1 className="mt-1.5 text-[26px] font-semibold leading-tight tracking-tight">The Tournament</h1>

        {!state && !failed && <p className="mt-6 text-[14px] text-[#8B95A7]">Syncing the tournament…</p>}
        {failed && <p className="mt-6 text-[14px] text-[#F59E0B]">Could not load the tournament. Check your connection and reload.</p>}
        {state && state.courses.length === 0 && <p className="mt-6 text-[14px] text-[#8B95A7]">The tournament has not been announced yet.</p>}

        {state && course && (
          <>
            <div className={`${CARD} mt-4 p-4`}>
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className={LABEL}>Centum Index</p>
                  <p className={`mt-1.5 text-[40px] font-semibold leading-none ${MONO}`}>{state.centum ? state.centum.now.toFixed(1) : '—'}</p>
                </div>
                <div className="flex gap-1.5">
                  {[...state.slabs].reverse().map((s) => {
                    const on = !!state.centum && state.centum.now >= s.min, lost = !!state.centum && state.centum.reachable < s.min
                    return (
                      <span key={s.min} className={`rounded-md border px-2 py-1.5 text-center ${MONO} ${on ? 'border-[#10B981]/50 text-[#10B981]' : lost ? 'border-white/[0.06] text-[#525C70] line-through' : 'border-white/[0.12] text-[#8B95A7]'}`}>
                        <span className="block text-[13px] font-semibold leading-none">{s.min}</span>
                        <span className="mt-1 block text-[10px] leading-none">{s.pct}%</span>
                      </span>
                    )
                  })}
                </div>
              </div>
              <p className="mt-3 text-[12.5px] leading-relaxed text-[#8B95A7]">
                {state.centum
                  ? `Paper I Index and Paper II Index, averaged. Each is half course work (tasks, first-attempt accuracy, streak) and half the 7 AM daily test. The most you can still reach is ${state.centum.reachable.toFixed(1)}. Refund slabs: 78 for 25%, 85 for 50%, 92 for 100%, with no more than 2 missed days in each course and every mock taken.`
                  : 'The Centum Index is the average of your Paper I Index and Paper II Index. Enter both tournaments to have one.'}
              </p>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2" role="tablist" aria-label="Course">
              {state.courses.map((c) => (
                <button key={c.key} type="button" role="tab" aria-selected={c.key === course.key} onClick={() => { setTab(c.key); setNote(null) }}
                  className={`rounded-lg border px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] ${c.key === course.key ? 'border-[#F59E0B]/70 bg-[#1A2130]' : 'border-white/[0.08] bg-[#131822]'}`}>
                  <span className={`block text-[14px] font-semibold ${c.key === course.key ? 'text-[#F3F5F8]' : 'text-[#8B95A7]'}`}>{c.key === 'p1' ? 'Paper I' : 'Paper II'}</span>
                  <span className={`mt-0.5 block text-[11px] uppercase tracking-[0.1em] text-[#8B95A7] ${MONO}`}>{c.days} days · {c.kind === 'tests' ? 'tests' : 'classes'}</span>
                </button>
              ))}
            </div>

            <div className="mt-3">
              <Course key={course.key} c={course} signedIn={state.signedIn} onJoin={join} busy={busy} note={note} onTask={openTask} />
            </div>
            <p className="mt-3 px-1 text-[12px] leading-relaxed text-[#8B95A7]">
              Your rank is CentuMania’s accountability score for the work you actually did. The figures in the hall stand for places on that score, not real candidates, and it is not a prediction of your result.
            </p>
          </>
        )}
      </main>
    </div>
  )
}
