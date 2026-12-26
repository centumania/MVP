import type { Metadata } from 'next'
import { JetBrains_Mono, Noto_Sans_Tamil } from 'next/font/google'
import Tournament from '@/src/components/tournament/Tournament'

export const metadata: Metadata = {
  title: 'The Tournament · CentuMania',
  description: 'Two tournaments for the Puducherry UDC exam: Paper I in 30 days of timed tests, Paper II in 26 days of classes and questions.',
}

// The hub's telemetry face and the Tamil face for bilingual labels.
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jb', display: 'swap' })
const tamil = Noto_Sans_Tamil({ subsets: ['tamil'], variable: '--font-ta', display: 'swap', weight: ['400', '600'] })

// /tournament — both courses on one route; all data comes from /api/tournament/*.
export default function TournamentPage() {
  return (
    <div className={`${mono.variable} ${tamil.variable}`} style={{ ['--font-mono' as string]: 'var(--font-jb), ui-monospace, monospace' }}>
      <Tournament />
    </div>
  )
}
