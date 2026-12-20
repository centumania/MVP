import { PublicPage } from '@/src/components/layout/PublicPage'

export default function AboutPage() {
  return (
    <PublicPage
      eyebrow="Who we are"
      title="About CentuMania"
      lead="CentuMania runs a daily tournament for the Puducherry UDC exam. We believe discipline, not talent, decides who finishes the syllabus."
    >
      <h2>Take accountability</h2>
      <p>
        Most aspirants do not fall short for lack of effort. They fall short because nothing holds them to a daily plan and
        nothing tells them honestly where they stand. CentuMania is built to fix that: a fixed task list for every day, and
        a rank that moves only for work you actually did.
      </p>

      <h2>How it works</h2>
      <ul>
        <li><strong>One room a day.</strong> Each day of the tournament is a room. Its classes are the doors inside it.</li>
        <li><strong>Watch the whole class.</strong> The questions for a class open only after you have watched all of it.</li>
        <li><strong>Answer the questions.</strong> At least one question for every minute of class, in English and Tamil. Your first attempt is the one that counts.</li>
        <li><strong>Sit the 7 AM test.</strong> One test each morning on the previous day’s topics, common to both papers.</li>
      </ul>

      <h2>Your rank and the Centum Index</h2>
      <p>
        Everyone starts at the back of the field and climbs as they finish tasks and tests. Each paper has its own index:
        half from the course, half from the 7 AM test. The Centum Index is the average of the two.
      </p>
      <p>
        The rank is our accountability score for your work. It is not a prediction of your exam result, and the places on
        the field are not real candidates.
      </p>

      <h2>Refund scheme</h2>
      <p>
        One plan carries a refund that is earned by your Centum Index. The full rules are on the{' '}
        <a href="/refund">Refund Policy</a> page.
      </p>

      <h2>Credits</h2>
      <p>The two player figures in the arena were made with Meshy (meshy.ai) and are used under the CC BY 4.0 licence.</p>

      <h2>Contact us</h2>
      <p>
        For any question, reach us on WhatsApp:{' '}
        <a href="https://wa.me/917200132957" target="_blank" rel="noopener noreferrer">+91 72001 32957</a>.
      </p>
    </PublicPage>
  )
}
