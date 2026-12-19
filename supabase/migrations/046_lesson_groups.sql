-- 046_lesson_groups.sql
-- Lets the segment engine built for Day 0 carry the tournament's lessons too.
-- Additive: existing rows become group 'day0' and behave exactly as before.
ALTER TABLE public.day0_segments ADD COLUMN IF NOT EXISTS lesson_group text NOT NULL DEFAULT 'day0';
ALTER TABLE public.day0_segments DROP CONSTRAINT IF EXISTS day0_segments_position_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_day0_segments_group_position ON public.day0_segments (lesson_group, position);
COMMENT ON COLUMN public.day0_segments.lesson_group IS
  'Which lesson a segment belongs to. ''day0'' is the Day 0 demo; a tournament lesson uses its topic code (e.g. POL-01). Positions and unlocking run inside one group.';
