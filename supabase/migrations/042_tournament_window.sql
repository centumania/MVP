-- 042_tournament_window.sql
-- The daily window: the hard habit the index pays most for (Paper I: the test
-- taken between 6 and 7 AM, India time). Additive: two nullable columns on the
-- course and one on the results. NULL window = the whole day counts.
ALTER TABLE public.tournament_courses
  ADD COLUMN IF NOT EXISTS window_start time,
  ADD COLUMN IF NOT EXISTS window_end   time;
ALTER TABLE public.tournament_results
  ADD COLUMN IF NOT EXISTS cleared_in_window boolean;
