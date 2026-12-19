-- 045_tournament_daily_one_mark.sql
-- The 7 AM test is the only test common to both papers: one mark, not one per paper (owner, 18 Dec 2026).
ALTER TABLE public.tournament_daily_results
  ADD COLUMN IF NOT EXISTS score numeric(6,2),
  ADD COLUMN IF NOT EXISTS total smallint;
ALTER TABLE public.tournament_daily_results
  DROP COLUMN IF EXISTS p1_score, DROP COLUMN IF EXISTS p1_total, DROP COLUMN IF EXISTS p2_score, DROP COLUMN IF EXISTS p2_total;
