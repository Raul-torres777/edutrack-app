-- ============================================================================
-- ARQUITECTURA MULTI-ESCUELA + MARCA BLANCA (AISLAMIENTO RLS) — CENTRALEDU LMS
-- ============================================================================
-- QUÉ HACE ESTE SCRIPT (100% SEGURO E IDEMPOTENTE — NO BORRA DATOS EXISTENTES):
--   1. Crea la tabla public.schools (catálogo de escuelas, logo, dominio y cuotas).
--   2. Agrega la columna school_id (DEFAULT 'default') a todas las tablas de datos
--      e indexa school_id para consultas instantáneas.
--   3. Conserva el 100% de tus usuarios, cursos, tareas y anuncios actuales dentro
--      de la escuela base ('default' / CentralEdu).
--   4. Activa funciones SECURITY DEFINER (is_super_admin, get_my_school_id,
--      resolve_school_branding) y políticas RLS estrictas por escuela:
--      -> Ningún alumno, instructor o coordinador de la Escuela A puede ver,
--         buscar, editar ni borrar información de la Escuela B.
--      -> Solo tu cuenta Super Admin (raul20centavos@gmail.com) puede crear
--         escuelas y administrarlas todas desde un solo panel.
-- ============================================================================

-- 1. Crear tabla de Escuelas (Instituciones)
CREATE TABLE IF NOT EXISTS public.schools (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  custom_domain TEXT DEFAULT '',
  logo_url TEXT DEFAULT '',
  primary_color TEXT DEFAULT '',
  drive_folder_name TEXT DEFAULT '',
  plan_name TEXT DEFAULT 'Plan Inicial',
  max_students INTEGER DEFAULT 50,
  video_quota_gb INTEGER DEFAULT 150,
  pdf_quota_mb INTEGER DEFAULT 10240,
  student_quota_mb INTEGER DEFAULT 100,
  max_pdf_file_mb INTEGER DEFAULT 10,
  max_video_file_mb INTEGER DEFAULT 1024,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Insertar escuela base 'default' si no existe (conserva todos los datos previos)
INSERT INTO public.schools (
  id, slug, name, custom_domain, logo_url, primary_color, drive_folder_name,
  plan_name, max_students, video_quota_gb, pdf_quota_mb, student_quota_mb,
  max_pdf_file_mb, max_video_file_mb, is_active
)
VALUES (
  'default', 'centraledu', 'CentralEdu', '', '', '', '',
  'Plan Inicial', 50, 150, 10240, 100, 10, 1024, true
)
ON CONFLICT (id) DO NOTHING;

-- 2. Agregar columna school_id a todas las tablas de datos + índices
ALTER TABLE public.users                ADD COLUMN IF NOT EXISTS school_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE public.courses              ADD COLUMN IF NOT EXISTS school_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE public.progress             ADD COLUMN IF NOT EXISTS school_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE public.quiz_results         ADD COLUMN IF NOT EXISTS school_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE public.certificates         ADD COLUMN IF NOT EXISTS school_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE public.lesson_feedbacks     ADD COLUMN IF NOT EXISTS school_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE public.homework_submissions ADD COLUMN IF NOT EXISTS school_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE public.chat_messages        ADD COLUMN IF NOT EXISTS school_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE public.announcements        ADD COLUMN IF NOT EXISTS school_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE public.live_sessions        ADD COLUMN IF NOT EXISTS school_id TEXT NOT NULL DEFAULT 'default';

UPDATE public.users                SET school_id = 'default' WHERE school_id IS NULL OR trim(school_id) = '';
UPDATE public.courses              SET school_id = 'default' WHERE school_id IS NULL OR trim(school_id) = '';
UPDATE public.progress             SET school_id = 'default' WHERE school_id IS NULL OR trim(school_id) = '';
UPDATE public.quiz_results         SET school_id = 'default' WHERE school_id IS NULL OR trim(school_id) = '';
UPDATE public.certificates         SET school_id = 'default' WHERE school_id IS NULL OR trim(school_id) = '';
UPDATE public.lesson_feedbacks     SET school_id = 'default' WHERE school_id IS NULL OR trim(school_id) = '';
UPDATE public.homework_submissions SET school_id = 'default' WHERE school_id IS NULL OR trim(school_id) = '';
UPDATE public.chat_messages        SET school_id = 'default' WHERE school_id IS NULL OR trim(school_id) = '';
UPDATE public.announcements        SET school_id = 'default' WHERE school_id IS NULL OR trim(school_id) = '';
UPDATE public.live_sessions        SET school_id = 'default' WHERE school_id IS NULL OR trim(school_id) = '';

CREATE INDEX IF NOT EXISTS idx_users_school_id                ON public.users(school_id);
CREATE INDEX IF NOT EXISTS idx_courses_school_id              ON public.courses(school_id);
CREATE INDEX IF NOT EXISTS idx_progress_school_id             ON public.progress(school_id);
CREATE INDEX IF NOT EXISTS idx_quiz_results_school_id         ON public.quiz_results(school_id);
CREATE INDEX IF NOT EXISTS idx_certificates_school_id         ON public.certificates(school_id);
CREATE INDEX IF NOT EXISTS idx_lesson_feedbacks_school_id     ON public.lesson_feedbacks(school_id);
CREATE INDEX IF NOT EXISTS idx_homework_submissions_school_id ON public.homework_submissions(school_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_school_id        ON public.chat_messages(school_id);
CREATE INDEX IF NOT EXISTS idx_announcements_school_id        ON public.announcements(school_id);
CREATE INDEX IF NOT EXISTS idx_live_sessions_school_id        ON public.live_sessions(school_id);

-- 3. Funciones auxiliares SECURITY DEFINER (sin recursión RLS)
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT lower(trim(COALESCE(auth.jwt() ->> 'email', ''))) = 'raul20centavos@gmail.com';
$$;

CREATE OR REPLACE FUNCTION public.get_my_school_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT NULLIF(trim(school_id), '')
     FROM public.users
     WHERE id = auth.uid()::text
        OR lower(trim(COALESCE(email, ''))) = lower(trim(COALESCE(auth.jwt() ->> 'email', '')))
     ORDER BY (id = auth.uid()::text) DESC
     LIMIT 1),
    'default'
  );
$$;

-- Función pública segura para cargar el logo/nombre/color de la escuela ANTES de iniciar sesión
-- (Solo devuelve identidad visual pública, nunca datos privados ni listado de otras escuelas)
CREATE OR REPLACE FUNCTION public.resolve_school_branding(
  p_domain TEXT DEFAULT '',
  p_slug TEXT DEFAULT ''
)
RETURNS TABLE(
  id TEXT,
  slug TEXT,
  name TEXT,
  custom_domain TEXT,
  logo_url TEXT,
  primary_color TEXT,
  is_active BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_domain TEXT := lower(regexp_replace(trim(COALESCE(p_domain, '')), '^www\.', ''));
  v_slug   TEXT := lower(trim(COALESCE(p_slug, '')));
BEGIN
  -- 1. Prioridad: coincidencia exacta por dominio personalizado (ej. aula.suescuela.com)
  IF v_domain <> '' AND v_domain NOT IN ('localhost', '127.0.0.1', 'raul-torres777.github.io') THEN
    RETURN QUERY
      SELECT s.id, s.slug, s.name, s.custom_domain, s.logo_url, s.primary_color, COALESCE(s.is_active, true)
      FROM public.schools s
      WHERE lower(regexp_replace(trim(COALESCE(s.custom_domain, '')), '^www\.', '')) = v_domain
      LIMIT 1;
    IF FOUND THEN
      RETURN;
    END IF;
  END IF;

  -- 2. Segunda prioridad: parámetro ?escuela=slug
  IF v_slug <> '' THEN
    RETURN QUERY
      SELECT s.id, s.slug, s.name, s.custom_domain, s.logo_url, s.primary_color, COALESCE(s.is_active, true)
      FROM public.schools s
      WHERE lower(trim(s.slug)) = v_slug OR s.id = v_slug
      LIMIT 1;
    IF FOUND THEN
      RETURN;
    END IF;
  END IF;

  -- 3. Fallback: escuela base 'default'
  RETURN QUERY
    SELECT s.id, s.slug, s.name, s.custom_domain, s.logo_url, s.primary_color, COALESCE(s.is_active, true)
    FROM public.schools s
    WHERE s.id = 'default'
    LIMIT 1;
END $$;

GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_school_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_school_branding(TEXT, TEXT) TO anon, authenticated;

-- 4. Limpiar políticas anteriores y activar RLS Multi-Escuela estricto en las 11 tablas
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'schools', 'users', 'courses', 'progress', 'quiz_results', 'certificates',
        'lesson_feedbacks', 'homework_submissions', 'chat_messages',
        'announcements', 'live_sessions'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END $$;

ALTER TABLE public.schools              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.progress             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_results         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificates         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_feedbacks     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_sessions        ENABLE ROW LEVEL SECURITY;

-- ===================== TABLA: public.schools =====================
CREATE POLICY "schools_select_own_or_super" ON public.schools
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR id = public.get_my_school_id());

CREATE POLICY "schools_write_super_only" ON public.schools
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- ===================== TABLA: public.users =====================
CREATE POLICY "users_select_tenant" ON public.users
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR auth.uid()::text = id
    OR lower(trim(COALESCE(email, ''))) = lower(trim(COALESCE(auth.jwt() ->> 'email', '')))
    OR (
      school_id = public.get_my_school_id()
      AND (public.is_staff() OR role IN ('instructor', 'admin'))
    )
  );

CREATE POLICY "users_insert_self_student" ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid()::text = id
    AND role = 'student'
    AND COALESCE(is_blocked, false) = false
    AND EXISTS (
      SELECT 1 FROM public.schools s
      WHERE s.id = school_id AND COALESCE(s.is_active, true) = true
    )
  );

CREATE POLICY "users_insert_admin_coord" ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      school_id = public.get_my_school_id()
      AND (
        public.get_my_role() = 'admin'
        OR (public.get_my_role() = 'coordinator' AND role IN ('student', 'instructor'))
      )
    )
  );

CREATE POLICY "users_update_admin" ON public.users
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (public.get_my_role() = 'admin' AND school_id = public.get_my_school_id())
  )
  WITH CHECK (
    public.is_super_admin()
    OR (public.get_my_role() = 'admin' AND school_id = public.get_my_school_id())
  );

CREATE POLICY "users_update_coordinator" ON public.users
  FOR UPDATE TO authenticated
  USING (
    public.get_my_role() = 'coordinator'
    AND school_id = public.get_my_school_id()
    AND role IN ('student', 'instructor')
  )
  WITH CHECK (
    public.get_my_role() = 'coordinator'
    AND school_id = public.get_my_school_id()
    AND role IN ('student', 'instructor')
  );

CREATE POLICY "users_update_instructor_students" ON public.users
  FOR UPDATE TO authenticated
  USING (
    public.get_my_role() = 'instructor'
    AND school_id = public.get_my_school_id()
    AND role = 'student'
  )
  WITH CHECK (
    public.get_my_role() = 'instructor'
    AND school_id = public.get_my_school_id()
    AND role = 'student'
  );

CREATE POLICY "users_delete_admin" ON public.users
  FOR DELETE TO authenticated
  USING (
    public.is_super_admin()
    OR (public.get_my_role() = 'admin' AND school_id = public.get_my_school_id())
  );

-- ===================== TABLA: public.courses =====================
CREATE POLICY "courses_select_tenant" ON public.courses
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR school_id = public.get_my_school_id());

CREATE POLICY "courses_write_tenant_staff" ON public.courses
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (public.get_my_role() IN ('admin', 'instructor') AND school_id = public.get_my_school_id())
  )
  WITH CHECK (
    public.is_super_admin()
    OR (public.get_my_role() IN ('admin', 'instructor') AND school_id = public.get_my_school_id())
  );

-- ===================== TABLA: public.progress =====================
CREATE POLICY "progress_select_tenant" ON public.progress
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR auth.uid()::text = user_id
    OR (public.is_staff() AND school_id = public.get_my_school_id())
  );

CREATE POLICY "progress_insert_tenant" ON public.progress
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (school_id = public.get_my_school_id() AND (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'coordinator')))
  );

CREATE POLICY "progress_update_tenant" ON public.progress
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (school_id = public.get_my_school_id() AND (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'coordinator')))
  )
  WITH CHECK (
    public.is_super_admin()
    OR (school_id = public.get_my_school_id() AND (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'coordinator')))
  );

CREATE POLICY "progress_delete_tenant" ON public.progress
  FOR DELETE TO authenticated
  USING (
    public.is_super_admin()
    OR (school_id = public.get_my_school_id() AND public.get_my_role() IN ('admin', 'coordinator'))
  );

-- ===================== TABLA: public.quiz_results =====================
CREATE POLICY "quiz_select_tenant" ON public.quiz_results
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR auth.uid()::text = user_id
    OR (public.is_staff() AND school_id = public.get_my_school_id())
  );

CREATE POLICY "quiz_insert_tenant" ON public.quiz_results
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (school_id = public.get_my_school_id() AND (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'coordinator')))
  );

CREATE POLICY "quiz_update_tenant" ON public.quiz_results
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (school_id = public.get_my_school_id() AND (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'coordinator')))
  )
  WITH CHECK (
    public.is_super_admin()
    OR (school_id = public.get_my_school_id() AND (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'coordinator')))
  );

CREATE POLICY "quiz_delete_tenant" ON public.quiz_results
  FOR DELETE TO authenticated
  USING (
    public.is_super_admin()
    OR (school_id = public.get_my_school_id() AND public.get_my_role() IN ('admin', 'coordinator'))
  );

-- ===================== TABLA: public.certificates =====================
CREATE POLICY "certs_select_tenant" ON public.certificates
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR auth.uid()::text = user_id
    OR (public.is_staff() AND school_id = public.get_my_school_id())
  );

CREATE POLICY "certs_insert_tenant" ON public.certificates
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (school_id = public.get_my_school_id() AND (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'instructor')))
  );

CREATE POLICY "certs_delete_tenant" ON public.certificates
  FOR DELETE TO authenticated
  USING (
    public.is_super_admin()
    OR (school_id = public.get_my_school_id() AND public.get_my_role() IN ('admin', 'coordinator'))
  );

-- ===================== TABLA: public.lesson_feedbacks =====================
CREATE POLICY "feedbacks_select_tenant" ON public.lesson_feedbacks
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR auth.uid()::text = user_id
    OR (public.is_staff() AND school_id = public.get_my_school_id())
  );

CREATE POLICY "feedbacks_insert_tenant" ON public.lesson_feedbacks
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (auth.uid()::text = user_id AND school_id = public.get_my_school_id())
  );

CREATE POLICY "feedbacks_update_tenant" ON public.lesson_feedbacks
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (public.get_my_role() IN ('admin', 'instructor') AND school_id = public.get_my_school_id())
  )
  WITH CHECK (
    public.is_super_admin()
    OR (public.get_my_role() IN ('admin', 'instructor') AND school_id = public.get_my_school_id())
  );

CREATE POLICY "feedbacks_delete_tenant" ON public.lesson_feedbacks
  FOR DELETE TO authenticated
  USING (
    public.is_super_admin()
    OR (public.get_my_role() IN ('admin', 'coordinator') AND school_id = public.get_my_school_id())
  );

-- ===================== TABLA: public.homework_submissions =====================
CREATE POLICY "hw_select_tenant" ON public.homework_submissions
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR auth.uid()::text = user_id
    OR (public.is_staff() AND school_id = public.get_my_school_id())
  );

CREATE POLICY "hw_insert_student_ungraded_tenant" ON public.homework_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid()::text = user_id
    AND school_id = public.get_my_school_id()
    AND status = 'submitted'
    AND COALESCE(grade, '') = ''
  );

CREATE POLICY "hw_update_student_ungraded_tenant" ON public.homework_submissions
  FOR UPDATE TO authenticated
  USING (
    auth.uid()::text = user_id
    AND school_id = public.get_my_school_id()
    AND status <> 'graded'
  )
  WITH CHECK (
    auth.uid()::text = user_id
    AND school_id = public.get_my_school_id()
    AND status = 'submitted'
    AND COALESCE(grade, '') = ''
  );

CREATE POLICY "hw_update_staff_grade_tenant" ON public.homework_submissions
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (public.get_my_role() IN ('admin', 'instructor') AND school_id = public.get_my_school_id())
  )
  WITH CHECK (
    public.is_super_admin()
    OR (public.get_my_role() IN ('admin', 'instructor') AND school_id = public.get_my_school_id())
  );

CREATE POLICY "hw_delete_tenant" ON public.homework_submissions
  FOR DELETE TO authenticated
  USING (
    public.is_super_admin()
    OR (public.get_my_role() IN ('admin', 'coordinator') AND school_id = public.get_my_school_id())
  );

-- ===================== TABLA: public.chat_messages =====================
CREATE POLICY "chat_select_tenant" ON public.chat_messages
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR auth.uid()::text = sender_id
    OR auth.uid()::text = receiver_id
    OR (public.get_my_role() = 'admin' AND school_id = public.get_my_school_id())
  );

CREATE POLICY "chat_insert_tenant" ON public.chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid()::text = sender_id
    AND (public.is_super_admin() OR school_id = public.get_my_school_id())
  );

CREATE POLICY "chat_update_tenant" ON public.chat_messages
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR auth.uid()::text = receiver_id
    OR (public.get_my_role() = 'admin' AND school_id = public.get_my_school_id())
  )
  WITH CHECK (
    public.is_super_admin()
    OR auth.uid()::text = receiver_id
    OR (public.get_my_role() = 'admin' AND school_id = public.get_my_school_id())
  );

CREATE POLICY "chat_delete_tenant" ON public.chat_messages
  FOR DELETE TO authenticated
  USING (
    public.is_super_admin()
    OR (public.get_my_role() IN ('admin', 'coordinator') AND school_id = public.get_my_school_id())
  );

-- ===================== TABLA: public.announcements =====================
CREATE POLICY "announcements_select_tenant" ON public.announcements
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR school_id = public.get_my_school_id());

CREATE POLICY "announcements_write_tenant" ON public.announcements
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_staff() AND school_id = public.get_my_school_id())
  )
  WITH CHECK (
    public.is_super_admin()
    OR (public.is_staff() AND school_id = public.get_my_school_id())
  );

-- ===================== TABLA: public.live_sessions =====================
CREATE POLICY "live_sessions_select_tenant" ON public.live_sessions
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR school_id = public.get_my_school_id());

CREATE POLICY "live_sessions_write_tenant" ON public.live_sessions
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (public.is_staff() AND school_id = public.get_my_school_id())
  )
  WITH CHECK (
    public.is_super_admin()
    OR (public.is_staff() AND school_id = public.get_my_school_id())
  );
