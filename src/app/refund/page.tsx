import { PublicPage } from '@/src/components/layout/PublicPage'
import { MAX_MISSED_DAYS, RANK_PAYOUT, SLABS } from '@/src/lib/tournament/scoring'
import { UDC_PLANS } from '@/src/data/pricing'

// Every number on this page is read from the same rules the site uses to settle a
// batch (src/lib/tournament/scoring.ts) and from the plan list, so the page cannot
// drift from what is actually paid.
export default function RefundPage() {
  const slabs = [...SLABS].sort((a, b) => a.min - b.min)
  const plans = UDC_PLANS.filter((p) => p.refundScheme).map((p) => p.name)
  const ranks: string[] = []
  RANK_PAYOUT.forEach((pct, i) => { ranks.push(`Rank ${i + 1}: ${pct}%`) })

  return (
    <PublicPage
      eyebrow="Legal"
      title="Refund Policy"
      lead="In the Puducherry UDC tournament, a refund is earned by the work you do. It is decided by your Centum Index at the end of the batch, not by your exam result."
    >
      <h2>Which plan has the refund</h2>
      <p>
        The refund scheme is part of the <strong>{plans.join(', ')}</strong> plan only. The other plans do not carry a refund.
      </p>

      <h2>How much is returned</h2>
      <p>Your final Centum Index decides the share of your fee that is returned:</p>
      <ul>
        {slabs.map((s) => (
          <li key={s.min}>Centum Index <strong>{s.min} or above</strong>: <strong>{s.pct}%</strong> of the fee</li>
        ))}
        <li>Below {slabs[0].min}: no refund</li>
      </ul>

      <h2>What the Centum Index is</h2>
      <p>
        Each paper has its own index out of 100. Half of it comes from the course (tasks finished, first-attempt accuracy and
        your streak) and half from the 7 AM daily test (showing up and scoring). The Centum Index is the average of your
        Paper I index and your Paper II index, so you need to be entered in both papers to have one.
      </p>

      <h2>Conditions you must also meet</h2>
      <ul>
        <li>No more than <strong>{MAX_MISSED_DAYS} missed days</strong> in each paper. A missed day is a day on which you did nothing in that paper.</li>
        <li><strong>Every scheduled mock test</strong> taken.</li>
      </ul>

      <h2>If the refund pool runs short</h2>
      <p>
        Refunds are paid from the refund pool of the batch. If the refunds earned by all students come to more than the pool,
        the index levels above are set aside and the pool is paid in order of final rank instead:
      </p>
      <ul>
        {ranks.map((r) => <li key={r}>{r} of the fee</li>)}
      </ul>
      <p>Ties are broken by mock-test average, then by who submitted earlier on average.</p>

      <h2>How it is verified</h2>
      <p>
        Everything is calculated from your records on the platform: the classes you completed, your first attempts, your
        7 AM tests and your mocks. Scores are marked on our servers, not on your phone. There is no manual review or
        negotiation.
      </p>

      <h2>Processing</h2>
      <p>
        Refunds are settled after the batch ends and are paid to the original payment method. We confirm on WhatsApp.
      </p>

      <h2>What is not covered</h2>
      <ul>
        <li>Refunds on plans that do not include the refund scheme</li>
        <li>Refunds for dissatisfaction without meeting the conditions above</li>
        <li>Accounts closed for breaking the Terms of Service, including sharing or recording class videos</li>
      </ul>

      <h2>Contact</h2>
      <p>
        Questions about the refund scheme: message us on WhatsApp at{' '}
        <a href="https://wa.me/917200132957" target="_blank" rel="noopener noreferrer">+91 72001 32957</a>.
      </p>
    </PublicPage>
  )
}
