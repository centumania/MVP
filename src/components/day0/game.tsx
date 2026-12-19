'use client'

/**
 * Day 0 — the shell: design tokens, top bar, bottom sheet, rolling numbers,
 * icons and sound. Presentation only. Every number shown through these
 * pieces is handed in by the caller, who read it from the server.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'

export const fmtN = (n: number) => n.toLocaleString('en-IN')

// ── Sound ───────────────────────────────────────────────────────────────────
const SOUND_KEY = 'cm:day0:sound'
let audio: AudioContext | null = null
export function soundOn(): boolean {
  try { return localStorage.getItem(SOUND_KEY) !== 'off' } catch { return false }
}
function tone(freq: number, at: number, dur: number, gain = 0.07, type: OscillatorType = 'triangle') {
  if (!soundOn()) return
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume()
    const t = audio.currentTime + at, o = audio.createOscillator(), g = audio.createGain()
    o.type = type; o.frequency.setValueAtTime(freq, t)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(gain, t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur + 0.05)
  } catch { /* no sound is fine */ }
}
export const sfx = {
  tap: () => tone(520, 0, 0.08, 0.05),
  star: (i: number) => tone([660, 784, 988][i] ?? 988, 0, 0.35),
  win: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.12 * i, 0.4)) },
  fail: () => { tone(330, 0, 0.25, 0.06, 'sine'); tone(262, 0.18, 0.4, 0.06, 'sine') },
}

// ── Tokens, motion and the dark scope ───────────────────────────────────────
/**
 * Design tokens: canvas #0B0E14, card #131822, raised #1A2130, text #F3F5F8 /
 * #8B95A7 / #525C70, accent #F59E0B, cleared #10B981. Anything inside
 * `.d0-dark` that was written with the neutral grey utilities is re-mapped to
 * these tokens here, so every nested component follows one palette.
 */
export function GameStyle() {
  return (
    <style>{`
      @keyframes d0-sheet { from { transform: translateY(40px); opacity: 0 } to { transform: translateY(0); opacity: 1 } }
      @keyframes d0-pulse { 0% { transform: scale(1); opacity: .9 } 100% { transform: scale(2.1); opacity: 0 } }
      .d0-sheet { animation: d0-sheet .28s ease-out both }
      .d0-pulse { animation: d0-pulse 1.8s ease-out infinite }
      @keyframes d0-sonar { 0% { r: 7px; opacity: .9 } 100% { r: 26px; opacity: 0 } }
      .d0-sonar { animation: d0-sonar 2s ease-out infinite }
      @media (prefers-reduced-motion: reduce) { .d0-sheet, .d0-pulse, .d0-sonar { animation: none !important } }

      .d0-dark { color: #F3F5F8; color-scheme: dark }
      .d0-dark .text-gray-900, .d0-dark .text-gray-800, .d0-dark .text-slate-900 { color: #F3F5F8 }
      .d0-dark .text-gray-700 { color: #C3CAD6 }
      .d0-dark .text-gray-600, .d0-dark .text-gray-500 { color: #8B95A7 }
      .d0-dark .hover\\:text-gray-900:hover { color: #F3F5F8 }
      .d0-dark .bg-white, .d0-dark .d0-card { background: #131822 !important }
      .d0-dark .bg-gray-50, .d0-dark .bg-gray-100, .d0-dark .hover\\:bg-gray-50:hover { background: #1A2130 }
      .d0-dark .bg-gray-200, .d0-dark .bg-gray-200\\/80, .d0-dark .bg-gray-300 { background: rgba(255,255,255,.12) }
      .d0-dark .bg-gray-900, .d0-dark .bg-slate-900 { background: #F3F5F8 }
      .d0-dark .bg-gray-900.text-white, .d0-dark .bg-slate-900.text-white { color: #0B0E14 }
      .d0-dark [class*="border-gray-"] { border-color: rgba(255,255,255,.08) }
      .d0-dark .border-gray-300 { border-color: rgba(255,255,255,.16) }
      .d0-dark .border-gray-900, .d0-dark .border-slate-900 { border-color: #F3F5F8 }
      .d0-dark [class*="ring-gray-"] { --tw-ring-color: rgba(255,255,255,.16) }
      .d0-dark .bg-emerald-50, .d0-dark .bg-emerald-50\\/40 { background: rgba(16,185,129,.10) }
      .d0-dark [class*="text-emerald-"] { color: #34D399 }
      .d0-dark [class*="border-emerald-"], .d0-dark [class*="ring-emerald-"] { border-color: rgba(16,185,129,.35); --tw-ring-color: rgba(16,185,129,.35) }
      .d0-dark .bg-red-50, .d0-dark .bg-red-50\\/40 { background: rgba(239,68,68,.10) }
      .d0-dark .text-red-700, .d0-dark .text-red-800 { color: #F87171 }
      .d0-dark [class*="border-red-"] { border-color: rgba(239,68,68,.35) }
      .d0-dark [class*="text-amber-"] { color: #F59E0B }
      .d0-dark .d0-card { box-shadow: none }
      .d0-dark .d0-cta { background: #F59E0B; color: #0B0E14 }
      .d0-dark .d0-cta:hover { background: #fbbf24 }
      .d0-dark .d0-live { border-color: #F59E0B !important }
      .d0-dark .d0-locked { opacity: .72 }
    `}</style>
  )
}

// ── Icons ───────────────────────────────────────────────────────────────────
export function LockIcon({ open = false, className = '' }: { open?: boolean; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d={open ? 'M8 11V8a4 4 0 017.5-2' : 'M8 11V8a4 4 0 018 0v3'} />
    </svg>
  )
}
export function CheckIcon({ className = '' }: { className?: string }) {
  return <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
}

/** A progress ring with something drawn in its centre. */
export function Ring({ pct, size = 28, stroke = 2.5, color = '#F59E0B', track = 'rgba(255,255,255,0.12)', children, className = '' }: {
  pct: number; size?: number; stroke?: number; color?: string; track?: string; children?: ReactNode; className?: string
}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct))
  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center ${className}`} style={{ width: size, height: size }}>
      <svg aria-hidden viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - p / 100)} style={{ transition: 'stroke-dashoffset .6s ease, stroke .4s ease' }} />
      </svg>
      <span className="relative flex items-center justify-center">{children}</span>
    </span>
  )
}

// ── Contour lines behind every screen ───────────────────────────────────────
const TOPO = (() => {
  const out: string[] = []
  for (const [cx, cy, n] of [[70, 150, 9], [350, 520, 9], [110, 880, 8]]) {
    for (let k = 1; k <= n; k++) {
      let d = ''
      for (let a = 0; a < 360; a += 6) {
        const t = (a * Math.PI) / 180, r = k * 30 * (1 + 0.16 * Math.sin(3 * t + k * 0.7) + 0.09 * Math.cos(5 * t - k))
        d += `${a ? 'L' : 'M'}${(cx + r * Math.cos(t)).toFixed(1)} ${(cy + r * 0.8 * Math.sin(t)).toFixed(1)}`
      }
      out.push(d + 'Z')
    }
  }
  return out
})()
export function Topo() {
  return (
    <svg aria-hidden className="pointer-events-none fixed inset-0 z-0 h-full w-full print:hidden" viewBox="0 0 420 1000" preserveAspectRatio="xMidYMid slice">
      <g fill="none" stroke="#fff" strokeOpacity="0.055">{TOPO.map((d, i) => <path key={i} d={d} strokeWidth="1" vectorEffect="non-scaling-stroke" />)}</g>
    </svg>
  )
}

/** The canvas behind every Day 0 screen. */
export const GAME_BG = '#0B0E14'

/** The surface a screen sits on: warm paper for long reading, or the dark scope. */
export function Panel({ children, className = '', dark = false }: { children: ReactNode; className?: string; dark?: boolean }) {
  return dark ? <div className={`d0-dark ${className}`}>{children}</div> : <div className={`rounded-xl bg-[#F7F6F2] p-4 sm:p-7 ${className}`}>{children}</div>
}

/** The one accent button a screen is allowed. */
export function PlayButton({ children, onClick, className = '', type = 'button' }: { children: ReactNode; onClick?: () => void; className?: string; type?: 'button' | 'submit' }) {
  return (
    <button type={type} onClick={() => { sfx.tap(); onClick?.() }}
      className={`inline-flex min-h-[52px] items-center justify-center rounded-lg bg-[#F59E0B] px-6 text-[15px] font-semibold text-[#0B0E14] transition-colors hover:bg-[#fbbf24] active:bg-[#d97706] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-white ${className}`}>
      {children}
    </button>
  )
}

// ── HUD ─────────────────────────────────────────────────────────────────────
export function Hud({ rank, applicants, xp, streak, right }: {
  rank?: number; applicants?: number; xp?: number; streak?: number; right?: ReactNode
}) {
  const [on, setOn] = useState(true)
  useEffect(() => { const id = window.setTimeout(() => setOn(soundOn()), 0); return () => window.clearTimeout(id) }, [])
  const toggle = () => { const next = !on; setOn(next); try { localStorage.setItem(SOUND_KEY, next ? 'on' : 'off') } catch { /* ignore */ } if (next) sfx.tap() }
  const chip = 'flex items-center gap-1.5 rounded-md border border-white/10 px-2.5 py-1.5 font-mono text-[12px] tabular-nums text-white'
  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0B0E14]/95 backdrop-blur-md print:hidden">
      <div className="mx-auto flex max-w-5xl items-center gap-2 px-3 py-2 sm:px-6">
        <Link href="/?stay=1" className="mr-auto flex shrink-0 items-center gap-2" aria-label="CentuMania home">
          <Image src="/centumania-logo.png" alt="" width={30} height={30} className="rounded-md" />
          <span className="hidden text-[15px] font-semibold tracking-tight text-white sm:inline">CentuMania</span>
        </Link>
        {rank !== undefined && (
          <span className="rounded-md border border-[#F59E0B]/50 px-2.5 py-1.5 font-mono text-[12.5px] font-semibold tabular-nums text-[#F59E0B]" title={applicants ? `Climb rank, of ${fmtN(applicants)}` : 'Climb rank'}>
            <span className="sr-only">Climb rank </span>#{fmtN(rank)}
          </span>
        )}
        {streak !== undefined && <span className={chip}><span className="text-slate-500">STREAK</span>{streak}<span className="sr-only"> days</span></span>}
        {xp !== undefined && <span className={`${chip} hidden min-[380px]:flex`}><span className="text-slate-500">PTS</span>{xp}</span>}
        {right}
        <button type="button" onClick={toggle} aria-pressed={on} aria-label={on ? 'Sound on. Turn sound off' : 'Sound off. Turn sound on'}
          className="flex h-9 w-9 items-center justify-center rounded-md border border-white/10 text-slate-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
          <svg aria-hidden viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9v6h4l5 4V5L8 9z" />{on ? <path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12" /> : <path d="M17 9l5 6M22 9l-5 6" />}</svg>
        </button>
      </div>
    </header>
  )
}

// ── Bottom sheet ────────────────────────────────────────────────────────────
export function Sheet({ open, onClose, title, children, tone = 'light' }: { open: boolean; onClose: () => void; title: string; children: ReactNode; tone?: 'light' | 'dark' }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    ref.current?.focus()
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/70" />
      <div ref={ref} tabIndex={-1}
        className={`d0-sheet relative max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl p-5 pb-8 shadow-2xl outline-none sm:rounded-lg sm:p-7 ${tone === 'dark' ? 'bg-[#131822] text-white ring-1 ring-white/10' : 'bg-[#FAFAF8] text-gray-900'}`}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <p className={`text-[12px] font-semibold uppercase tracking-[0.16em] ${tone === 'dark' ? 'text-[#F59E0B]' : 'text-amber-600'}`}>{title}</p>
          <button type="button" onClick={onClose} aria-label="Close"
            className={`-mr-1 -mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[18px] font-bold ${tone === 'dark' ? 'bg-white/10 text-white' : 'bg-gray-200/80 text-gray-700'}`}>✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

// ── A number that rolls from one value to another ───────────────────────────
export function CountUp({ from, to, ms = 1600, delay = 0, prefix = '' }: { from: number; to: number; ms?: number; delay?: number; prefix?: string }) {
  const [v, setV] = useState(from)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || from === to) { const id = window.setTimeout(() => setV(to), 0); return () => window.clearTimeout(id) }
    let raf = 0, t0 = 0
    const step = (t: number) => {
      if (!t0) t0 = t
      const p = Math.min(1, Math.max(0, (t - t0 - delay) / ms)), e = 1 - Math.pow(1 - p, 3)
      setV(Math.round(from + (to - from) * e))
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [from, to, ms, delay])
  return <span className="tabular-nums" aria-label={`${prefix}${fmtN(to)}`}><span aria-hidden>{prefix}{fmtN(v)}</span></span>
}
