import type { Metadata } from 'next'
import DailyTest from '@/src/components/tournament/DailyTest'

export const metadata: Metadata = { title: 'The 7 AM test · The Tournament · CentuMania' }

// /tournament/daily — today's 7 AM test. All data comes from /api/tournament/daily.
export default function DailyTestPage() {
  return <DailyTest />
}
