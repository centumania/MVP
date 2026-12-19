'use client'

/**
 * Day 0 — client-side shared pieces: the authenticated fetch helper, response
 * types, and the small presentational primitives every step reuses.
 */
import type { ReactNode } from 'react'
import { getSupabaseBrowserClient } from '@/src/lib/supabase/client'
import type { Day0Config, MissionKey } from '@/src/lib/day0/config'
import type { MissionState, PaperQuestion, Breakdown, BoardEntry } from '@/src/lib/day0/logic'

// ── API ─────────────────────────────────────────────────────────────────────
export async function getToken(): Promise<string | null> {
  const { data } = await getSupabaseBrowserClient().auth.getSession()
  return data.session?.access_token ?? null
}

export interface ApiResult<T> { ok: boolean; status: number; data: T }

/** fetch() with the Supabase bearer token. Never throws; a network failure is { ok:false, status:0 }. */
export async function api<T = Record<string, unknown>>(path: string, body?: unknown, method?: string): Promise<ApiResult<T>> {
  try {
    const token = await getToken()
    const res = await fetch(path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    })
    const data = (await res.json().catch(() => ({}))) as T
    return { ok: res.ok, status: res.status, data }
  } catch {
    return { ok: false, status: 0, data: { error: 'You appear to be offline. Check your connection and try again.' } as T }
  }
}

// ── Types mirrored from the API responses ───────────────────────────────────
export type AttemptSummary =
  | { status: 'none' }
  | { status: 'in_progress'; startedAt: string; deadlineAt: string | null; questions: number }
  | { status: 'submitted'; questions: number; correct: number; wrong: number; skipped: number; score: number; accuracyPct: number; timeTakenS: number }

export interface Day0State {
  available: boolean
  preview?: boolean
  signedIn: boolean
  isAdmin?: boolean
  now?: string
  config?: Day0Config
  pools?: { practice: number; challenge: number }
  account?: { name: string; email: string } | null
  participant?: {
    name: string; targetExam: string | null; language: string | null; registeredAt: string
    classSeconds: number; readingStartedAt: string | null; revisionStartedAt: string | null
    cohortInterestAt: string | null; enrolledAt: string | null
  } | null
  outline?: { position: number; title: string; summary: string; seconds: number; questions?: number; xp?: number }[]
  missions?: MissionState[]
  xp?: number
  maxXp?: number
  attempts?: { practice: AttemptSummary; challenge: AttemptSummary }
}

export interface ReviewItem {
  id: string; qtype: string; subtopic: string; q: string; options: string[]
  chosen: number | null; correct: number; explanation: string; outcome: 'correct' | 'wrong' | 'skipped'
}

export interface PaperResponse {
  submitted: false; kind: 'practice' | 'challenge'; attemptId: string; startedAt: string
  deadlineAt: string | null; now: string; graceSeconds: number; negativeMark: number; questions: PaperQuestion[]
}
export interface ResultResponse {
  submitted: true; late: boolean; kind: 'practice' | 'challenge'
  result: Extract<AttemptSummary, { status: 'submitted' }>
  negativeMark: number; review: ReviewItem[]; missions: MissionState[]; xp: number
}

export interface ReportResponse {
  ready: boolean; complete: boolean; student: string
  topic: { subject: string; chapter: string; topic: string }
  totals: { questions: number; attempted: number; correct: number; wrong: number; skipped: number; accuracyPct: number }
  practice: AttemptSummary; challenge: AttemptSummary; challengeMinutes: number; negativeMark: number
  topicRows: Breakdown[]; typeRows: Breakdown[]; strengths: string[]; gaps: string[]; actions: string[]
  review: { practice: ReviewItem[]; challenge: ReviewItem[] }
  board: { visible: boolean; participants?: number; early?: boolean; minParticipants?: number; top?: BoardEntry[]; me?: BoardEntry | null }
  missions: MissionState[]; xp: number; maxXp: number
}

export type View = 'home' | MissionKey | 'report' | 'invite' | 'segment'

// ── Formatting ──────────────────────────────────────────────────────────────
export function fmtClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
export function fmtDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds))
  const m = Math.floor(s / 60)
  return m === 0 ? `${s} sec` : `${m} min ${s % 60} sec`
}
export const fmtDate = (iso: string) =>
  new Date(iso + (iso.length === 10 ? 'T00:00:00' : '')).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })

// ── Primitives ──────────────────────────────────────────────────────────────
export const BG = '#FAFAF8'
export const IVORY = '#FFFDF6'

export function Card({ children, className = '', ivory = false }: { children: ReactNode; className?: string; ivory?: boolean }) {
  return (
    <div
      className={`d0-card rounded-xl border border-gray-200/80 p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)] sm:p-6 ${className}`}
      style={{ background: ivory ? IVORY : '#FFFFFF' }}
    >
      {children}
    </div>
  )
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-gray-900">{children}</p>
}

export function H2({ children }: { children: ReactNode }) {
  return <h2 className="mt-1 text-[20px] font-semibold leading-tight tracking-tight text-gray-900 sm:text-[22px]">{children}</h2>
}

type BtnProps = {
  children: ReactNode; onClick?: () => void; disabled?: boolean; loading?: boolean
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; type?: 'button' | 'submit'; full?: boolean; className?: string
}
export function Btn({ children, onClick, disabled, loading, variant = 'primary', type = 'button', full, className = '' }: BtnProps) {
  const styles = {
    primary:   'd0-cta bg-gray-900 text-white hover:bg-black',
    secondary: 'bg-white text-gray-800 ring-1 ring-inset ring-gray-300 hover:bg-gray-50',
    ghost:     'text-gray-900 hover:bg-gray-50',
    danger:    'bg-red-600 text-white hover:bg-red-700',
  }[variant]
  return (
    <button
      type={type} onClick={onClick} disabled={disabled || loading}
      className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-5 text-[14px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B] disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${full ? 'w-full' : ''} ${className}`}
    >
      {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {children}
    </button>
  )
}

export function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
      className="h-2 w-full overflow-hidden rounded-full bg-gray-200/80">
      <div className="h-full rounded-full bg-gray-900 transition-[width] duration-500" style={{ width: `${pct}%` }} />
    </div>
  )
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'error' | 'ok' }) {
  const styles = {
    info:  'border-gray-300 bg-gray-50 text-gray-900',
    warn:  'border-[#B45309]/40 bg-white text-amber-900',
    error: 'border-red-200 bg-red-50 text-red-800',
    ok:    'border-emerald-200 bg-emerald-50 text-emerald-900',
  }[tone]
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-[13.5px] leading-relaxed ${styles}`}>{children}</div>
}

export function BackLink({ onClick, label = 'Back to today’s plan' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick}
      className="mb-4 inline-flex min-h-[44px] items-center gap-1.5 text-[13px] font-semibold text-gray-600 hover:text-gray-900">
      <span aria-hidden>←</span> {label}
    </button>
  )
}
