-- Agregar soporte de anuncios dirigidos por materia/curso en public.announcements
ALTER TABLE public.announcements
  ADD COLUMN IF NOT EXISTS course_id TEXT,
  ADD COLUMN IF NOT EXISTS course_title TEXT;

CREATE INDEX IF NOT EXISTS idx_announcements_course_id
  ON public.announcements (course_id);

NOTIFY pgrst, 'reload schema';
