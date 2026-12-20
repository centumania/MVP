-- 047_tournament_daily_sittings.sql
-- The 7 AM test screen (owner, 19 Dec 2026): the questions of each day's common
-- test, and each student's one sitting. Additive: two new server-only tables.
-- The mark itself still goes to tournament_daily_results (044/045).

CREATE TABLE IF NOT EXISTS public.tournament_daily_questions (
  id          text        PRIMARY KEY,                 -- e.g. 1220-P2-01, from content/daily-tests/<date>.json
  test_date   date        NOT NULL,
  position    smallint    NOT NULL,                    -- Paper II first, then Paper I
  paper       text        NOT NULL CHECK (paper IN ('p1','p2')),
  topic       text        NOT NULL,
  qtype       text        NOT NULL,
  question    text        NOT NULL,
  options     jsonb       NOT NULL,                    -- four strings
  correct     smallint    NOT NULL CHECK (correct BETWEEN 0 AND 3),
  explanation text        NOT NULL,
  source_ref  text,
  label       text        NOT NULL DEFAULT 'practice' CHECK (label IN ('practice','pyq')),
  is_approved boolean     NOT NULL DEFAULT false,      -- only approved questions are served
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (test_date, position)
);
COMMENT ON TABLE public.tournament_daily_questions IS
  'Questions of the 7 AM common test, one set per date. Server-only: holds the answer keys.';

CREATE TABLE IF NOT EXISTS public.tournament_daily_sittings (
  user_id       uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  test_date     date        NOT NULL,
  started_at    timestamptz NOT NULL DEFAULT now(),
  question_ids  text[]      NOT NULL,                  -- the paper as served, in order
  answers       jsonb       NOT NULL DEFAULT '{}'::jsonb,  -- question id -> chosen option index (0-3), saved as the student answers
  last_saved_at timestamptz,
  submitted_at  timestamptz,
  PRIMARY KEY (user_id, test_date)
);
COMMENT ON TABLE public.tournament_daily_sittings IS
  'One sitting per student per 7 AM test. Answers are saved by the server as they are given; the mark is written to tournament_daily_results once.';

ALTER TABLE public.tournament_daily_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_daily_sittings  ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tournament_daily_questions FROM anon, authenticated;
REVOKE ALL ON public.tournament_daily_sittings  FROM anon, authenticated;
