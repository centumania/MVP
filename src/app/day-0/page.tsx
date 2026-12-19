import type { Metadata } from 'next'
import Day0Experience from '@/src/components/day0/Day0Experience'

export const metadata: Metadata = {
  title: 'Day 0 — a free study day · CentuMania',
  description:
    'Experience one real CentuMania study day free: a class, the notes, daily missions, Assertion–Reason and Statement MCQs, a timed test and your performance report.',
}

// /day-0 — the free demo day. One guided journey on a single route; all data
// and every completion check live behind /api/day0/* (see src/lib/day0).
export default function Day0Page() {
  return <Day0Experience />
}
