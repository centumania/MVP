-- 038_day0_ramya.sql
-- Day 0 "Ramya" intelligence: Monitor (verified playback), Evaluator (immutable
-- first attempt, independent retries, mastery) and Mentor (rule-based feedback).
--
-- Additive only. Nothing existing is changed except day0_questions, which gains
-- four nullable columns and one more allowed value for use_in.
-- All tables are server-only: RLS on, no policies, no client grants.

-- ── Segments (content) ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.day0_segments (
  key           text        PRIMARY KEY,
  position      smallint    NOT NULL UNIQUE,
  lesson_code   text        NOT NULL DEFAULT '',
  title         text        NOT NULL,
  summary       text        NOT NULL DEFAULT '',
  video_url     text        NOT NULL DEFAULT '',
  video_start_s integer     NOT NULL DEFAULT 0,
  video_end_s   integer     NOT NULL CHECK (video_end_s > video_start_s),
  pdf_url       text        NOT NULL DEFAULT '',
  concepts      jsonb       NOT NULL DEFAULT '[]'::jsonb,
  notes         jsonb       NOT NULL DEFAULT '[]'::jsonb,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.day0_segments IS
  'Day 0 learning segments. A segment is a time range of a lesson video plus its notes and concepts (each concept carries the video range to revisit). Built from the lesson''s production files by scripts/build-day0-ramya.mjs.';

ALTER TABLE public.day0_questions
  ADD COLUMN IF NOT EXISTS segment_key text REFERENCES public.day0_segments(key) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS concept_key text,
  ADD COLUMN IF NOT EXISTS source_code text,
  ADD COLUMN IF NOT EXISTS exam_label  text;
ALTER TABLE public.day0_questions DROP CONSTRAINT IF EXISTS day0_questions_use_in_check;
ALTER TABLE public.day0_questions ADD CONSTRAINT day0_questions_use_in_check
  CHECK (use_in IN ('practice','challenge','segment'));
CREATE UNIQUE INDEX IF NOT EXISTS idx_day0_questions_source ON public.day0_questions (source_code) WHERE source_code IS NOT NULL;

-- ── Monitor ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.day0_segment_progress (
  user_id            uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  segment_key        text        NOT NULL REFERENCES public.day0_segments(key) ON DELETE CASCADE,
  first_play_at      timestamptz,
  last_ping_at       timestamptz,
  last_position_s    numeric(9,2),
  foreground_s       numeric(10,2) NOT NULL DEFAULT 0,
  background_s       numeric(10,2) NOT NULL DEFAULT 0,
  paused_s           numeric(10,2) NOT NULL DEFAULT 0,
  buckets            jsonb       NOT NULL DEFAULT '[]'::jsonb,
  rate_seconds       jsonb       NOT NULL DEFAULT '{}'::jsonb,
  pause_count        integer     NOT NULL DEFAULT 0,
  resume_count       integer     NOT NULL DEFAULT 0,
  seek_count         integer     NOT NULL DEFAULT 0,
  replay_count       integer     NOT NULL DEFAULT 0,
  completion_pct     integer     NOT NULL DEFAULT 0,
  video_completed_at timestamptz,
  notes_first_at     timestamptz,
  notes_open_count   integer     NOT NULL DEFAULT 0,
  notes_seconds      integer     NOT NULL DEFAULT 0,
  revision_count     integer     NOT NULL DEFAULT 0,
  mastered_at        timestamptz,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, segment_key)
);
COMMENT ON TABLE public.day0_segment_progress IS
  'Ramya Monitor roll-up per student per segment. foreground_s / background_s / paused_s are media or wall seconds credited by the server from heartbeats (never more than real time allows). buckets = seconds of foreground playback per 5-second slice of the segment; completion and replays are derived from it.';

CREATE TABLE IF NOT EXISTS public.day0_playback_events (
  id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  segment_key text        NOT NULL,
  session_id  text,
  type        text        NOT NULL CHECK (type IN ('span','play','pause','seek','rate','ended','hidden','visible')),
  pos_from    numeric(9,2),
  pos_to      numeric(9,2),
  rate        numeric(4,2),
  visible     boolean,
  credited_s  numeric(8,2),
  created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.day0_playback_events IS
  'Ramya Monitor raw log. type=span is a stretch of continuous playback (pos_from→pos_to at rate, foreground or background) with the media seconds the server credited; the other types are player events. Append-only.';
CREATE INDEX IF NOT EXISTS idx_day0_playback_user ON public.day0_playback_events (user_id, segment_key, created_at);

CREATE TABLE IF NOT EXISTS public.day0_activity (
  id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  segment_key text        NOT NULL,
  kind        text        NOT NULL CHECK (kind IN ('notes_open','notes_close','concept_notes','revisit_video','feedback_view')),
  concept_key text,
  seconds     integer,
  created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.day0_activity IS
  'Ramya Monitor: study-resource and revision activity (notes opened/closed with time, a concept''s notes opened, a recommended video range opened). Append-only.';
CREATE INDEX IF NOT EXISTS idx_day0_activity_user ON public.day0_activity (user_id, segment_key, created_at);

-- ── Evaluator ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.day0_segment_attempts (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  segment_key     text        NOT NULL REFERENCES public.day0_segments(key) ON DELETE CASCADE,
  attempt_no      integer     NOT NULL CHECK (attempt_no >= 1),
  question_ids    uuid[]      NOT NULL,
  started_at      timestamptz NOT NULL DEFAULT now(),
  submitted_at    timestamptz,
  answers         jsonb,
  response_ms     jsonb,
  correct         integer,
  total           integer,
  accuracy_pct    integer,
  avg_response_ms integer,
  wrong_concepts  text[],
  feedback        jsonb,
  CONSTRAINT day0_segment_attempts_no UNIQUE (user_id, segment_key, attempt_no)
);
COMMENT ON TABLE public.day0_segment_attempts IS
  'Ramya Evaluator. One row per attempt; attempt_no = 1 is the first attempt. A submitted row can never be changed (trigger below), so first-attempt performance is never overwritten. feedback = the Mentor output generated at submission.';
CREATE UNIQUE INDEX IF NOT EXISTS idx_day0_segment_attempts_open
  ON public.day0_segment_attempts (user_id, segment_key) WHERE submitted_at IS NULL;

CREATE OR REPLACE FUNCTION public.day0_attempt_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.submitted_at IS NOT NULL THEN
    RAISE EXCEPTION 'A submitted Day 0 attempt cannot be changed (attempt %, no. %)', OLD.id, OLD.attempt_no;
  END IF;
  IF NEW.user_id <> OLD.user_id OR NEW.segment_key <> OLD.segment_key OR NEW.attempt_no <> OLD.attempt_no
     OR NEW.question_ids <> OLD.question_ids OR NEW.started_at <> OLD.started_at THEN
    RAISE EXCEPTION 'The identity and paper of a Day 0 attempt cannot be changed';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_day0_attempt_immutable ON public.day0_segment_attempts;
CREATE TRIGGER trg_day0_attempt_immutable BEFORE UPDATE ON public.day0_segment_attempts
  FOR EACH ROW EXECUTE FUNCTION public.day0_attempt_immutable();
REVOKE ALL ON FUNCTION public.day0_attempt_immutable() FROM PUBLIC, anon, authenticated;

-- ── Lock down ───────────────────────────────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['day0_segments','day0_segment_progress','day0_playback_events','day0_activity','day0_segment_attempts'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
  END LOOP;
END $$;
