-- 043_tournament_daily_test.sql
-- The daily test is half of each paper's index (owner, 18 Dec 2026). A task row
-- marked 'daily' is that day's cohort test; a 'mock' row is the test of a mock day.
ALTER TABLE public.tournament_tasks DROP CONSTRAINT IF EXISTS tournament_tasks_counts_as_check;
ALTER TABLE public.tournament_tasks ADD CONSTRAINT tournament_tasks_counts_as_check CHECK (counts_as IN ('task','mock','daily'));
