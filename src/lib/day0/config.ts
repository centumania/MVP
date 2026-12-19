/**
 * Day 0 free-demo — shared types and defaults (safe to import on the client).
 *
 * Every value here is a DEFAULT that the admin can override from /admin/day0;
 * overrides live in day0_config.data and are merged over these by mergeConfig().
 *
 * Commercial facts (start date, price, programme length, classroom sessions)
 * default to null on purpose: the cohort invitation shows "to be announced"
 * until an admin enters the confirmed figure. Nothing is invented here.
 */
import { WHATSAPP_NUMBER_E164 } from '@/src/data/contact'

export type MissionKey = 'class' | 'reading' | 'revision' | 'practice' | 'challenge'
export type MissionStatus = 'locked' | 'available' | 'in_progress' | 'completed'
export type AttemptKind = 'practice' | 'challenge'
export type QuestionType = 'standard' | 'statement' | 'assertion_reason' | 'conceptual' | 'application' | 'tricky'

export const QUESTION_TYPES: { value: QuestionType; label: string }[] = [
  { value: 'standard',         label: 'Standard MCQ' },
  { value: 'statement',        label: 'Statement A / B' },
  { value: 'assertion_reason', label: 'Assertion & Reason' },
  { value: 'conceptual',       label: 'Conceptual' },
  { value: 'application',      label: 'Application' },
  { value: 'tricky',           label: 'Exam trap' },
]
export const qtypeLabel = (t: string) => QUESTION_TYPES.find((q) => q.value === t)?.label ?? t

export const TARGET_EXAMS = ['Puducherry UDC', 'Puducherry LDC', 'TNPSC', 'SSC', 'RRB', 'Other'] as const
export const LANGUAGES = ['English', 'Tamil'] as const

export interface Day0Mission {
  key: MissionKey
  title: string
  description: string
  condition: string   // shown to the student: what the server checks
  minutes: number
  xp: number
}

export interface Day0Notes {
  sections:  { name: string; html: string }[]   // trusted in-repo lesson HTML (seeded by migration 037)
  timeline:  { group: string; year: string; label: string; chips: string[]; exam: string }[]
  oneLiners: { group: string; q: string; a: string }[]
  traps:     { group: string; stmt: string; error: string; correct: string; tip: string }[]
}

export interface Day0Cohort {
  startDate: string | null          // ISO date, confirmed by admin
  priceINR: number | null
  originalINR: number | null
  days: number | null
  classroomSessions: boolean | null // null = not stated on the page
  schedule: string                  // free text, e.g. "Mon–Sat, 6–8 AM"
  includes: string[]
  enrollUrl: string
  whatsapp: string                  // E.164 without '+'
}

export interface Day0Config {
  title: string
  description: string
  subject: string
  chapter: string
  topic: string
  instructor: string        // blank = not shown
  videoUrl: string          // blank = "class video not available yet"
  lessonPath: string        // interactive lesson embedded in the class step
  objectives: string[]
  keyConcepts: string[]
  notes: Day0Notes
  pdfUrl: string
  classMinSeconds: number
  readingMinSeconds: number
  revisionMinSeconds: number
  practiceCount: number
  challengeCount: number
  challengeMinutes: number
  negativeMark: number
  leaderboardVisible: boolean
  leaderboardMinParticipants: number
  /** Nila: verified share of a segment's video needed before its assessment opens. */
  segmentMinWatchPct: number
  /** Nila: questions drawn per concept for each segment paper. */
  segmentQuestionsPerConcept: number
  /** The Climb: the game's start-line size and how many study days the full journey has. */
  climbApplicants: number
  climbDays: number
  /** The Tournament: how many opening days are the free trial (no payment asked). */
  trialDays: number
  /** The Tournament: when entry to this cohort closes (ISO date-time). null = not announced. */
  cohortClosesAt: string | null
  missions: Day0Mission[]
  cohort: Day0Cohort
}

export const EMPTY_NOTES: Day0Notes = { sections: [], timeline: [], oneLiners: [], traps: [] }

/**
 * Lessons the Day 0 class may embed. A /study lesson is only reachable by a
 * free account when it is on the free allowlist in src/lib/access/free-content.ts,
 * so this list and that one must stay in sync.
 */
export const DAY0_LESSON_PATHS = ['/study/polity-constitution-rights.html', '/demo/buddhism-jainism.html'] as const

export const DEFAULT_CONFIG: Day0Config = {
  title: 'CentuMania Day 0',
  description: 'One real study day from the CentuMania cohort — the day’s class split into short segments, each with notes, an assessment and a reward when you master it, feedback from Nila on what to revise, and your performance report. Free.',
  subject: 'Polity',
  chapter: 'Constitution & Fundamental Rights',
  topic: 'Fundamental Rights (Articles 12–35)',
  instructor: '',
  videoUrl: '',
  lessonPath: '/study/polity-constitution-rights.html',
  objectives: [
    'Explain what Part III of the Constitution guarantees and against whom.',
    'Match each Fundamental Right to its Articles (14–32).',
    'Tell the five writs apart and say when each one is issued.',
    'Answer Assertion–Reason and Statement I/II questions on Fundamental Rights.',
  ],
  keyConcepts: [
    'Fundamental Rights: overview', 'Equality and Freedom (Art 14–22)',
    'Exploitation, Religion and Art 32', 'The five writs',
  ],
  notes: EMPTY_NOTES,
  pdfUrl: '',
  classMinSeconds: 600,
  readingMinSeconds: 120,
  revisionMinSeconds: 60,
  practiceCount: 10,
  challengeCount: 15,
  challengeMinutes: 10,
  negativeMark: 0.25,
  leaderboardVisible: true,
  leaderboardMinParticipants: 10,
  segmentMinWatchPct: 100,
  segmentQuestionsPerConcept: 2,
  climbApplicants: 40000,
  climbDays: 40,
  trialDays: 5,
  cohortClosesAt: null,
  missions: [
    { key: 'class',     title: "Attend today's class",        description: 'In the lesson, open Centum Path → Rights and study the four Fundamental Rights nodes.', condition: 'Recorded study time in the class reaches the minimum.', minutes: 30, xp: 30 },
    { key: 'reading',   title: 'Complete the assigned reading', description: 'Read the topic notes: the four note sheets, the timeline and the one-liners.',                     condition: 'Notes opened and read for the minimum time.',             minutes: 10, xp: 15 },
    { key: 'revision',  title: 'Revise the important facts',    description: 'Go through the exam traps and frequently confused facts.',                    condition: 'Revision section opened and studied for the minimum time.', minutes: 5,  xp: 15 },
    { key: 'practice',  title: 'Complete the topic-wise MCQs',  description: 'Untimed practice set on today’s topic, with explanations after you submit.',  condition: 'Practice set submitted and graded by the server.',        minutes: 15, xp: 20 },
    { key: 'challenge', title: 'Attempt the final timed challenge', description: 'Timed test with negative marking. Your score goes on the Day 0 leaderboard.', condition: 'Timed challenge submitted before the timer ends.',        minutes: 10, xp: 40 },
  ],
  cohort: {
    startDate: null,
    priceINR: null,
    originalINR: null,
    days: null,
    classroomSessions: null,
    schedule: '',
    includes: [
      'Full class schedule',
      'Guided learning, day by day',
      'Daily missions',
      'Complete subject coverage',
      'Topic-wise notes',
      'Question banks',
      'Mock examinations',
      'Competitive activities and leaderboard',
      'Progress monitoring with the Centum Index',
    ],
    enrollUrl: '/payment',
    whatsapp: WHATSAPP_NUMBER_E164,
  },
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Merge stored overrides over the defaults (one level deep for `cohort` and `notes`). */
export function mergeConfig(data: unknown): Day0Config {
  const d = isObj(data) ? data : {}
  return {
    ...DEFAULT_CONFIG,
    ...d,
    notes:  { ...EMPTY_NOTES, ...(isObj(d.notes) ? d.notes : {}) },
    cohort: { ...DEFAULT_CONFIG.cohort, ...(isObj(d.cohort) ? d.cohort : {}) },
    missions: Array.isArray(d.missions) && d.missions.length === DEFAULT_CONFIG.missions.length
      ? (d.missions as Day0Mission[])
      : DEFAULT_CONFIG.missions,
  } as Day0Config
}

// ── Admin input sanitising ──────────────────────────────────────────────────
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined)
const int = (v: unknown, min: number, max: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : undefined
}
const strList = (v: unknown, maxItems: number, maxLen: number) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems) : undefined

/** Only http(s) links or same-site paths — never javascript: or data: URLs. */
export function safeUrl(v: unknown): string | undefined {
  const s = str(v, 500)
  if (s === undefined) return undefined
  if (s === '') return ''
  if (/^https:\/\//i.test(s) || /^\/[^/\\]/.test(s) || s === '/') return s
  return undefined
}

/**
 * Whitelist an admin-submitted patch. Unknown keys are dropped; every value is
 * type-checked and bounded. `notes` is not editable through this path (it is
 * seeded from the lesson by migration 037).
 */
export function sanitizeConfigPatch(input: unknown): Partial<Day0Config> {
  if (!isObj(input)) return {}
  const out: Record<string, unknown> = {}
  const put = (k: string, v: unknown) => { if (v !== undefined) out[k] = v }

  put('title', str(input.title, 120)); put('description', str(input.description, 600))
  put('subject', str(input.subject, 80)); put('chapter', str(input.chapter, 120)); put('topic', str(input.topic, 120))
  put('instructor', str(input.instructor, 120))
  put('videoUrl', safeUrl(input.videoUrl)); put('pdfUrl', safeUrl(input.pdfUrl))
  const lesson = str(input.lessonPath, 200)
  if (lesson !== undefined && (DAY0_LESSON_PATHS as readonly string[]).includes(lesson)) out.lessonPath = lesson
  put('objectives', strList(input.objectives, 10, 240)); put('keyConcepts', strList(input.keyConcepts, 20, 80))
  put('classMinSeconds', int(input.classMinSeconds, 60, 7200))
  put('readingMinSeconds', int(input.readingMinSeconds, 30, 3600))
  put('revisionMinSeconds', int(input.revisionMinSeconds, 30, 3600))
  put('practiceCount', int(input.practiceCount, 3, 50)); put('challengeCount', int(input.challengeCount, 5, 100))
  put('challengeMinutes', int(input.challengeMinutes, 2, 180))
  if (typeof input.negativeMark === 'number' && input.negativeMark >= 0 && input.negativeMark <= 1) out.negativeMark = input.negativeMark
  if (typeof input.leaderboardVisible === 'boolean') out.leaderboardVisible = input.leaderboardVisible
  put('leaderboardMinParticipants', int(input.leaderboardMinParticipants, 1, 1000))
  put('segmentMinWatchPct', int(input.segmentMinWatchPct, 100, 100)) // fixed: the whole class
  put('segmentQuestionsPerConcept', int(input.segmentQuestionsPerConcept, 1, 5))
  put('climbApplicants', int(input.climbApplicants, 100, 5000000))
  put('climbDays', int(input.climbDays, 2, 365))
  put('trialDays', int(input.trialDays, 0, 365))
  if (input.cohortClosesAt === null || input.cohortClosesAt === '') out.cohortClosesAt = null
  else { const at = str(input.cohortClosesAt, 40); if (at && !isNaN(Date.parse(at))) out.cohortClosesAt = new Date(at).toISOString() }

  if (Array.isArray(input.missions) && input.missions.length === DEFAULT_CONFIG.missions.length) {
    out.missions = DEFAULT_CONFIG.missions.map((def, i) => {
      const m = isObj((input.missions as unknown[])[i]) ? ((input.missions as unknown[])[i] as Record<string, unknown>) : {}
      return {
        key: def.key, // order and keys are fixed: completion rules are tied to them
        title: str(m.title, 120) || def.title,
        description: str(m.description, 300) ?? def.description,
        condition: def.condition,
        minutes: int(m.minutes, 1, 240) ?? def.minutes,
        xp: int(m.xp, 0, 1000) ?? def.xp,
      }
    })
  }

  if (isObj(input.cohort)) {
    const c = input.cohort, co: Record<string, unknown> = {}
    const date = str(c.startDate, 10)
    if (c.startDate === null || date === '') co.startDate = null
    else if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && !isNaN(Date.parse(date))) co.startDate = date
    for (const k of ['priceINR', 'originalINR', 'days'] as const) {
      if (c[k] === null || c[k] === '') co[k] = null
      else {
        // Commercial facts are never adjusted: an out-of-range value is ignored, not clamped.
        const n = typeof c[k] === 'number' ? c[k] : typeof c[k] === 'string' ? Number(c[k]) : NaN
        if (Number.isInteger(n) && n >= 1 && n <= 1_000_000) co[k] = n
      }
    }
    if (c.classroomSessions === null || typeof c.classroomSessions === 'boolean') co.classroomSessions = c.classroomSessions
    const sched = str(c.schedule, 300); if (sched !== undefined) co.schedule = sched
    const inc = strList(c.includes, 20, 160); if (inc !== undefined) co.includes = inc
    const url = safeUrl(c.enrollUrl); if (url !== undefined) co.enrollUrl = url || '/payment'
    const wa = str(c.whatsapp, 15); if (wa !== undefined && /^\d{10,15}$/.test(wa)) co.whatsapp = wa
    out.cohort = co
  }
  return out as Partial<Day0Config>
}
