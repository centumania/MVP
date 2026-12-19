-- 044_tournament_daily_results.sql
-- The 7 AM cohort test (owner, 18 Dec 2026): the one test common to both
-- papers. One sitting a day, 7:00–7:30 AM, questions on the previous day's
-- topics of both papers, one mark. The same mark feeds both paper indexes.
-- Additive: one new server-only table.
CREATE TABLE IF NOT EXISTS public.tournament_daily_results (
  user_id      uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  test_date    date        NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  score        numeric(6,2),
  total        smallint,
  PRIMARY KEY (user_id, test_date)
);
COMMENT ON TABLE public.tournament_daily_results IS
  'The 7 AM cohort test: the one test common to both papers, one sitting a day, questions on the previous day''s topics of both papers. One row per student per day with one mark, written once by the server; the same mark feeds both paper indexes.';
ALTER TABLE public.tournament_daily_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tournament_daily_results FROM anon, authenticated;
