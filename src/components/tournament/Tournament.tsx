'use client'

/**
 * /tournament — the tactical hub. A left rail (a scrolling strip on a phone),
 * telemetry chips, the 3D safehouse window with the "enter mission" button, the
 * day's mission cards, the subject worlds radar, the rank strip and the refund
 * vault. Everything shown is read back from /api/tournament/state, i.e. what
 * the server has on record: no sample players, no sample money.
 */
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { EscapeRoom } from '@/src/components/tournament/EscapeRoom'
import { GameStyle } from '@/src/components/day0/game'
import { api } from '@/src/components/day0/shared'
import { getSupabaseBrowserClient } from '@/src/lib/supabase/client'
import type { CourseView, TaskView, TournamentState } from '@/src/lib/tournament/server'

const BG = '#080b10'
const CARD = 'rounded-xl border border-[#232f42] bg-[#0f141d]'
const LABEL = 'font-mono text-[11px] uppercase tracking-[0.14em] text-[#8B95A7]'
const MONO = 'font-mono tabular-nums'
const TA = { fontFamily: 'var(--font-ta), "Noto Sans Tamil", sans-serif' }
const pad = (n: number) => String(n).padStart(2, '0')
const fmt = (n: number) => n.toLocaleString('en-IN')
const day = (d: string | null) => (d ? new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : 'date not announced')

// Subject worlds, by the prefix of a task code. Colours are the hub tokens.
const WORLDS: { name: string; ta: string; re: RegExp; tone: string }[] = [
  { name: 'Polity District', ta: 'அரசியல்', re: /^POL/, tone: '#f59e0b' },
  { name: 'History Docks', ta: 'வரலாறு', re: /^(ANC|MV|MED|V\d|M\d|WLD|PI)/, tone: '#10b981' },
  { name: 'Economy Tower', ta: 'பொருளாதாரம்', re: /^ECON/, tone: '#38bdf8' },
  { name: 'Geography Ridge', ta: 'புவியியல்', re: /^(GEO|ENV)/, tone: '#10b981' },
  { name: 'Science Lab', ta: 'அறிவியல்', re: /^(BIO|CHM|PHY|SCI|STAT|MATH)/, tone: '#38bdf8' },
  { name: 'Current Affairs Wire', ta: 'நடப்பு நிகழ்வுகள்', re: /^(CA|PUD)/, tone: '#f59e0b' },
  { name: 'Paper I Range', ta: 'தாள் I', re: /./, tone: '#f59e0b' },
]
const worldOf = (code: string) => WORLDS.find((w) => w.re.test(code)) ?? WORLDS[WORLDS.length - 1]

function Chip({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] ${MONO}`} style={{ borderColor: `${tone}80`, color: tone, backgroundColor: `${tone}14` }}>{children}</span>
}

/** The radar of subject worlds: one spoke per world the open days touch, one dot per task. */
function Worlds({ tasks }: { tasks: TaskView[] }) {
  const groups = WORLDS.map((w) => ({ w, list: tasks.filter((t) => worldOf(t.code) === w) })).filter((g) => g.list.length > 0)
  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 120 120" className="h-[120px] w-[120px] shrink-0" aria-hidden="true">
        {[52, 36, 20].map((r) => <circle key={r} cx="60" cy="60" r={r} fill="none" stroke="#232f42" strokeWidth="1" />)}
        <path d="M60 60 L60 8 A52 52 0 0 1 97 23 Z" fill="#10b98122" />
        {groups.map((g, i) => {
          const a = (i / groups.length) * Math.PI * 2 - Math.PI / 2 + 0.5
          const done = g.list.filter((t) => t.state === 'cleared').length / g.list.length
          const r = 22 + 28 * (1 - done)   // a world moves to the centre as it is cleared
          const x = 60 + Math.cos(a) * r, y = 60 + Math.sin(a) * r
          return <g key={g.w.name}><line x1="60" y1="60" x2={x} y2={y} stroke={g.w.tone} strokeWidth="1" opacity="0.7" /><circle cx={x} cy={y} r="5" fill={BG} stroke={g.w.tone} strokeWidth="2" /></g>
        })}
        <circle cx="60" cy="60" r="3.5" fill="#10b981" />
      </svg>
      <ul className="min-w-0 flex-1 space-y-1.5">
        {groups.map((g) => (
          <li key={g.w.name} className="flex items-center justify-between gap-2 text-[12.5px]">
            <span className="min-w-0 truncate text-[#F3F5F8]">{g.w.name} <span className="text-[#8B95A7]" style={TA}>· {g.w.ta}</span></span>
            <span className={`shrink-0 text-[11px] ${MONO}`} style={{ color: g.w.tone }}>{g.list.filter((t) => t.state === 'cleared').length}/{g.list.length}</span>
          </li>
        ))}
        {groups.length === 0 && <li className="text-[12.5px] text-[#8B95A7]">Worlds appear here when a room opens.</li>}
      </ul>
    </div>
  )
}

function Hub({ c, state, onJoin, busy, note, onTask, onTab }: {
  c: CourseView; state: TournamentState; onJoin: () => void; busy: boolean; note: string | null; onTask: (id: string) => void; onTab: (k: 'p1' | 'p2') => void
}) {
  const roomLocked = !c.joined || c.today < 1 || c.today > c.days || c.needsPayment
  const lockedText = !c.joined ? 'Enter the tournament to step into the room.' : c.today < 1 ? `Day 1 opens on ${day(c.startsOn)}.` : c.today > c.days ? 'This tournament has finished.' : 'The trial has ended. Continue to payment to open this room.'
  // Every room the student may enter: in the trial, all trial days together; after it, today's room
  // plus any earlier day still to catch up on (a late clear counts half).
  const inTrial = c.room <= c.trialDays
  const rooms = c.joined && !roomLocked
    ? [{ dayNo: c.room, date: c.roomDate, tasks: c.tasks }, ...c.otherDays].filter((d) => (inTrial ? d.dayNo <= c.trialDays : true)).sort((a, b) => a.dayNo - b.dayNo)
    : []
  const [pick, setPick] = useState(c.room)
  const [mission, setMission] = useState(false)
  const [avatar, setAvatar] = useState<'m' | 'f'>('m')
  // The figure follows the player's sex, saved once on their account (asked at sign-up; older
  // accounts are asked here once). A visitor who is not signed in may switch freely.
  const [sex, setSex] = useState<'m' | 'f' | null | undefined>(undefined)   // undefined = not read yet
  const [savingSex, setSavingSex] = useState(false)
  useEffect(() => {
    let off = false
    ;(async () => {
      let v: 'm' | 'f' | null = null
      try { const { data } = await getSupabaseBrowserClient().auth.getUser(); const m = data.user?.user_metadata?.sex; if (m === 'm' || m === 'f') v = m } catch { /* signed out */ }
      if (off) return
      setSex(v)
      if (v) setAvatar(v); else { try { if (localStorage.getItem('cm-avatar') === 'f') setAvatar('f') } catch { /* private mode */ } }
    })()
    return () => { off = true }
  }, [])
  const fixSex = async (v: 'm' | 'f') => {
    setSavingSex(true); setAvatar(v)
    try { const { error } = await getSupabaseBrowserClient().auth.updateUser({ data: { sex: v } }); if (!error) setSex(v) } catch { /* asked again next visit */ }
    setSavingSex(false)
  }
  const pickAvatar = (a: 'm' | 'f') => { setAvatar(a); try { localStorage.setItem('cm-avatar', a) } catch { /* private mode */ } }
  const shown = rooms.find((d) => d.dayNo === pick) ?? { dayNo: c.room, date: c.roomDate, tasks: c.tasks }
  const done = shown.tasks.filter((t) => t.state === 'cleared').length
  const allTasks = [...c.tasks, ...c.otherDays.flatMap((d) => d.tasks)]
  const paper = c.key === 'p1' ? 'Paper I' : 'Paper II'
  const slabInReach = state.centum ? [...state.slabs].sort((a, b) => b.min - a.min).find((s) => state.centum!.reachable >= s.min) ?? null : null
  const RAIL: { href: string; label: string; tag?: string }[] = [
    { href: '#missions', label: `Today’s mission (${done}/${shown.tasks.length})` },
    { href: '#arena', label: '3D Escape Arena', tag: roomLocked ? undefined : 'Live' },
    { href: '#record', label: 'Survival record' },
    { href: '#ranks', label: 'Division & ranks' },
    { href: '#vault', label: 'Vault & refund' },
    { href: '#worlds', label: 'Subject worlds' },
    { href: '#test', label: '7 AM test' },
  ]

  return (
    <div className="lg:grid lg:grid-cols-[232px_minmax(0,1fr)] lg:gap-5">
      {/* ── The tactical rail ── */}
      <nav aria-label="Hub" className="lg:sticky lg:top-4 lg:self-start">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-1" role="tablist" aria-label="Course">
          {state.courses.map((x) => (
            <button key={x.key} type="button" role="tab" aria-selected={x.key === c.key} onClick={() => onTab(x.key)}
              className={`rounded-full border px-3 py-2 text-left text-[12.5px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[#10b981] ${x.key === c.key ? 'border-[#10b981]/70 bg-[#10b981]/10 text-[#10b981]' : 'border-[#232f42] bg-[#0f141d] text-[#8B95A7]'}`}>
              Puducherry UDC · {x.key === 'p1' ? 'Paper I' : 'Paper II'} <span className={`ml-1 text-[10px] font-normal ${MONO}`}>{x.days}d</span>
            </button>
          ))}
        </div>
        <ul className="mt-3 flex gap-2 overflow-x-auto pb-1 lg:block lg:space-y-1 lg:overflow-visible">
          {RAIL.map((r, i) => (
            <li key={r.href} className="shrink-0">
              <a href={r.href} className={`flex items-center justify-between gap-3 whitespace-nowrap rounded-lg border px-3 py-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-[#10b981] lg:border-transparent lg:py-2.5 ${r.tag ? 'border-[#10b981]/50 bg-[#10b981]/10 text-[#10b981] lg:border-l-2 lg:border-l-[#10b981]' : 'border-[#232f42] text-[#C5CCD8] hover:text-white'}`}>
                <span>{r.label}</span>
                {r.tag ? <span className={`rounded-full bg-[#10b981]/20 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.1em] ${MONO}`}>● {r.tag}</span> : <span className={`hidden text-[10px] text-[#525C70] lg:inline ${MONO}`}>{pad(i + 1)}</span>}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-3 min-w-0 lg:mt-0">
        {/* ── Telemetry ── */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          <Chip tone="#f59e0b">Day {pad(Math.min(Math.max(c.today, 0), c.days))} · streak x{c.index ? c.index.streak.current : 0}</Chip>
          <Chip tone="#38bdf8">{paper} index: {c.index ? c.index.now.toFixed(1) : '—'}</Chip>
          <Chip tone="#10b981">Refund vault: {slabInReach ? `${slabInReach.pct}% slab in reach` : state.centum ? 'out of reach' : 'enter both papers'}</Chip>
          <Chip tone="#f59e0b">Rank #{fmt(c.rank)} / {fmt(c.fieldSize)}</Chip>
        </div>

        {rooms.length > 1 && (
          <div className="mt-3" role="tablist" aria-label="Rooms">
            <p className={`${LABEL} px-1`}>{inTrial ? `Trial · Days 1 to ${c.trialDays} are all open · pick a room` : 'Today’s room, and earlier rooms still to clear · a late clear counts half'}</p>
            <div className="mt-1.5 flex gap-2 overflow-x-auto pb-1">
              {rooms.map((d) => {
                const full = d.tasks.length > 0 && d.tasks.every((t) => t.state === 'cleared'), on = d.dayNo === shown.dayNo
                return (
                  <button key={d.dayNo} type="button" role="tab" aria-selected={on} onClick={() => setPick(d.dayNo)}
                    className={`min-w-[76px] flex-1 rounded-lg border px-2 py-2 text-center text-[12px] uppercase tracking-[0.08em] lg:max-w-[140px] ${MONO} ${on ? 'border-[#38bdf8] bg-[#38bdf8]/10 text-[#38bdf8]' : full ? 'border-[#10b981]/50 text-[#10b981]' : 'border-[#232f42] text-[#8B95A7]'}`}>
                    {d.dayNo === c.room && !inTrial ? 'Today' : `Day ${pad(d.dayNo)}`}
                    <span className="block text-[10px] normal-case tracking-normal opacity-80">{full ? 'all open' : `${d.tasks.filter((t) => t.state === 'cleared').length}/${d.tasks.length} vaults`}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="mt-3 xl:grid xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-4">
          {/* ── The 3D safehouse ── */}
          <section id="arena" aria-label="3D escape arena" className="scroll-mt-4">
            <EscapeRoom key={shown.dayNo} dayNo={shown.dayNo} fieldSize={c.fieldSize} rank={c.rank} streak={c.index ? c.index.streak.current : null} closesAt={c.entryClosesAt}
              tasks={shown.tasks.map((t) => ({ id: t.id, code: t.code, title: t.title, open: t.open, state: roomLocked ? 'locked' : t.state }))}
              locked={roomLocked} lockedText={lockedText} nextDay={shown.dayNo < c.days ? shown.dayNo + 1 : null} onOpen={onTask}
              onExit={rooms.some((d) => d.dayNo === shown.dayNo + 1) ? () => setPick(shown.dayNo + 1) : undefined}
              mission={mission} onEnter={() => setMission(true)} onLeave={() => setMission(false)} avatar={avatar} onAvatar={state.signedIn ? undefined : pickAvatar} />
            {state.signedIn && sex === null && (
              <div className={`${CARD} mt-3 p-3.5`} role="group" aria-label="Your player">
                <p className="text-[14px] font-bold text-[#F3F5F8]">Set your player <span className="font-normal text-[#8B95A7]" style={TA}>· உங்கள் வீரர்</span></p>
                <p className="mt-0.5 text-[12.5px] text-[#8B95A7]">Your figure in the arena follows this. It is asked once.</p>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  {(['m', 'f'] as const).map((v) => (
                    <button key={v} type="button" disabled={savingSex} onClick={() => fixSex(v)} className="rounded-lg border border-[#10b981]/60 px-3 py-3 text-[14px] font-semibold text-[#10b981] outline-none focus-visible:ring-2 focus-visible:ring-[#10b981] disabled:opacity-60">{v === 'm' ? 'Male · ஆண்' : 'Female · பெண்'}</button>
                  ))}
                </div>
              </div>
            )}
            {note && <p className="mt-2 rounded-lg border border-[#f59e0b]/40 px-3 py-2 text-[13px] text-[#f59e0b]" role="status">{note}</p>}
            {!c.joined && (
              !state.signedIn ? (
                <Link href="/auth/login" className="mt-3 block rounded-lg bg-[#f59e0b] px-4 py-3 text-center text-[15px] font-semibold text-[#0B0E14]">Sign in to enter</Link>
              ) : c.entryOpen ? (
                <button type="button" onClick={onJoin} disabled={busy} className="mt-3 w-full rounded-lg bg-[#f59e0b] px-4 py-3 text-[15px] font-semibold text-[#0B0E14] disabled:opacity-60">{busy ? 'Entering…' : `Enter the ${paper} tournament`}</button>
              ) : (
                <p className="mt-3 rounded-lg border border-[#232f42] px-4 py-3 text-center text-[14px] text-[#8B95A7]">Entry to this tournament has closed.</p>
              )
            )}
            {c.joined && c.needsPayment && <Link href="/payment" className="mt-3 block rounded-lg bg-[#f59e0b] px-4 py-3 text-center text-[15px] font-semibold text-[#0B0E14]">The trial has ended — continue to payment</Link>}
          </section>

          {/* ── The day's missions ── */}
          <section id="missions" aria-label="Missions" className={`${CARD} mt-3 scroll-mt-4 p-3.5 xl:mt-0`}>
            <div className="flex items-baseline justify-between">
              <h2 className="text-[14px] font-bold uppercase tracking-[0.06em] text-[#F3F5F8]">Day {pad(shown.dayNo)} missions</h2>
              <span className={`${MONO} text-[11px] text-[#8B95A7]`}>[ {done} / {shown.tasks.length} complete ]</span>
            </div>
            <p className="mt-0.5 text-[12px] text-[#8B95A7]">{day(shown.date)} <span style={TA}>· இன்றைய பணிகள்</span></p>
            <p className="mt-1 text-[12px] text-[#8B95A7]">Walk to a door inside the room to open its class.</p>
            <div className="mt-2.5 flex gap-1.5" aria-hidden>
              {shown.tasks.map((t) => <span key={t.id} className="h-1.5 flex-1 rounded-full" style={{ backgroundColor: !roomLocked && t.state === 'cleared' ? '#10b981' : '#232f42' }} />)}
            </div>
          </section>
        </div>

        <div className="mt-3 grid gap-3 md:grid-cols-2 [&>*]:min-w-0">
          <section id="worlds" aria-label="Subject worlds" className={`${CARD} scroll-mt-4 p-3.5`}>
            <h2 className={LABEL}>Subject worlds · open days</h2>
            <div className="mt-2.5"><Worlds tasks={allTasks} /></div>
          </section>

          {c.joined && c.record.length > 0 && (() => {
            const closed = c.record.filter((d) => d.status !== 'open')
            const survived = c.record.filter((d) => d.status === 'survived').length
            const tasks = c.record.reduce((n, d) => n + d.total, 0), cleared = c.record.reduce((n, d) => n + d.cleared, 0), retries = c.record.reduce((n, d) => n + d.retries, 0)
            const TONE = { survived: '#10b981', late: '#f59e0b', open: '#38bdf8', missed: '#ef4444' } as const
            const WORD = { survived: 'Survived', late: 'Cleared late', open: 'Open', missed: 'Not cleared' } as const
            return (
              <section id="record" aria-label="Survival record" className={`${CARD} scroll-mt-4 p-3.5 md:col-span-2`}>
                <h2 className={LABEL}>Survival record · {paper}</h2>
                <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-[#232f42] bg-[#151c28] px-2 py-2.5"><p className={`${MONO} text-[15px] font-bold text-[#10b981]`}>{survived}/{closed.length || c.record.length}</p><p className="mt-0.5 text-[11px] text-[#8B95A7]">days survived</p></div>
                  <div className="rounded-lg border border-[#232f42] bg-[#151c28] px-2 py-2.5"><p className={`${MONO} text-[15px] font-bold text-[#38bdf8]`}>{tasks ? Math.round((cleared / tasks) * 100) : 0}%</p><p className="mt-0.5 text-[11px] text-[#8B95A7]">{cleared}/{tasks} tasks cleared</p></div>
                  <div className="rounded-lg border border-[#232f42] bg-[#151c28] px-2 py-2.5"><p className={`${MONO} text-[15px] font-bold text-[#f59e0b]`}>{retries}</p><p className="mt-0.5 text-[11px] text-[#8B95A7]">retries</p></div>
                </div>
                <ul className="mt-2.5 space-y-1.5">
                  {c.record.map((d) => (
                    <li key={d.dayNo} className="rounded-lg border border-[#232f42] bg-[#151c28] px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[14px] font-semibold text-[#F3F5F8]">Day {pad(d.dayNo)} <span className="font-normal text-[#8B95A7]">· {day(d.date)}</span></p>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${MONO}`} style={{ borderColor: `${TONE[d.status]}80`, color: TONE[d.status] }}>{WORD[d.status]}</span>
                      </div>
                      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#232f42]"><div className="h-full" style={{ width: `${d.total ? (d.cleared / d.total) * 100 : 0}%`, backgroundColor: TONE[d.status] }} /></div>
                      <p className={`mt-1.5 text-[11.5px] leading-relaxed text-[#8B95A7] ${MONO}`}>
                        {d.cleared}/{d.total} cleared{d.cleared > d.onTime ? ` (${d.cleared - d.onTime} late)` : ''} · first try {d.firstPct === null ? '—' : `${d.firstPct}%`} · retries {d.retries} · 7 AM {d.test === null ? '—' : d.test.attended ? `${d.test.score ?? '—'}/${d.test.total ?? '—'}` : 'missed'}
                      </p>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[12px] leading-relaxed text-[#8B95A7]">A day is survived when every task of it is cleared on time. A late clear counts half and does not repair the streak. Retries are extra question papers after the first; only the first attempt counts for accuracy.</p>
              </section>
            )
          })()}

          <section id="ranks" aria-label="Division and ranks" className={`${CARD} scroll-mt-4 p-3.5`}>
            <h2 className={LABEL}>Division &amp; ranks · {paper}</h2>
            <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-[#232f42] bg-[#151c28] px-2 py-2.5"><p className={`${MONO} text-[15px] font-bold text-[#f59e0b]`}>{fmt(Math.max(0, c.rank - 1))}</p><p className="mt-0.5 text-[11px] text-[#8B95A7]">places ahead</p></div>
              <div className="rounded-lg border border-[#10b981] bg-[#10b981]/10 px-2 py-2.5"><p className={`${MONO} text-[15px] font-bold text-[#10b981]`}>#{fmt(c.rank)}</p><p className="mt-0.5 text-[11px] text-[#F3F5F8]">You</p></div>
              <div className="rounded-lg border border-[#232f42] bg-[#151c28] px-2 py-2.5"><p className={`${MONO} text-[15px] font-bold text-[#38bdf8]`}>{fmt(Math.max(0, c.fieldSize - c.rank))}</p><p className="mt-0.5 text-[11px] text-[#8B95A7]">places behind</p></div>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-[#8B95A7]">Your rank is CentuMania’s accountability score for the work you actually did, placed on a field of {fmt(c.fieldSize)}. It is not a prediction of your result, and the places are not real candidates.</p>
          </section>

          <section id="vault" aria-label="Vault and refund" className={`${CARD} scroll-mt-4 p-3.5`}>
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <h2 className={LABEL}>Refund vault · Centum Index</h2>
                <p className={`mt-1.5 text-[36px] font-semibold leading-none ${MONO}`}>{state.centum ? state.centum.now.toFixed(1) : '—'}</p>
              </div>
              <div className="flex shrink-0 gap-1.5 whitespace-nowrap">
                {[...state.slabs].reverse().map((s) => {
                  const on = !!state.centum && state.centum.now >= s.min, lost = !!state.centum && state.centum.reachable < s.min
                  return (
                    <span key={s.min} className={`rounded-md border px-2 py-1.5 text-center ${MONO} ${on ? 'border-[#10b981]/60 text-[#10b981]' : lost ? 'border-[#232f42] text-[#525C70] line-through' : 'border-[#232f42] text-[#8B95A7]'}`}>
                      <span className="block text-[13px] font-semibold leading-none">{s.min}</span>
                      <span className="mt-1 block text-[10px] leading-none">{s.pct}%</span>
                    </span>
                  )
                })}
              </div>
            </div>
            <p className="mt-2.5 text-[12px] leading-relaxed text-[#8B95A7]">
              {state.centum
                ? `Paper I Index and Paper II Index, averaged. Each is half course work (tasks, first-attempt accuracy, streak) and half the 7 AM daily test. The most you can still reach is ${state.centum.reachable.toFixed(1)}. Refund slabs: 78 for 25%, 85 for 50%, 92 for 100%, with no more than 2 missed days in each course and every mock taken.`
                : 'The Centum Index is the average of your Paper I Index and Paper II Index. Enter both tournaments to have one.'}
            </p>
          </section>

          <section id="test" aria-label="7 AM test" className={`${CARD} scroll-mt-4 p-3.5`}>
            <h2 className={LABEL}>7 AM test · {c.kind === 'tests' ? 'timed tests only' : 'classes, then questions'} · {c.days} days</h2>
            <p className="mt-1.5 text-[14.5px] font-semibold text-[#F3F5F8]">Day {c.room}: {c.roomTitle}</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[#8B95A7]">
              {day(c.startsOn)} to {day(c.endsOn)}.{' '}
              {c.kind === 'tests'
                ? 'Each task is a timed test with −0.25 for a wrong answer. Your first attempt is the one that counts.'
                : 'Each class is one mission. Its questions open only after you watch 100% of it, with at least one question per minute.'}
            </p>
            {c.window && (
              <p className="mt-2 rounded-lg border border-[#f59e0b]/40 px-3 py-2 text-[12.5px] leading-relaxed text-[#F3F5F8]">
                The daily test is from <span className={`${MONO} text-[#f59e0b]`}>{c.window.start} to {c.window.end}</span>, the one test common to both papers. It is half of this index. Miss the slot and that day’s test is gone.{' '}
                {c.testCovers.length > 0
                  ? `This morning’s questions are on yesterday’s topics; from this paper: ${c.testCovers.map((x) => x.code || x.title).join(', ')}.`
                  : 'Each morning’s questions are on the previous day’s topics of both papers. The first test is on Day 2.'}
              </p>
            )}
            {c.window && c.joined && <Link href="/tournament/daily" className="mt-2 block rounded-lg border border-[#f59e0b] px-4 py-2.5 text-center text-[14px] font-semibold text-[#f59e0b]">Open the 7 AM test</Link>}
          </section>
        </div>
      </div>
    </div>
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
      : !t?.open ? 'This mission is not loaded yet.' : null
    setNote(why)
    // A class lesson opens on its own page; timed tests and mocks have no screen yet.
    if (!why && t && (t.kind === 'class' || t.kind === 'science') && t.code) window.location.assign(`/tournament/lesson/${encodeURIComponent(t.code)}`)
    else if (!why && t) setNote('This kind of mission has no screen yet.')
  }

  return (
    <div className="relative min-h-screen text-[#F3F5F8]" style={{ backgroundColor: BG, backgroundImage: 'linear-gradient(#232f4222 1px, transparent 1px), linear-gradient(90deg, #232f4222 1px, transparent 1px)', backgroundSize: '44px 44px' }}>
      <GameStyle />
      <main className="relative z-10 mx-auto w-full max-w-[1320px] px-3 pb-10 pt-4 lg:px-6">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-[#232f42] pb-3">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className={`grid h-10 w-10 place-items-center rounded-lg border-2 border-[#10b981] text-[13px] font-bold text-[#10b981] ${MONO}`}>CM</span>
            <div>
              <p className="text-[18px] font-extrabold leading-none tracking-[0.04em]">CENTUMANIA</p>
              <p className={`mt-1 text-[9.5px] uppercase tracking-[0.22em] text-[#8B95A7] ${MONO}`}>Puducherry UDC · the tournament</p>
            </div>
          </div>
          <h1 className={`text-[15px] font-bold uppercase tracking-[0.08em] text-[#F3F5F8] ${MONO}`}>3D Escape Arena // Hub</h1>
        </header>

        {!state && !failed && <p className="mt-6 text-[14px] text-[#8B95A7]">Syncing the tournament…</p>}
        {failed && <p className="mt-6 text-[14px] text-[#f59e0b]">Could not load the tournament. Check your connection and reload.</p>}
        {state && state.courses.length === 0 && <p className="mt-6 text-[14px] text-[#8B95A7]">The tournament has not been announced yet.</p>}
        {state && course && <Hub key={course.key} c={course} state={state} onJoin={join} busy={busy} note={note} onTask={openTask} onTab={(k) => { setTab(k); setNote(null) }} />}
      </main>
    </div>
  )
}
