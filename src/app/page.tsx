import type { Metadata } from 'next'
import { JetBrains_Mono, Noto_Sans_Tamil } from 'next/font/google'
import TournamentLanding from '@/src/components/tournament/TournamentLanding'

export const metadata: Metadata = {
  title: 'Puducherry UDC · The Tournament',
  description:
    'CentuMania’s tournament for the Puducherry UDC exam. One room a day: watch each class in full, answer its questions, sit the 7 AM test, and climb the rank for the work you actually did.',
}

const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jb', display: 'swap' })
const tamil = Noto_Sans_Tamil({ subsets: ['tamil'], variable: '--font-ta', display: 'swap', weight: ['400', '600'] })

// The front page is the tournament's own landing (owner, 20 Dec 2026). The earlier
// multi-exam landing (src/components/landing-v2) is no longer routed.
export default function RootPage() {
  return (
    <div className={`${mono.variable} ${tamil.variable}`} style={{ ['--font-mono' as string]: 'var(--font-jb), ui-monospace, monospace' }}>
      <TournamentLanding />
    </div>
  )
}
