'use client'

/**
 * The public front page (owner, 20 Dec 2026: the whole site in the tournament's
 * look, with nothing that contradicts the 18 Dec decisions).
 *
 * Every date, the trial length, the closing time, the test slot, the field size
 * and the refund slabs come from /api/tournament/state (the admin-set course
 * rows); the four prices come from src/data/pricing.ts. Nothing here is a
 * result claim, a testimonial or a prediction.
 */
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { EscapeRoom } from '@/src/components/tournament/EscapeRoom'
import { GameStyle } from '@/src/components/day0/game'
import { getSupabaseBrowserClient } from '@/src/lib/supabase/client'
import { UDC_PLANS } from '@/src/data/pricing'
import type { TournamentState } from '@/src/lib/tournament/server'

const BG = '#080b10'
const CARD = 'rounded-xl border border-[#232f42] bg-[#0f141d]'
const MONO = 'font-mono tabular-nums'
const TA = { fontFamily: 'var(--font-ta), "Noto Sans Tamil", sans-serif' }
const CHIP = `${MONO} rounded-full border px-3 py-1.5 text-[11px] uppercase tracking-[0.08em]`
const H2 = 'text-[13px] font-bold uppercase tracking-[0.1em] text-[#8B95A7]'

const dayOf = (d: string | null) => (d ? new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : 'to be announced')
const timeOf = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : 'to be announced')

const STEPS: { n: string; en: string; ta: string; more: string }[] = [
  { n: '01', en: 'Enter the day’s room', ta: 'இன்றைய அறைக்குள் நுழையுங்கள்', more: 'Each day is one locked room. Only today’s room is open, and its classes are the doors inside it.' },
  { n: '02', en: 'Watch the whole class', ta: 'முழு வகுப்பையும் பாருங்கள்', more: 'Walk to a door to open its class. The questions open only after you have watched 100% of it.' },
  { n: '03', en: 'Answer the questions', ta: 'கேள்விகளுக்குப் பதிலளியுங்கள்', more: 'At least one question for every minute of class, in English and Tamil. Your first attempt is the one that counts.' },
  { n: '04', en: 'Sit the 7 AM test', ta: 'காலை 7 மணி தேர்வு', more: 'Next morning, 25 questions on yesterday’s topics. +1 for a right answer, −0.25 for a wrong one. Miss the slot and that test is gone.' },
]

export default function TournamentLanding() {
  const router = useRouter()
  const [state, setState] = useState<TournamentState | null>(null)
  const [avatar, setAvatar] = useState<'m' | 'f'>('m')

  useEffect(() => {
    let off = false
    ;(async () => {
      try {
        const { data: { session } } = await getSupabaseBrowserClient().auth.getSession()
        if (off) return
        // "/?preview" shows the landing to a signed-in visitor (for the owner's review).
        if (session && !new URLSearchParams(window.location.search).has('preview')) { router.replace('/tournament'); return }
      } catch { /* signed out */ }
      try {
        const r = await fetch('/api/tournament/state', { cache: 'no-store' })
        if (!off && r.ok) setState(await r.json() as TournamentState)
      } catch { /* the page still reads without live dates */ }
    })()
    return () => { off = true }
  }, [router])

  const courses = state?.courses ?? []
  const c = courses.find((x) => x.key === 'p2') ?? courses[0] ?? null
  const open = new Set(courses.map((x) => x.key))
  const slabs = state?.slabs ?? []
  const field = c ? c.fieldSize.toLocaleString('en-IN') : '—'

  return (
    <div className="min-h-screen text-[#F3F5F8] antialiased" style={{ backgroundColor: BG, fontFamily: 'var(--font-inter), Inter, system-ui, sans-serif' }}>
      <GameStyle />

      {/* ── Top bar ── */}
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-3.5">
        <Link href="/" className="flex items-center gap-2.5">
          <span className={`${MONO} flex h-9 w-9 items-center justify-center rounded-lg border border-[#10b981]/60 text-[12px] font-bold text-[#10b981]`}>CM</span>
          <span>
            <span className="block text-[15px] font-extrabold tracking-[0.04em]">CENTUMANIA</span>
            <span className={`${MONO} block text-[9.5px] uppercase tracking-[0.14em] text-[#8B95A7]`}>Puducherry UDC · The Tournament</span>
          </span>
        </Link>
        <Link href="/auth/login" className="rounded-lg border border-[#232f42] px-3.5 py-2 text-[13px] font-semibold text-[#F3F5F8]">Sign in</Link>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 pb-16">
        {/* ── Hero ── */}
        <section className="pt-4 lg:grid lg:grid-cols-[0.95fr_1.05fr] lg:items-center lg:gap-8">
          <div>
            <p className={`${MONO} text-[11px] uppercase tracking-[0.14em] text-[#10b981]`}>3D Escape Arena {'//'} {c ? `${c.days} days` : 'Tournament'}</p>
            <h1 className="mt-2 text-[34px] font-extrabold leading-[1.08] tracking-tight sm:text-[46px]">
              {field} start.<br />Finish every day.<br /><span className="text-[#f59e0b]">Climb to #1.</span>
            </h1>
            <p className="mt-2 text-[15px] text-[#c4cbd8]" style={TA}>தினமும் பணியை முடியுங்கள். தரவரிசையில் ஏறுங்கள்.</p>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[#c4cbd8]">
              One room a day. Watch each class in full, answer its questions, sit the 7 AM test. Your rank moves only for work you actually did.
            </p>
            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <Link href="/auth/register" className="rounded-lg bg-[#f59e0b] px-5 py-3.5 text-center text-[15px] font-bold text-[#0B0E14]">
                {c && c.trialDays > 0 ? `Start free — first ${c.trialDays} days` : 'Enter the tournament'}
              </Link>
              <Link href="/tournament" className="rounded-lg border border-[#232f42] px-5 py-3.5 text-center text-[15px] font-semibold text-[#F3F5F8]">See the arena</Link>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <span className={CHIP} style={{ borderColor: '#f59e0b80', color: '#f59e0b' }}>Starts {dayOf(c?.startsOn ?? null)}</span>
              {c && c.trialDays > 0 && <span className={CHIP} style={{ borderColor: '#10b98180', color: '#10b981' }}>{c.trialDays} days free</span>}
              <span className={CHIP} style={{ borderColor: '#38bdf880', color: '#38bdf8' }}>Entry closes {timeOf(c?.entryClosesAt ?? null)}</span>
            </div>
          </div>

          <div className="mt-6 lg:mt-0">
            {c ? (
              <EscapeRoom dayNo={c.room} fieldSize={c.fieldSize} rank={c.fieldSize} streak={null} closesAt={c.entryClosesAt}
                tasks={c.tasks.map((t) => ({ id: t.id, code: t.code, title: t.title, open: t.open, state: 'locked' as const }))}
                locked lockedText="Sign in to step into the room." nextDay={c.room < c.days ? c.room + 1 : null}
                onOpen={() => router.push('/auth/register')} mission={false} onEnter={() => router.push('/auth/register')} onLeave={() => {}}
                avatar={avatar} onAvatar={setAvatar} />
            ) : (
              <div className={`${CARD} flex aspect-[4/3] items-center justify-center text-[13px] text-[#8B95A7]`}>Loading the arena…</div>
            )}
            <p className={`${MONO} mt-2 text-center text-[10.5px] uppercase tracking-[0.12em] text-[#8B95A7]`}>Live 3D room · pick your player · Male / Female</p>
          </div>
        </section>

        {/* ── How a day works ── */}
        <section className="mt-12">
          <h2 className={H2}>How one day works <span style={TA}>· ஒரு நாள் எப்படி</span></h2>
          <ol className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {STEPS.map((s) => (
              <li key={s.n} className={`${CARD} p-4`}>
                <span className={`${MONO} text-[11px] text-[#10b981]`}>{s.n}</span>
                <p className="mt-1 text-[16px] font-bold">{s.en}</p>
                <p className="text-[13px] text-[#8B95A7]" style={TA}>{s.ta}</p>
                <p className="mt-2 text-[14px] leading-relaxed text-[#c4cbd8]">{s.more}</p>
              </li>
            ))}
          </ol>
          {c?.window && <p className="mt-3 text-[13px] text-[#8B95A7]">The 7 AM test runs {c.window.start} to {c.window.end}. It is one test, common to both papers.</p>}
        </section>

        {/* ── Rank and index ── */}
        <section className="mt-12 grid gap-2.5 lg:grid-cols-2">
          <div className={`${CARD} p-4`}>
            <h2 className={H2}>Your rank</h2>
            <p className={`${MONO} mt-3 text-[34px] font-bold text-[#f59e0b]`}>#{field} <span className="text-[#8B95A7]">→</span> #1</p>
            <p className="mt-2 text-[14px] leading-relaxed text-[#c4cbd8]">
              Everyone starts at the back of a field of {field}. Each finished task and each 7 AM test moves you forward.
            </p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-[#8B95A7]">
              The rank is CentuMania’s accountability score for the work you did. It is not a prediction of your exam result, and the places are not real candidates.
            </p>
          </div>
          <div className={`${CARD} p-4`}>
            <h2 className={H2}>Centum Index</h2>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-[#232f42] p-3">
                <p className={`${MONO} text-[22px] font-bold text-[#10b981]`}>50%</p>
                <p className="mt-0.5 text-[13px] text-[#c4cbd8]">The course: tasks finished, first-attempt accuracy, streak.</p>
              </div>
              <div className="rounded-lg border border-[#232f42] p-3">
                <p className={`${MONO} text-[22px] font-bold text-[#38bdf8]`}>50%</p>
                <p className="mt-0.5 text-[13px] text-[#c4cbd8]">The 7 AM test: showing up and scoring.</p>
              </div>
            </div>
            <p className="mt-3 text-[13px] leading-relaxed text-[#8B95A7]">Each paper has its own index. The Centum Index is the average of the two.</p>
            {slabs.length > 0 && (
              <>
                <p className={`${MONO} mt-4 text-[11px] uppercase tracking-[0.1em] text-[#8B95A7]`}>Refund vault · Arena plan</p>
                <div className="mt-2 flex gap-2">
                  {slabs.map((s) => (
                    <div key={s.min} className="flex-1 rounded-lg border border-[#232f42] p-2.5 text-center">
                      <p className={`${MONO} text-[11px] text-[#8B95A7]`}>Index {s.min}+</p>
                      <p className={`${MONO} text-[18px] font-bold text-[#10b981]`}>{s.pct}%</p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[12.5px] text-[#8B95A7]">Share of the fee returned at each Centum Index level.</p>
              </>
            )}
          </div>
        </section>

        {/* ── Plans ── */}
        <section className="mt-12">
          <h2 className={H2}>Maiden batch plans <span style={TA}>· கட்டணம்</span></h2>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {UDC_PLANS.map((p) => {
              const ready = courses.length === 0 || p.courses.every((k) => open.has(k))
              const best = p.key === 'arena'
              return (
                <div key={p.key} className={`${CARD} flex flex-col p-4`} style={best ? { borderColor: '#f59e0b99', backgroundColor: '#f59e0b0d' } : undefined}>
                  <p className="text-[15px] font-bold">{p.name}</p>
                  <p className={`${MONO} mt-1 text-[26px] font-bold ${best ? 'text-[#f59e0b]' : 'text-[#F3F5F8]'}`}>₹{p.priceINR.toLocaleString('en-IN')}</p>
                  <ul className="mt-2 flex-1 space-y-1 text-[13px] text-[#c4cbd8]">
                    <li>{p.courses.length === 2 ? 'Paper I and Paper II' : p.courses[0] === 'p1' ? 'Paper I' : 'Paper II'}</li>
                    {p.leaderboard && <li>Rank board</li>}
                    {p.refundScheme && <li>Refund vault</li>}
                  </ul>
                  {!ready && <p className="mt-2 text-[12px] text-[#f59e0b]">Paper I is not open yet.</p>}
                </div>
              )
            })}
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-[#8B95A7]">
            {c && c.trialDays > 0 ? `The first ${c.trialDays} days are free. No payment is needed until entry closes on ${timeOf(c.entryClosesAt)}. ` : ''}
            One-time fee for this batch. No auto-renewal.
          </p>
        </section>

        {/* ── Closing ── */}
        <section className={`${CARD} mt-12 p-5 text-center`}>
          <p className="text-[22px] font-extrabold tracking-tight">Take accountability.</p>
          <p className="mt-1 text-[14px] text-[#c4cbd8]" style={TA}>பொறுப்பை ஏற்றுக்கொள்ளுங்கள்.</p>
          <Link href="/auth/register" className="mx-auto mt-4 block max-w-xs rounded-lg bg-[#f59e0b] px-5 py-3.5 text-[15px] font-bold text-[#0B0E14]">
            {c && c.trialDays > 0 ? `Start free — first ${c.trialDays} days` : 'Enter the tournament'}
          </Link>
        </section>
      </main>

      <footer className="border-t border-[#232f42]">
        <div className={`${MONO} mx-auto flex w-full max-w-5xl flex-wrap gap-x-5 gap-y-2 px-4 py-5 text-[11px] uppercase tracking-[0.1em] text-[#8B95A7]`}>
          <Link href="/about">About</Link><Link href="/contact">Contact</Link><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/refund">Refund policy</Link>
          <span className="ml-auto">Winning is a habit</span>
        </div>
      </footer>
    </div>
  )
}
