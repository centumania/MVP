import type { Metadata } from 'next'
import Tournament from '@/src/components/tournament/Tournament'

export const metadata: Metadata = {
  title: 'The Tournament · CentuMania',
  description: 'Two tournaments for the Puducherry UDC exam: Paper I in 30 days of timed tests, Paper II in 35 days of classes and questions.',
}

// /tournament — both courses on one route; all data comes from /api/tournament/*.
export default function TournamentPage() {
  return <Tournament />
}
