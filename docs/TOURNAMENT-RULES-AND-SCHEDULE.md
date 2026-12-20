# CentuMania Tournament — two courses, two indexes, one refund rule

Drafted 18 Dec 2026. The owner approved the indexes and the 78 / 85 / 92 refund slabs the same day and set Paper II to 35 days; on 19 Dec the owner cut it to 34 days so it ends on 23 Jan. Built on the dev database only; nothing is live. Still open: the pool share and the closing time.
Day tables are not repeated here: the day-by-day topics are the owner's `MASTER-30D-PAPER1-40D-PAPER2-PLAN.md`, sections 3 and 4.

## 1. What changes

- The Day 0 demo is retired. The tournament starts at Day 1. The first 3 days are the trial: no payment is asked (owner, 19 Dec 2026; it was 5 days).
- **The trial is open all at once, not day by day (owner, 18 Dec 2026).** All segments of Days 1–3 are unlocked together. A student who joins on Day 3, the last trial day, still gets all three days open and can complete them side by side; a trial lesson counts as on time until the end of Day 4. The leaderboard tally starts the next day, after the trial ends. From Day 4 the normal one-day-at-a-time opening applies. **The 7 AM tests count from Day 2 for everyone (owner, 18 Dec 2026)**, trial days included: a student who joins late has missed those slots and cannot make them up. A Day-3 joiner misses one slot (22 Dec).
- Two separate courses, each its own tournament hall:

| | Paper I tournament | Paper II tournament |
|---|---|---|
| Length | 30 days, 30 rooms | 34 days, 34 rooms |
| Dates (owner, 19 Dec 2026) | 21 Dec 2026 – 19 Jan 2027 | 21 Dec 2026 – 23 Jan 2027, no paused day |
| What a room holds | Timed MCQ tests only (teaching happens in the classroom) | One whole masterclass per mission, never trimmed or split (owner, 19 Dec 2026), then at least 1 question per minute |
| Rule to clear a task | Submit the test inside its time limit, −0.25 per wrong answer | Watch 100% of the class, then score 100% on the questions |
| Mocks | Days 26, 28, 30 | Days 32, 33, 34 |
| Own score | Paper I Index | Paper II Index |

- **35 days, not 40 (owner, 18 Dec):** Modern history, Geography, Economics and World history each carry one more class on some days and lose a day; the two revision days become one. No block is dropped. The day list is `scripts/build-tournament-seed.mjs`.
- **34 days, ends 23 Jan (owner, 19 Dec 2026):** the owner assumes the Paper I exam is on 24 Jan, so Paper II now ends the day before. The revision day is folded into the Mock 1 day (Day 32: Mock 1, science revision, one-liner sweep); Mock 2 and Mock 3 are Days 33 and 34. No 7 AM test is set for 24 Jan. The exam dates are the owner's assumption, not an official notice.
- **Stale line in the master plan:** Day 36 of Paper II still says "skip shield". The owner removed that on 18 Dec.
- **Paper II order (owner, 18 Dec 2026):** the subjects whose videos are fully made come first and finish in the first 20 days. Science is not fully made, so it moves to the later days with everything else. No block is dropped.

| Days | Dates | What is taught |
|---|---|---|
| 1–7 | 21–27 Dec | Polity, POL-01 to POL-26 (4 a day), Polity block test on Day 7 |
| 8 | 28 Dec | Ancient history, 6 lessons |
| 9 | 29 Dec | Medieval history, 7 lessons |
| 10–13 | 30 Dec – 2 Jan | Modern history, V01 to V13 and M09, block test on Day 13 |
| 14–16 | 3–5 Jan | Economics, ECON-01 to ECON-12, block test on Day 16 |
| 17–20 | 6–9 Jan | Geography, GEO-01 to GEO-14, block test on Day 20 |
| 21–23 | 10–12 Jan | World history + Biology |
| 24–26 | 13–15 Jan | Current affairs, Puducherry + Biology, Chemistry |
| 27–28 | 16–17 Jan | Not-yet-made lessons of the first subjects (PI-01, PI-02, GEO-15, ENV-01, ENV-02, ECON-13) + Chemistry |
| 29–31 | 18–20 Jan | Physics, Statistics, Degree maths |
| 32–34 | 21–23 Jan | Mock 1 + revision, Mock 2, Mock 3 |

## 1a. Plans and prices (owner, 18 Dec 2026)

| Plan | Price | Opens | Extras |
|---|---|---|---|
| Paper I course | ₹1,999 | Paper I tournament (70 to 75 marks) | — |
| Paper II course | ₹2,999 | Paper II tournament (125 to 130 marks) | — |
| Both courses | ₹3,499 | Both tournaments | — |
| Arena | ₹3,999 | Both tournaments | AI assistance, leaderboard, refund scheme |

These are the maiden-batch prices (owner, 18 Dec 2026): the gap to Arena is kept at ₹500 so that the first batch chooses it.
Only the Arena plan is in the refund scheme, so the refund pool and the 100 / 50 / 25% refunds are counted on the ₹3,999 fee.
The list is `src/data/pricing.ts` (`UDC_PLANS`). It is not yet wired to the payment page.

## 2–3. Paper I Index and Paper II Index (owner's model, 18 Dec 2026)

Each paper has its own index, built the same way: half from the course, half from the daily test.

| Half | Part | Points | How it is earned |
|---|---|---|---|
| Course (50) | Completion | 20 | Share of the course's tasks cleared on their own day. Cleared on a later day counts half. |
| | First-attempt accuracy | 20 | Average first-attempt score on those tasks. Retries never raise it. |
| | Consistency | 10 | The longest unbroken streak of full days, as a share of the course's days. A full day is one where every task was cleared that day. |
| Daily test (50) | Attendance | 25 | Share of the daily tests sat in the cohort slot (7 AM, one sitting for everyone). A missed slot cannot be made up. |
| | Test accuracy | 25 | Average mark in the daily tests: +1 correct, −0.25 wrong, 0 blank (owner, 19 Dec 2026). A test whose mark falls below zero counts as zero; a missed test counts as zero. |

On a mock day the mock is that day's test. The split inside each half (20 / 20 / 10 and 25 / 25) is proposed; the 50 / 50 split is the owner's.

**Catching up (owner, 19 Dec 2026):** after the trial, a paid student can still open any earlier missed day as its own room and clear it. A late clear earns half its completion points, never repairs the streak, and that day's 7 AM test stays lost. The owner chose to keep half credit, not the stricter option of 25% within 2 days.
**The 7 AM test (owner, 18 Dec 2026):** the only test common to both papers. One test, one sitting for the whole cohort, questions on the previous day's topics of both papers, one mark. The same attendance and the same mark feed both paper indexes. The first test is on Day 2 (it asks about Day 1).
**Start dates (owner, 19 Dec 2026; Paper II was 19 Dec):** both papers start on Monday 21 Dec 2026. Paper II runs 34 days to 23 Jan 2027 (cut from 35 on 19 Dec). Paper I runs 30 days from Monday 21 Dec 2026 to 19 Jan 2027. The complete syllabus of each paper is fitted inside those days.
**Make-up of the 7 AM test (owner, 18 Dec 2026):** 25 questions on the previous day's topics: 15 from Paper II, all statement or assertion-reason type, and 10 from Paper I. Written to the pattern of the audited Puducherry papers. The first test is on 22 Dec 2026. Question files are drafted by the `test-setter` agent and checked by `scripts/check-question-sets.mjs`; the owner reviews every question before use.
The slot is 7:00 to 7:30 AM (owner, 18 Dec 2026): a test submitted after 7:30 does not count as attended.
Open: how many questions each section has.

## 4. Centum Index

Centum Index = (Paper I Index + Paper II Index) ÷ 2. The two papers carry 100 marks each in the exam, so they weigh the same here.
A student who bought one course sees only that paper's index. Only students in both courses have a Centum Index.
This replaces the present formula (60% attendance + 40% lesson nodes) for these two courses.

## 5. Refund rule — hybrid (proposed)

**Who can qualify:** students on the plan that includes the refund, in both courses.

**Step 1 — the fixed slab.** The Centum Index on the last day decides the slab:

| Centum Index | Refund of the fee |
|---|---|
| 92 or more | 100% |
| 85 to 91.9 | 50% |
| 78 to 84.9 | 25% |
| Below 78 | None |

**Step 2 — the floor everyone must meet,** whatever the index:
- No more than 2 missed days in each course.
- All six mocks taken, once each.

**Step 3 — if the pool runs out.** The refund pool is a fixed share of the fees collected for that plan in the cohort (owner's earlier example: 20%). If the slab refunds add up to more than the pool, the slabs are set aside and the leaderboard decides among those who qualified: rank 1 gets 100%, ranks 2–3 get 50%, ranks 4–7 get 25%. That costs exactly 3 fees. If the pool is smaller than 3 fees, it is paid in rank order until it is empty.

### What each slab takes

Perfect discipline (every task on its day, an unbroken streak, every 7 AM test attended) is worth 55 points before any marks.

| Student | Index |
|---|---|
| Perfect discipline, 70% marks | 86.5 |
| Perfect discipline, 50% marks | 77.5 |
| Misses 3 of 30 daily tests, otherwise perfect with 80% marks | 86.5 |
| Breaks the streak once in the middle, otherwise perfect with 80% marks | 86.0 |
| Never attends the 7 AM test, everything else perfect | 50.0 |

The 7 AM test is the key: no one who skips it can reach any slab, and each missed slot costs about 1.7 points that cannot be won back.
The screen shows the index now, the highest index still reachable, and the current streak.

### To check before this is published
- The refund is a promise of money. The exact terms (which plan, pool share, payment date, tie-break, what counts as cheating) should be written out and shown before payment.
- Tie-break proposed: higher mock average, then earlier average submission time.
- "Last day" proposed: the index freezes at the end of Paper II Day 34 (23 Jan).

## 6. What Day 1 needs that does not exist yet

- **Paper II Day 1** is POL-01, POL-02 and POL-03. Only POL-05 has cut points and approved questions today (45 questions). At 1 question per minute, each 30-minute class needs about 30 approved questions and its cut points.
- **Paper I Day 1** is R01 + R02 and EN01. Each needs its timed test loaded as questions the site can mark.
- Questions must come from the registered sources. Original practice questions are allowed and are labelled practice, not PYQ. All of them need the owner's review before students see them.
- The site today has the Day 0 engine only. The course engine (days, rooms, both indexes, trial, entry closing, refund ledger) is to be built on the dev database first.
