import type { Metadata } from 'next'
import Lesson from '@/src/components/tournament/Lesson'

export const metadata: Metadata = { title: 'Lesson · The Tournament · CentuMania' }

// /tournament/lesson/POL-01 — one lesson of the day. All data comes from /api/tournament/lesson.
export default async function LessonPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  return <Lesson code={code} />
}
