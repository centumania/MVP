-- =============================================================================
-- Migration 036: Day 0 free-demo experience
--
-- Five additive tables. Nothing existing is altered.
--
--   day0_config        one row; admin-editable settings + publish switch
--   day0_questions     approved Day 0 questions (practice set / timed challenge)
--   day0_participants  one row per student: lead details + mission progress
--   day0_attempts      one practice + one challenge attempt per student
--   day0_events        funnel events (visitors are not signed in yet, so this
--                      cannot live in analytics_events, which requires a user)
--
-- SECURITY MODEL — same as daily_test_engine_questions (034): RLS enabled with
-- NO policies and all grants revoked from anon/authenticated. Only the
-- service-role key, used exclusively inside /api/day0/* and /api/admin/day0/*,
-- can read or write. Answer keys therefore never reach a browser before the
-- attempt is submitted, and scores/completions are only ever written by the
-- server.
--
-- Idempotent: IF NOT EXISTS guards + ON CONFLICT DO NOTHING on the seed row.
-- =============================================================================

-- ── Settings ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.day0_config (
  id           smallint    PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_published boolean     NOT NULL DEFAULT false,
  data         jsonb       NOT NULL DEFAULT '{}'::jsonb,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   uuid        REFERENCES auth.users(id) ON DELETE SET NULL
);
COMMENT ON TABLE public.day0_config IS
  'Day 0 free-demo settings (single row). data = admin-editable JSON merged over the defaults in src/lib/day0/config.ts. Server-only.';

INSERT INTO public.day0_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ── Questions ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.day0_questions (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  source_question_id uuid        REFERENCES public.html_question_bank(id) ON DELETE SET NULL,
  origin             text        NOT NULL DEFAULT 'admin',
  qtype              text        NOT NULL DEFAULT 'standard'
                       CHECK (qtype IN ('standard','statement','assertion_reason','conceptual','application','tricky')),
  subtopic           text        NOT NULL DEFAULT 'General',
  question_text      text        NOT NULL,
  option_a           text        NOT NULL,
  option_b           text        NOT NULL,
  option_c           text        NOT NULL,
  option_d           text        NOT NULL,
  correct_option     smallint    NOT NULL CHECK (correct_option BETWEEN 0 AND 3),
  explanation        text        NOT NULL DEFAULT '',
  use_in             text        NOT NULL CHECK (use_in IN ('practice','challenge')),
  is_approved        boolean     NOT NULL DEFAULT false,
  approved_by        uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at        timestamptz,
  created_by         uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.day0_questions IS
  'Day 0 question sets. Only is_approved rows are ever served. correct_option is 0-based. Server-only — never queried with the anon/authenticated key.';
CREATE INDEX IF NOT EXISTS idx_day0_questions_use ON public.day0_questions (use_in, is_approved);

-- ── Participants (lead + progress) ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.day0_participants (
  user_id               uuid        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name                  text        NOT NULL,
  phone                 text,
  email                 text,
  target_exam           text,
  language              text,
  registered_at         timestamptz NOT NULL DEFAULT now(),
  demo_started_at       timestamptz,
  class_started_at      timestamptz,
  class_last_ping_at    timestamptz,
  class_seconds         integer     NOT NULL DEFAULT 0,
  class_completed_at    timestamptz,
  reading_started_at    timestamptz,
  reading_completed_at  timestamptz,
  revision_started_at   timestamptz,
  revision_completed_at timestamptz,
  report_viewed_at      timestamptz,
  cohort_interest_at    timestamptz,
  cohort_interest_note  text,
  enroll_clicked_at     timestamptz,
  enrolled_at           timestamptz,
  enrolled_marked_by    uuid        REFERENCES auth.users(id) ON DELETE SET NULL
);
COMMENT ON TABLE public.day0_participants IS
  'One row per Day 0 student: lead details and server-verified mission timestamps. Server-only.';

-- ── Attempts ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.day0_attempts (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind          text        NOT NULL CHECK (kind IN ('practice','challenge')),
  question_ids  uuid[]      NOT NULL,
  started_at    timestamptz NOT NULL DEFAULT now(),
  deadline_at   timestamptz,
  submitted_at  timestamptz,
  answers       jsonb,
  correct       integer,
  wrong         integer,
  skipped       integer,
  score         numeric(6,2),
  accuracy_pct  integer,
  time_taken_s  integer,
  CONSTRAINT day0_attempts_one_per_kind UNIQUE (user_id, kind)
);
COMMENT ON TABLE public.day0_attempts IS
  'One attempt per student per kind (UNIQUE blocks duplicates at DB level). question_ids fixes the paper at start; deadline_at is the server-held timer; score columns are written only by the grading route.';
CREATE INDEX IF NOT EXISTS idx_day0_attempts_board
  ON public.day0_attempts (kind, score DESC, time_taken_s ASC) WHERE submitted_at IS NOT NULL;

-- ── Funnel events ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.day0_events (
  id         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_name text        NOT NULL CHECK (event_name IN (
               'landing_view','registered','demo_started','class_started','class_completed',
               'materials_opened','mcq_started','assessment_completed','report_viewed',
               'enroll_clicked','enrolled')),
  visitor_id text,
  user_id    uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.day0_events IS
  'Day 0 conversion-funnel events. visitor_id is a random browser id (no PII). Append-only, server-only.';
CREATE INDEX IF NOT EXISTS idx_day0_events_name ON public.day0_events (event_name, created_at);

-- ── Lock everything down: RLS on, no policies, no client grants ────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['day0_config','day0_questions','day0_participants','day0_attempts','day0_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
  END LOOP;
END $$;
