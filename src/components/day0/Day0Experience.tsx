'use client'

/**
 * Day 0 — the whole free-demo journey on one route (/day-0).
 *
 *   signed out / not registered → welcome + what today holds + registration
 *   registered                  → mission board, and each step opens in place
 *
 * Students never leave this page to complete Day 0. All progress shown here is
 * read back from /api/day0/state, i.e. what the server has verified.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { getSupabaseBrowserClient } from '@/src/lib/supabase/client'
import { LANGUAGES, TARGET_EXAMS, type Day0Config, type MissionKey } from '@/src/lib/day0/config'
import type { MissionState } from '@/src/lib/day0/logic'
import { WHATSAPP_LINK } from '@/src/data/contact'
import { api, Bar, Btn, Card, Eyebrow, H2, IVORY, Notice, type Day0State, type View } from './shared'
import { ClassStep, ReadingStep, RevisionStep } from './StudySteps'
import { Exam } from './Exam'
import { InviteStep, ReportStep } from './Report'
import { RamyaHome, RamyaReportStep, SegmentStep, type RamyaState } from './Ramya'
import { GameLanding } from './GameLanding'
import { GAME_BG, GameStyle, Hud, Panel, Topo } from './game'

function visitorId(): string {
  try {
    let id = localStorage.getItem('cm:day0:visitor')
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('cm:day0:visitor', id) }
    return id
  } catch { return '' }
}

export default function Day0Experience() {
  const [state, setState] = useState<Day0State | null>(null)
  const [view, setView] = useState<View>('home')
  const [loadError, setLoadError] = useState(false)
  const [ramya, setRamya] = useState<RamyaState | null>(null)
  const [segKey, setSegKey] = useState<string | null>(null)

  // Several refreshes can overlap (sign-in event + registration); only the latest one is applied.
  const refreshSeq = useRef(0)
  const refresh = useCallback(async () => {
    const seq = ++refreshSeq.current
    const r = await api<Day0State>('/api/day0/state')
    if (seq !== refreshSeq.current) return
    if (!r.ok || typeof r.data.available !== 'boolean') { setLoadError(true); return }
    // Nila segments (registered students only). When segments exist they are the Day 0 flow.
    let g: RamyaState | null = null
    if (r.data.participant) {
      const rr = await api<RamyaState>('/api/day0/ramya')
      if (seq !== refreshSeq.current) return
      g = rr.ok && Array.isArray(rr.data.segments) ? rr.data : null
    }
    setLoadError(false); setState(r.data); setRamya(g)
  }, [])

  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 0)
    const { data } = getSupabaseBrowserClient().auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') void refresh()
    })
    return () => { window.clearTimeout(first); data.subscription.unsubscribe() }
  }, [refresh])

  // Funnel step 1 — one landing view per browser per day.
  useEffect(() => {
    const id = visitorId()
    if (!id) return
    const today = new Date().toISOString().slice(0, 10)
    try { if (localStorage.getItem('cm:day0:seen') === today) return } catch { /* still send */ }
    // Marked as seen only once the server confirms it recorded the view.
    void fetch('/api/day0/event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitorId: id }), keepalive: true })
      .then((r) => r.json())
      .then((j: { recorded?: boolean }) => { if (j.recorded) { try { localStorage.setItem('cm:day0:seen', today) } catch { /* ignore */ } } })
      .catch(() => {})
  }, [])

  const go = useCallback((v: View) => { setView(v); window.scrollTo({ top: 0 }) }, [])
  const onMissions = useCallback((missions: MissionState[], xp: number) => {
    setState((s) => (s ? { ...s, missions, xp } : s))
  }, [])
  const backHome = useCallback(() => { void refresh(); go('home') }, [refresh, go])

  const config = state?.config
  const segMode = !!ramya && ramya.segments.length > 0
  const seg = segMode ? ramya!.segments.find((s) => s.key === segKey) : undefined
  const openSeg = (key: string) => { setSegKey(key); go('segment') }
  const registered = !!state?.participant
  const rw = registered && segMode ? ramya!.rewards : undefined
  const mapHome = registered && segMode && view === 'home'

  return (
    <div className="relative min-h-screen" style={{ backgroundColor: GAME_BG }}>
      <GameStyle />
      <Topo />
      <Hud
        rank={mapHome || view === 'segment' ? rw?.climb.rank : undefined} applicants={rw?.climb.applicants}
        streak={rw?.streakDays} xp={rw?.xp}
        right={state?.preview ? <span className="rounded-full bg-amber-400 px-2 py-1 text-[10px] font-semibold text-amber-950">Preview</span> : undefined} />

      <main className="relative z-10 mx-auto max-w-5xl px-4 py-4 sm:px-6 sm:py-6">
        {loadError && <Notice tone="error">Could not reach CentuMania. Check your connection and <button className="font-bold underline" onClick={() => void refresh()}>try again</button>.</Notice>}
        {!state && !loadError && <div className="flex h-64 items-center justify-center font-mono text-[13px] uppercase tracking-[0.14em] text-slate-500">Syncing study path…</div>}

        {state && !state.available && <Unavailable />}

        {state?.available && config && !registered && (
          <Landing config={config} state={state} onRegistered={refresh} />
        )}

        {state?.available && config && registered && state.missions && (
          <>
            {mapHome && (
              <RamyaHome ramya={ramya!} title={`${config.title} · ${config.subject}`} topic={`${config.topic} · ${config.chapter}`}
                firstName={(state.participant?.name ?? '').split(/\s+/)[0]} onOpen={openSeg} onReport={() => go('report')} onInvite={() => go('invite')} />
            )}
            {!mapHome && <Panel dark={view === 'segment'}>
            {view === 'home' && !segMode && <Home state={state} config={config} go={go} />}
            {view === 'segment' && seg && (
              <SegmentStep key={seg.key} seg={seg} minWatchPct={ramya!.minWatchPct} rewards={ramya!.rewards} onBack={backHome} onChanged={refresh}
                isLast={seg.position === ramya!.segments.length}
                onNext={() => { const n = ramya!.segments.find((s) => s.position === seg.position + 1); void refresh(); if (n) openSeg(n.key); else go('report') }} />
            )}
            {view === 'class' && (
              <ClassStep config={config} mission={mission(state, 'class')} initialSeconds={state.participant?.classSeconds ?? 0}
                onBack={backHome} onMissions={onMissions} onNext={() => go('reading')} />
            )}
            {view === 'reading' && (
              <ReadingStep config={config} mission={mission(state, 'reading')} startedAt={state.participant?.readingStartedAt ?? null}
                onBack={backHome} onMissions={onMissions} onNext={() => go('revision')} />
            )}
            {view === 'revision' && (
              <RevisionStep config={config} mission={mission(state, 'revision')} startedAt={state.participant?.revisionStartedAt ?? null}
                onBack={backHome} onMissions={onMissions} onNext={() => go('practice')} />
            )}
            {view === 'practice' && (
              <Exam key="practice" kind="practice" minutes={0} questionCount={state.pools?.practice ?? config.practiceCount} negativeMark={0}
                onBack={backHome} onMissions={onMissions} onNext={() => go('challenge')} />
            )}
            {view === 'challenge' && (
              <Exam key="challenge" kind="challenge" minutes={config.challengeMinutes} questionCount={state.pools?.challenge ?? config.challengeCount}
                negativeMark={config.negativeMark} onBack={backHome} onMissions={onMissions} onNext={() => go('report')} />
            )}
            {view === 'report' && !segMode && <ReportStep onBack={backHome} onInvite={() => go('invite')} />}
            {view === 'report' && segMode && <RamyaReportStep onBack={backHome} onInvite={() => go('invite')} />}
            {view === 'invite' && <InviteStep config={config} alreadyInterested={!!state.participant?.cohortInterestAt} onBack={backHome} />}
            </Panel>}
          </>
        )}
      </main>

      <footer className="mx-auto max-w-5xl px-4 pb-32 pt-2 text-[12px] text-slate-500 sm:px-6 print:hidden">
        CentuMania · Winning is a Habit. · <Link href="/privacy" className="underline">Privacy</Link> · <Link href="/terms" className="underline">Terms</Link>
      </footer>
    </div>
  )
}

const mission = (state: Day0State, key: MissionKey) => state.missions!.find((m) => m.key === key)!

function Unavailable() {
  return (
    <Card className="mx-auto mt-10 max-w-lg text-center">
      <H2>Day 0 is not open right now</H2>
      <p className="mt-2 text-[14px] leading-relaxed text-gray-600">
        The free demo day is being prepared. Message us on WhatsApp and we will tell you when it opens.
      </p>
      <a href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer"
        className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-gray-900 px-5 text-[14px] font-bold text-white hover:bg-black">
        Message CentuMania on WhatsApp
      </a>
    </Card>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Welcome + registration
// ─────────────────────────────────────────────────────────────────────────────
function Landing({ config, state, onRegistered }: { config: Day0Config; state: Day0State; onRegistered: () => Promise<void> }) {
  const outline = state.outline ?? []
  const segMode = outline.length > 0
  // Segment time = the class itself plus a short allowance for notes and the assessment.
  const journey = segMode
    ? [
        ...outline.map((s) => ({ title: `Segment ${s.position} — ${s.title}`, text: `${s.summary} Watch the class, read the notes, then master the assessment (100%) to unlock the next segment.`, minutes: Math.round(s.seconds / 60) + 8 })),
        { title: 'Get your Day 0 performance report', text: 'What Nila recorded: class playback, first-attempt accuracy, every retry, the concepts you missed and whether revising helped.', minutes: 5 },
      ]
    : [
        ...config.missions.map((m) => ({ title: m.title, text: m.description, minutes: m.minutes })),
        { title: 'Get your performance report', text: 'Accuracy, topic-wise results, strengths, gaps, your rank and what to do next.', minutes: 5 },
      ]
  const totalMinutes = journey.reduce((s, j) => s + j.minutes, 0) - 5

  if (segMode) return <GameLanding config={config} outline={outline} minutes={totalMinutes + 5} form={<Register state={state} onRegistered={onRegistered} />} />

  return (
    <div className="grid gap-6 rounded-[28px] bg-[#FAFAF8] p-4 sm:p-7 lg:grid-cols-[1fr_380px] lg:items-start">
      <div>
        <Eyebrow>Welcome to {config.title}</Eyebrow>
        <h1 className="mt-2 text-[30px] font-semibold leading-[1.1] tracking-tight text-gray-900 sm:text-[38px]">
          One real study day from the CentuMania cohort.
        </h1>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-gray-700">{config.description}</p>

        <div className="mt-5 rounded-lg border border-gray-200/80 p-5" style={{ background: IVORY }}>
          <p className="text-[12px] font-bold uppercase tracking-wider text-gray-500">Today’s topic</p>
          <p className="mt-1 text-[18px] font-semibold text-gray-900">{config.topic}</p>
          <p className="text-[13.5px] text-gray-600">{config.subject} · {config.chapter}{config.instructor ? ` · ${config.instructor}` : ''}</p>
        </div>

        <h2 className="mt-8 text-[17px] font-semibold text-gray-900">What you will do today</h2>
        <p className="mt-1 text-[13px] text-gray-600">About {totalMinutes + 5} minutes in all. You can stop and come back — your progress is saved.</p>
        <ol className="mt-4 space-y-3">
          {journey.map((j, i) => (
            <li key={j.title} className="flex gap-3.5 rounded-lg border border-gray-200/80 bg-white p-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-50 text-[13px] font-semibold text-gray-900">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[14px] font-bold text-gray-900">{j.title}</p>
                  <span className="shrink-0 text-[12px] font-semibold text-gray-500">{j.minutes} min</span>
                </div>
                <p className="mt-0.5 text-[13px] leading-relaxed text-gray-600">{j.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <div className="lg:sticky lg:top-6">
        <Register state={state} onRegistered={onRegistered} />
      </div>
    </div>
  )
}

const inputCls = 'mt-1.5 w-full min-h-[44px] rounded-xl border border-gray-300 bg-white px-3.5 text-[15px] text-gray-900 focus:border-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-300'
const labelCls = 'block text-[13px] font-semibold text-gray-800'

function Register({ state, onRegistered }: { state: Day0State; onRegistered: () => Promise<void> }) {
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [form, setForm] = useState({ name: '', phone: '', email: '', password: '', targetExam: '', language: '' })
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const signedIn = state.signedIn

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!form.targetExam || !form.language) { setError('Choose your target exam and preferred language.'); return }
    const supabase = getSupabaseBrowserClient()
    setBusy(true)
    try {
      if (!signedIn) {
        const email = form.email.trim().toLowerCase()
        if (mode === 'new') {
          if (form.name.trim().length < 2) { setError('Enter your full name.'); return }
          if (!/^[6-9][0-9]{9}$/.test(form.phone)) { setError('Enter a valid 10-digit Indian mobile number.'); return }
          if (!email.includes('@')) { setError('Enter a valid email address.'); return }
          if (form.password.length < 8) { setError('Choose a password of at least 8 characters.'); return }
          if (!consent) { setError('Please agree to the Privacy Policy and Terms to continue.'); return }
          const res = await fetch('/api/auth/register', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: form.name.trim(), phone: form.phone, email, password: form.password, whatsappOptIn: false }),
          })
          if (!res.ok) {
            const body = (await res.json().catch(() => ({}))) as { error?: string }
            setError(body.error ?? 'Registration failed. Please try again.')
            if (res.status === 409) setMode('existing')
            return
          }
        }
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password: form.password })
        if (signInError) { setError(mode === 'new' ? 'Your account was created. Please sign in to continue.' : 'Email or password is incorrect.'); setMode('existing'); return }
      }
      const r = await api<{ error?: string }>('/api/day0/enroll', { targetExam: form.targetExam, language: form.language, visitorId: visitorId() })
      if (!r.ok) { setError(r.data.error ?? 'Could not start Day 0. Please try again.'); return }
      await onRegistered()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <h2 className="text-[18px] font-semibold text-gray-900">Create your player — start Level 1</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-gray-600">
        {signedIn ? `Signed in as ${state.account?.name || state.account?.email}. Two quick answers and you are in.` : 'Free. No payment details. Takes under a minute.'}
      </p>

      {!signedIn && (
        <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1" role="tablist" aria-label="Account">
          {(['new', 'existing'] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setError(null) }}
              className={`min-h-[40px] rounded-lg text-[13px] font-bold ${mode === m ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'}`}>
              {m === 'new' ? 'I am new' : 'I have an account'}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={submit} className="mt-4 space-y-3.5" noValidate>
        {!signedIn && mode === 'new' && (
          <>
            <div><label htmlFor="d0-name" className={labelCls}>Full name</label>
              <input id="d0-name" className={inputCls} value={form.name} onChange={set('name')} autoComplete="name" required /></div>
            <div><label htmlFor="d0-phone" className={labelCls}>Mobile number</label>
              <input id="d0-phone" className={inputCls} value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                inputMode="numeric" autoComplete="tel-national" placeholder="10-digit number" required /></div>
          </>
        )}
        {!signedIn && (
          <>
            <div><label htmlFor="d0-email" className={labelCls}>Email</label>
              <input id="d0-email" type="email" className={inputCls} value={form.email} onChange={set('email')} autoComplete="email" required /></div>
            <div><label htmlFor="d0-pass" className={labelCls}>{mode === 'new' ? 'Choose a password' : 'Password'}</label>
              <input id="d0-pass" type="password" className={inputCls} value={form.password} onChange={set('password')}
                autoComplete={mode === 'new' ? 'new-password' : 'current-password'} required />
              {mode === 'new' && <p className="mt-1 text-[12px] text-gray-500">At least 8 characters. You will use it to come back to your report.</p>}
              {mode === 'existing' && <p className="mt-1 text-[12px]"><Link href="/auth/forgot-password" className="font-semibold text-gray-900 underline">Forgot password?</Link></p>}
            </div>
          </>
        )}
        <div><label htmlFor="d0-exam" className={labelCls}>Target examination</label>
          <select id="d0-exam" className={inputCls} value={form.targetExam} onChange={set('targetExam')} required>
            <option value="">Select…</option>
            {TARGET_EXAMS.map((x) => <option key={x} value={x}>{x}</option>)}
          </select></div>
        <div><label htmlFor="d0-lang" className={labelCls}>Preferred language</label>
          <select id="d0-lang" className={inputCls} value={form.language} onChange={set('language')} required>
            <option value="">Select…</option>
            {LANGUAGES.map((x) => <option key={x} value={x}>{x}</option>)}
          </select></div>

        {!signedIn && mode === 'new' && (
          <label className="flex items-start gap-2.5 text-[12.5px] leading-relaxed text-gray-600">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-gray-300 text-gray-900" />
            <span>I agree to the <Link href="/privacy" className="font-semibold text-gray-900 underline">Privacy Policy</Link> and <Link href="/terms" className="font-semibold text-gray-900 underline">Terms</Link>. CentuMania may contact me about this demo and the cohort.</span>
          </label>
        )}

        {error && <Notice tone="error">{error}</Notice>}
        <Btn type="submit" full loading={busy}>▶ Start Level 1 — free</Btn>
      </form>
    </Card>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Student dashboard: progress + mission board
// ─────────────────────────────────────────────────────────────────────────────
const STATUS_STYLE: Record<MissionState['status'], { label: string; cls: string }> = {
  locked:      { label: 'Locked',      cls: 'bg-gray-100 text-gray-500' },
  available:   { label: 'Available',   cls: 'bg-gray-50 text-gray-900 ring-1 ring-inset ring-gray-300' },
  in_progress: { label: 'In progress', cls: 'bg-white text-amber-800 ring-1 ring-inset ring-amber-200' },
  completed:   { label: 'Completed',   cls: 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200' },
}

function Home({ state, config, go }: { state: Day0State; config: Day0Config; go: (v: View) => void }) {
  const missions = state.missions!
  const done = missions.filter((m) => m.status === 'completed').length
  const next = missions.find((m) => m.status === 'available' || m.status === 'in_progress')
  const allDone = done === missions.length
  const hasReport = state.attempts?.practice.status === 'submitted' || state.attempts?.challenge.status === 'submitted'
  const firstName = (state.participant?.name ?? '').split(/\s+/)[0]

  return (
    <div>
      <Eyebrow>{config.title} · {config.subject}</Eyebrow>
      <H2>{allDone ? `Day 0 complete${firstName ? `, ${firstName}` : ''}.` : `Today’s plan${firstName ? `, ${firstName}` : ''}`}</H2>
      <p className="mt-1 text-[13.5px] text-gray-600">{config.topic} · {config.chapter}</p>

      <Card ivory className="mt-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[12px] font-bold uppercase tracking-wider text-gray-500">Progress</p>
            <p className="mt-0.5 text-[22px] font-semibold tabular-nums text-gray-900">{done} of {missions.length} missions</p>
          </div>
          <p className="text-[14px] font-bold tabular-nums text-gray-900">{state.xp ?? 0} / {state.maxXp ?? 0} XP</p>
        </div>
        <div className="mt-3"><Bar value={done} max={missions.length} label="Missions completed" /></div>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          {next && <Btn onClick={() => go(next.key)}>{next.status === 'in_progress' ? 'Continue' : 'Start'}: {next.title} →</Btn>}
          {allDone && <Btn onClick={() => go('report')}>See my performance report →</Btn>}
          {allDone && <Btn variant="secondary" onClick={() => go('invite')}>See the full cohort</Btn>}
        </div>
      </Card>

      <h3 className="mt-7 text-[15px] font-semibold text-gray-900">Daily missions</h3>
      <ol className="mt-3 space-y-3">
        {missions.map((m, i) => {
          const st = STATUS_STYLE[m.status], locked = m.status === 'locked'
          return (
            <li key={m.key} className={`rounded-lg border border-gray-200/80 bg-white p-4 sm:p-5 ${locked ? 'opacity-70' : ''}`}>
              <div className="flex items-start gap-3.5">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold ${m.status === 'completed' ? 'bg-emerald-600 text-white' : 'bg-gray-50 text-gray-900'}`}>
                  {m.status === 'completed' ? '✓' : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[14.5px] font-bold text-gray-900">Mission {i + 1} — {m.title}</p>
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${st.cls}`}>{st.label}</span>
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-gray-600">{m.description}</p>
                  <p className="mt-2 text-[12px] text-gray-500">
                    <span className="font-semibold text-gray-700">{m.minutes} min</span> · {m.status === 'completed' ? `${m.earnedXp} XP earned` : `${m.xp} XP`} · Completes when: {m.condition}
                  </p>
                  {m.key === 'class' && m.progress && m.status === 'in_progress' && (
                    <div className="mt-2 max-w-xs"><Bar value={m.progress.done} max={m.progress.needed} label="Class time recorded" /></div>
                  )}
                </div>
                {!locked && (
                  <Btn variant={m.status === 'completed' ? 'secondary' : 'primary'} onClick={() => go(m.key)} className="shrink-0 px-4">
                    {m.status === 'completed' ? 'Review' : m.status === 'in_progress' ? 'Continue' : 'Start'}
                  </Btn>
                )}
              </div>
            </li>
          )
        })}
      </ol>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <button type="button" onClick={() => go('report')} disabled={!hasReport}
          className="min-h-[64px] rounded-lg border border-gray-200/80 bg-white p-4 text-left hover:border-gray-300 disabled:cursor-not-allowed disabled:opacity-60">
          <p className="text-[14px] font-bold text-gray-900">Performance report and leaderboard</p>
          <p className="mt-0.5 text-[12.5px] text-gray-600">{hasReport ? 'Open your results, rank and next actions.' : 'Unlocks after your first submitted test.'}</p>
        </button>
        <button type="button" onClick={() => go('invite')}
          className="min-h-[64px] rounded-lg border border-gray-200/80 bg-white p-4 text-left hover:border-gray-300">
          <p className="text-[14px] font-bold text-gray-900">The full CentuMania cohort</p>
          <p className="mt-0.5 text-[12.5px] text-gray-600">What the complete programme includes and how to join.</p>
        </button>
      </div>
    </div>
  )
}
