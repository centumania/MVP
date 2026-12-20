import { redirect } from 'next/navigation'

// The dashboard is now the tournament hub (owner, 20 Dec 2026). The earlier
// dashboard is kept, unlinked, at /dashboard/classic.
export default function DashboardPage() {
  redirect('/tournament')
}
