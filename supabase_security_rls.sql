-- ============================================================================
-- BLINDAJE DE SEGURIDAD (RLS + AUTH REAL) — CENTRALEDU LMS
-- ============================================================================
-- REQUISITO PREVIO:
--   Asegúrate de haber creado primero el usuario raul20centavos@gmail.com en
--   Supabase -> Authentication -> Users (con Auto Confirm User activado).
--
-- QUÉ HACE ESTE SCRIPT:
--   1. Vincula automáticamente tu cuenta real de Authentication (raul20centavos@gmail.com)
--      como Super Administrador en public.users (sin contraseñas en el código).
--   2. Crea la función segura resolve_login_email() para login por usuario/teléfono
--      sin exponer la tabla completa de alumnos a visitantes anónimos.
--   3. Activa Row Level Security (RLS) estricto en todas las tablas para impedir
--      que alguien desde F12 o Postman cambie su rol, se ponga calificaciones o
--      lea chats ajenos.
-- ============================================================================

-- 0. Confirmar cuentas ya registradas que aparecían "Waiting for verification"
--    (manteniendo su contraseña real encriptada para que puedan iniciar sesión sin bloqueo)
UPDATE auth.users
SET email_confirmed_at = NOW()
WHERE email_confirmed_at IS NULL;

-- 1. Vincular automáticamente el Super Admin real de auth.users -> public.users
DO $$
DECLARE
  v_admin_uid TEXT;
BEGIN
  SELECT id::text INTO v_admin_uid
  FROM auth.users
  WHERE lower(email) = 'raul20centavos@gmail.com'
  LIMIT 1;

  IF v_admin_uid IS NOT NULL THEN
    -- Eliminar posible registro antiguo con id literal 'admin' para evitar duplicados
    DELETE FROM public.users WHERE id = 'admin' AND lower(email) = 'raul20centavos@gmail.com';

    INSERT INTO public.users (id, username, email, phone, role, password, assigned_courses, is_blocked)
    VALUES (v_admin_uid, 'Administrador', 'raul20centavos@gmail.com', '', 'admin', '(encriptada)', '[]'::jsonb, false)
    ON CONFLICT (id) DO UPDATE
      SET role = 'admin',
          email = 'raul20centavos@gmail.com',
          is_blocked = false,
          password = '(encriptada)';
  END IF;
END $$;

-- 1.5. Sincronizar TODOS los usuarios existentes de public.users con su UUID real de auth.users
--      (repara cuentas creadas antes del blindaje cuyo id en public.users no coincidía con auth.uid(),
--       conservando todos sus cursos asignados, rol, progreso, tareas y chats)
DO $$
DECLARE
  rec RECORD;
  v_dup_exists BOOLEAN;
BEGIN
  FOR rec IN
    SELECT
      pu.id AS old_id,
      au.id::text AS new_id,
      pu.username,
      pu.email,
      pu.phone,
      pu.role,
      pu.assigned_courses,
      pu.is_blocked
    FROM public.users pu
    JOIN auth.users au
      ON lower(trim(COALESCE(pu.email, ''))) = lower(trim(COALESCE(au.email, '')))
    WHERE pu.id <> au.id::text
  LOOP
    -- Migrar referencias de progreso, tareas, certificados y chats al UUID real
    UPDATE public.progress SET user_id = rec.new_id WHERE user_id = rec.old_id;
    UPDATE public.quiz_results SET user_id = rec.new_id WHERE user_id = rec.old_id;
    UPDATE public.certificates SET user_id = rec.new_id WHERE user_id = rec.old_id;
    UPDATE public.lesson_feedbacks SET user_id = rec.new_id WHERE user_id = rec.old_id;
    UPDATE public.homework_submissions SET user_id = rec.new_id WHERE user_id = rec.old_id;
    UPDATE public.chat_messages SET sender_id = rec.new_id WHERE sender_id = rec.old_id;
    UPDATE public.chat_messages SET receiver_id = rec.new_id WHERE receiver_id = rec.old_id;

    SELECT EXISTS (SELECT 1 FROM public.users WHERE id = rec.new_id) INTO v_dup_exists;

    IF v_dup_exists THEN
      -- Si ya existía fila con el UUID real (vacía), fusionar cursos asignados y rol desde la fila antigua
      UPDATE public.users
      SET
        assigned_courses = CASE
          WHEN jsonb_typeof(rec.assigned_courses) = 'array' AND jsonb_array_length(rec.assigned_courses) > 0
            THEN rec.assigned_courses
          ELSE assigned_courses
        END,
        role = CASE
          WHEN rec.role IN ('admin', 'coordinator', 'instructor') THEN rec.role
          ELSE role
        END,
        username = COALESCE(NULLIF(trim(rec.username), ''), username),
        phone = COALESCE(NULLIF(trim(rec.phone), ''), phone),
        is_blocked = COALESCE(rec.is_blocked, is_blocked, false)
      WHERE id = rec.new_id;

      DELETE FROM public.users WHERE id = rec.old_id;
    ELSE
      UPDATE public.users
      SET id = rec.new_id,
          email = lower(trim(rec.email))
      WHERE id = rec.old_id;
    END IF;
  END LOOP;
END $$;

-- Limpiar cualquier contraseña vieja que pudiera haber quedado en texto plano en public.users
UPDATE public.users SET password = '(encriptada)' WHERE password IS DISTINCT FROM '(encriptada)';

-- 2. Funciones auxiliares SECURITY DEFINER (evitan recursión RLS y protegen datos)
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT role FROM public.users
     WHERE id = auth.uid()::text
        OR lower(trim(COALESCE(email, ''))) = lower(trim(COALESCE(auth.jwt() ->> 'email', '')))
     ORDER BY (id = auth.uid()::text) DESC
     LIMIT 1),
    'anon'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.get_my_role() IN ('admin', 'coordinator', 'instructor');
$$;

-- Función segura para resolver correo al iniciar sesión con nombre de usuario o teléfono
-- (Devuelve SOLO 1 coincidencia mínima sin exponer el padrón de alumnos a anónimos)
CREATE OR REPLACE FUNCTION public.resolve_login_email(p_identifier TEXT)
RETURNS TABLE(email TEXT, is_blocked BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean TEXT := lower(trim(COALESCE(p_identifier, '')));
BEGIN
  IF v_clean = '' THEN
    RETURN;
  END IF;

  IF v_clean IN ('admin', 'administrador') THEN
    RETURN QUERY
      SELECT u.email, COALESCE(u.is_blocked, false)
      FROM public.users u
      WHERE lower(u.email) = 'raul20centavos@gmail.com'
      LIMIT 1;
    RETURN;
  END IF;

  RETURN QUERY
    SELECT u.email, COALESCE(u.is_blocked, false)
    FROM public.users u
    WHERE lower(trim(COALESCE(u.email, ''))) = v_clean
       OR lower(replace(trim(COALESCE(u.username, '')), ' ', '')) = replace(v_clean, ' ', '')
       OR split_part(lower(trim(COALESCE(u.email, ''))), '@', 1) = v_clean
       OR trim(COALESCE(u.phone, '')) = trim(COALESCE(p_identifier, ''))
    LIMIT 1;
END $$;

GRANT EXECUTE ON FUNCTION public.resolve_login_email(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated;

-- Función segura para validar duplicados y generar matrícula consecutiva única al registrarse
-- (No expone datos de otros alumnos a visitantes anónimos)
CREATE OR REPLACE FUNCTION public.prepare_student_registration(
  p_email TEXT,
  p_phone TEXT,
  p_birth_date TEXT
)
RETURNS TABLE(email_exists BOOLEAN, phone_exists BOOLEAN, next_matricula TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email TEXT := lower(trim(COALESCE(p_email, '')));
  v_phone TEXT := trim(COALESCE(p_phone, ''));
  v_email_dup BOOLEAN := false;
  v_phone_dup BOOLEAN := false;
  v_max_seq INT := 0;
  v_reg_part TEXT;
  v_birth_part TEXT := '000000';
  v_parts TEXT[];
BEGIN
  IF v_email <> '' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.users WHERE lower(trim(COALESCE(email, ''))) = v_email
    ) INTO v_email_dup;
  END IF;

  IF v_phone <> '' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.users WHERE trim(COALESCE(phone, '')) = v_phone
    ) INTO v_phone_dup;
  END IF;

  SELECT GREATEST(
    COUNT(*)::INT,
    COALESCE(MAX(CASE WHEN trim(COALESCE(matricula, '')) ~ '^[0-9]{16}$' THEN right(trim(matricula), 4)::INT ELSE 0 END), 0)
  )
  INTO v_max_seq
  FROM public.users;

  v_reg_part := to_char(NOW() AT TIME ZONE 'America/Mexico_City', 'DDMMYY');

  IF trim(COALESCE(p_birth_date, '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN
    v_parts := string_to_array(left(trim(p_birth_date), 10), '-');
    v_birth_part := v_parts[3] || v_parts[2] || right(v_parts[1], 2);
  END IF;

  RETURN QUERY
    SELECT v_email_dup, v_phone_dup, (v_reg_part || v_birth_part || lpad((v_max_seq + 1)::TEXT, 4, '0'));
END $$;

GRANT EXECUTE ON FUNCTION public.prepare_student_registration(TEXT, TEXT, TEXT) TO anon, authenticated;

-- 3. Limpiar políticas permisivas anteriores en todas las tablas
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'users', 'courses', 'progress', 'quiz_results', 'certificates',
        'lesson_feedbacks', 'homework_submissions', 'chat_messages',
        'announcements', 'live_sessions'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END $$;

-- 4. Habilitar RLS en todas las tablas
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_feedbacks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_sessions ENABLE ROW LEVEL SECURITY;

-- ===================== TABLA: public.users =====================
-- Lectura: propio perfil (por UUID o correo autenticado), staff completo, o perfiles de instructores/admins (para el chat del alumno)
CREATE POLICY "users_select_secure" ON public.users
  FOR SELECT TO authenticated
  USING (
    auth.uid()::text = id
    OR lower(trim(COALESCE(email, ''))) = lower(trim(COALESCE(auth.jwt() ->> 'email', '')))
    OR public.is_staff()
    OR role IN ('instructor', 'admin')
  );

-- Registro propio: SOLO puede crearse a sí mismo con rol 'student' y sin bloqueo
CREATE POLICY "users_insert_self_student" ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid()::text = id
    AND role = 'student'
    AND COALESCE(is_blocked, false) = false
  );

-- Alta desde Panel Escolar: Admin puede dar de alta cualquier rol; Coordinador puede dar de alta alumnos e instructores
CREATE POLICY "users_insert_admin_coord" ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'coordinator' AND role IN ('student', 'instructor'))
  );

-- Actualización: Admin puede todo; Coordinador puede editar alumnos/instructores sin volverlos admin;
-- Instructor puede asignar cursos a alumnos; Alumno NO puede cambiar su rol ni desbloquearse.
CREATE POLICY "users_update_admin" ON public.users
  FOR UPDATE TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');

CREATE POLICY "users_update_coordinator" ON public.users
  FOR UPDATE TO authenticated
  USING (public.get_my_role() = 'coordinator' AND role IN ('student', 'instructor'))
  WITH CHECK (public.get_my_role() = 'coordinator' AND role IN ('student', 'instructor'));

CREATE POLICY "users_update_instructor_students" ON public.users
  FOR UPDATE TO authenticated
  USING (public.get_my_role() = 'instructor' AND role = 'student')
  WITH CHECK (public.get_my_role() = 'instructor' AND role = 'student');

CREATE POLICY "users_delete_admin" ON public.users
  FOR DELETE TO authenticated
  USING (public.get_my_role() = 'admin');

-- ===================== TABLA: public.courses =====================
CREATE POLICY "courses_select_auth" ON public.courses
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "courses_write_staff" ON public.courses
  FOR ALL TO authenticated
  USING (public.get_my_role() IN ('admin', 'instructor'))
  WITH CHECK (public.get_my_role() IN ('admin', 'instructor'));

-- ===================== TABLA: public.progress =====================
CREATE POLICY "progress_select_secure" ON public.progress
  FOR SELECT TO authenticated
  USING (auth.uid()::text = user_id OR public.is_staff());

CREATE POLICY "progress_upsert_own" ON public.progress
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'coordinator'));

CREATE POLICY "progress_update_own" ON public.progress
  FOR UPDATE TO authenticated
  USING (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'coordinator'))
  WITH CHECK (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'coordinator'));

CREATE POLICY "progress_delete_admin_coord" ON public.progress
  FOR DELETE TO authenticated
  USING (public.get_my_role() IN ('admin', 'coordinator'));

-- ===================== TABLA: public.quiz_results =====================
CREATE POLICY "quiz_select_secure" ON public.quiz_results
  FOR SELECT TO authenticated
  USING (auth.uid()::text = user_id OR public.is_staff());

CREATE POLICY "quiz_insert_own" ON public.quiz_results
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'coordinator'));

CREATE POLICY "quiz_update_own" ON public.quiz_results
  FOR UPDATE TO authenticated
  USING (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'coordinator'))
  WITH CHECK (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'coordinator'));

CREATE POLICY "quiz_delete_admin_coord" ON public.quiz_results
  FOR DELETE TO authenticated
  USING (public.get_my_role() IN ('admin', 'coordinator'));

-- ===================== TABLA: public.certificates =====================
CREATE POLICY "certs_select_secure" ON public.certificates
  FOR SELECT TO authenticated
  USING (auth.uid()::text = user_id OR public.is_staff());

CREATE POLICY "certs_insert_own_or_staff" ON public.certificates
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid()::text = user_id OR public.get_my_role() IN ('admin', 'instructor'));

CREATE POLICY "certs_delete_admin_coord" ON public.certificates
  FOR DELETE TO authenticated
  USING (public.get_my_role() IN ('admin', 'coordinator'));

-- ===================== TABLA: public.lesson_feedbacks =====================
CREATE POLICY "feedbacks_select_secure" ON public.lesson_feedbacks
  FOR SELECT TO authenticated
  USING (auth.uid()::text = user_id OR public.is_staff());

CREATE POLICY "feedbacks_insert_own" ON public.lesson_feedbacks
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid()::text = user_id);

CREATE POLICY "feedbacks_update_staff" ON public.lesson_feedbacks
  FOR UPDATE TO authenticated
  USING (public.get_my_role() IN ('admin', 'instructor'))
  WITH CHECK (public.get_my_role() IN ('admin', 'instructor'));

CREATE POLICY "feedbacks_delete_admin_coord" ON public.lesson_feedbacks
  FOR DELETE TO authenticated
  USING (public.get_my_role() IN ('admin', 'coordinator'));

-- ===================== TABLA: public.homework_submissions =====================
CREATE POLICY "hw_select_secure" ON public.homework_submissions
  FOR SELECT TO authenticated
  USING (auth.uid()::text = user_id OR public.is_staff());

-- El estudiante solo puede subir tareas en estado 'submitted' y sin calificación propia
CREATE POLICY "hw_insert_student_ungraded" ON public.homework_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid()::text = user_id
    AND status = 'submitted'
    AND COALESCE(grade, '') = ''
  );

-- El estudiante solo puede actualizar su entrega si NO está calificada y sin ponerse calificación
CREATE POLICY "hw_update_student_ungraded" ON public.homework_submissions
  FOR UPDATE TO authenticated
  USING (auth.uid()::text = user_id AND status <> 'graded')
  WITH CHECK (
    auth.uid()::text = user_id
    AND status = 'submitted'
    AND COALESCE(grade, '') = ''
  );

-- Solo Instructores y Admins pueden calificar o pedir corrección
CREATE POLICY "hw_update_staff_grade" ON public.homework_submissions
  FOR UPDATE TO authenticated
  USING (public.get_my_role() IN ('admin', 'instructor'))
  WITH CHECK (public.get_my_role() IN ('admin', 'instructor'));

CREATE POLICY "hw_delete_admin_coord" ON public.homework_submissions
  FOR DELETE TO authenticated
  USING (public.get_my_role() IN ('admin', 'coordinator'));

-- ===================== TABLA: public.chat_messages =====================
CREATE POLICY "chat_select_participants" ON public.chat_messages
  FOR SELECT TO authenticated
  USING (
    auth.uid()::text = sender_id
    OR auth.uid()::text = receiver_id
    OR public.get_my_role() = 'admin'
  );

CREATE POLICY "chat_insert_sender_only" ON public.chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid()::text = sender_id);

CREATE POLICY "chat_update_receiver_read" ON public.chat_messages
  FOR UPDATE TO authenticated
  USING (auth.uid()::text = receiver_id OR public.get_my_role() = 'admin')
  WITH CHECK (auth.uid()::text = receiver_id OR public.get_my_role() = 'admin');

CREATE POLICY "chat_delete_admin_coord" ON public.chat_messages
  FOR DELETE TO authenticated
  USING (public.get_my_role() IN ('admin', 'coordinator'));

-- ===================== TABLAS: announcements y live_sessions =====================
CREATE POLICY "announcements_select_auth" ON public.announcements
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "announcements_write_staff" ON public.announcements
  FOR ALL TO authenticated
  USING (public.is_staff())
  WITH CHECK (public.is_staff());

CREATE POLICY "live_sessions_select_auth" ON public.live_sessions
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "live_sessions_write_staff" ON public.live_sessions
  FOR ALL TO authenticated
  USING (public.is_staff())
  WITH CHECK (public.is_staff());

-- ===================== TABLA: public.push_subscriptions =====================
-- Protege los endpoints de notificaciones push: cada usuario solo gestiona sus propios dispositivos
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'push_subscriptions'
  ) THEN
    FOR pol IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'push_subscriptions'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.push_subscriptions', pol.policyname);
    END LOOP;

    EXECUTE 'ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY';

    EXECUTE 'CREATE POLICY "push_select_own_or_admin" ON public.push_subscriptions
      FOR SELECT TO authenticated
      USING (auth.uid()::text = user_id OR public.get_my_role() = ''admin'')';

    EXECUTE 'CREATE POLICY "push_insert_own" ON public.push_subscriptions
      FOR INSERT TO authenticated
      WITH CHECK (auth.uid()::text = user_id)';

    EXECUTE 'CREATE POLICY "push_update_own" ON public.push_subscriptions
      FOR UPDATE TO authenticated
      USING (auth.uid()::text = user_id OR public.get_my_role() = ''admin'')
      WITH CHECK (auth.uid()::text = user_id OR public.get_my_role() = ''admin'')';

    EXECUTE 'CREATE POLICY "push_delete_own_or_admin" ON public.push_subscriptions
      FOR DELETE TO authenticated
      USING (auth.uid()::text = user_id OR public.get_my_role() = ''admin'')';
  END IF;
END $$;
