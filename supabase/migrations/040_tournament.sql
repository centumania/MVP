-- 040_tournament.sql
-- The Tournament: two courses (Paper I, 30 days of timed tests; Paper II, 40 days
-- of class segments), their day-by-day schedule, who entered, and what each
-- student did. Additive only: five new tables, nothing existing is changed.
-- All tables are server-only: RLS on, no policies, no client grants.

CREATE TABLE IF NOT EXISTS public.tournament_courses (
  key              text        PRIMARY KEY CHECK (key IN ('p1','p2')),
  title            text        NOT NULL,
  kind             text        NOT NULL CHECK (kind IN ('tests','segments')),
  days             smallint    NOT NULL CHECK (days BETWEEN 1 AND 365),
  starts_on        date,                                   -- Day 1; NULL = not announced
  pause_dates      date[]      NOT NULL DEFAULT '{}',      -- calendar days with no study day (e.g. an exam day)
  trial_days       smallint    NOT NULL DEFAULT 0,         -- opening days that need no payment
  entry_closes_at  timestamptz,                            -- the cohort closes to new entrants; NULL = not announced
  field_size       integer     NOT NULL DEFAULT 40000,     -- the start line of the game rank
  is_published     boolean     NOT NULL DEFAULT false,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tournament_days (
  course_key  text     NOT NULL REFERENCES public.tournament_courses(key) ON DELETE CASCADE,
  day_no      smallint NOT NULL CHECK (day_no >= 1),
  title       text     NOT NULL,
  kind        text     NOT NULL DEFAULT 'study' CHECK (kind IN ('study','test','mock','repair')),
  PRIMARY KEY (course_key, day_no)
);

CREATE TABLE IF NOT EXISTS public.tournament_tasks (
  id          uuid     PRIMARY KEY DEFAULT gen_random_uuid(),
  course_key  text     NOT NULL,
  day_no      smallint NOT NULL,
  position    smallint NOT NULL,
  kind        text     NOT NULL CHECK (kind IN ('class','science','test','drill','mock')),
  code        text     NOT NULL DEFAULT '',                -- lesson or topic code from the master plan, e.g. POL-01, R01
  title       text     NOT NULL,
  status      text     NOT NULL DEFAULT 'to_build' CHECK (status IN ('ready','draft','to_build')),
  counts_as   text     NOT NULL DEFAULT 'task' CHECK (counts_as IN ('task','mock')),  -- which part of the index it feeds
  UNIQUE (course_key, day_no, position),
  FOREIGN KEY (course_key, day_no) REFERENCES public.tournament_days(course_key, day_no) ON DELETE CASCADE
);
COMMENT ON COLUMN public.tournament_tasks.status IS
  'ready = content and questions are loaded and approved; draft = made, waiting for the owner''s sign-off; to_build = not made yet. Students can only open ready tasks.';

CREATE TABLE IF NOT EXISTS public.tournament_entries (
  user_id     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_key  text        NOT NULL REFERENCES public.tournament_courses(key) ON DELETE CASCADE,
  joined_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, course_key)
);

CREATE TABLE IF NOT EXISTS public.tournament_results (
  user_id      uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id      uuid        NOT NULL REFERENCES public.tournament_tasks(id) ON DELETE CASCADE,
  first_score  numeric(6,4),                 -- first-attempt mark as a share of the total, after negative marking; set once
  first_at     timestamptz,
  attempts     smallint    NOT NULL DEFAULT 0,
  cleared_at   timestamptz,                  -- when the task was cleared (test submitted / segment mastered)
  cleared_on_day boolean,                    -- cleared on the task's own calendar day
  PRIMARY KEY (user_id, task_id)
);
CREATE INDEX IF NOT EXISTS idx_tournament_results_task ON public.tournament_results (task_id);

-- The first attempt is the record: once written it cannot be changed.
CREATE OR REPLACE FUNCTION public.tournament_first_attempt_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.first_score IS NOT NULL AND (NEW.first_score IS DISTINCT FROM OLD.first_score OR NEW.first_at IS DISTINCT FROM OLD.first_at) THEN
    RAISE EXCEPTION 'tournament_results: the first attempt cannot be changed';
  END IF;
  IF OLD.cleared_at IS NOT NULL AND (NEW.cleared_at IS DISTINCT FROM OLD.cleared_at OR NEW.cleared_on_day IS DISTINCT FROM OLD.cleared_on_day) THEN
    RAISE EXCEPTION 'tournament_results: a cleared task cannot be re-dated';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_tournament_first_attempt ON public.tournament_results;
CREATE TRIGGER trg_tournament_first_attempt BEFORE UPDATE ON public.tournament_results
  FOR EACH ROW EXECUTE FUNCTION public.tournament_first_attempt_immutable();

ALTER TABLE public.tournament_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_days    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_tasks   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tournament_courses, public.tournament_days, public.tournament_tasks, public.tournament_entries, public.tournament_results FROM anon, authenticated;
