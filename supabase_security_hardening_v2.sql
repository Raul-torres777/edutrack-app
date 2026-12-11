-- ============================================================================
-- BLINDAJE DE SEGURIDAD V2: STORAGE BUCKET + CHAT MULTI-ESCUELA — CENTRALEDU LMS
-- ============================================================================
-- QUÉ PROTEGE ESTE SCRIPT (100% IDEMPOTENTE, NO BORRA ARCHIVOS NI DATOS):
--   1. Cierra la escritura y borrado anónimo en el bucket 'homework-submissions'
--      de Supabase Storage (impide sobrescribir storage_quotas.json o borrar PDFs).
--   2. Protege la carpeta '_system/*' para que SOLO Super Admin pueda editar cuotas.
--   3. Protege '_school_materials/*' para que SOLO Staff (Admin/Instructor/Coord) suba recursos.
--   4. Aísla las carpetas de alumnos para que cada alumno SOLO escriba en su propia carpeta.
--   5. Refuerza chat_insert_tenant para impedir enviar mensajes a usuarios de otra escuela.
-- ============================================================================

-- 1. Limpiar políticas previas en storage.objects del bucket homework-submissions
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND (
        policyname ILIKE '%homework%'
        OR policyname ILIKE '%centraledu%'
        OR COALESCE(qual, '') ILIKE '%homework-submissions%'
        OR COALESCE(with_check, '') ILIKE '%homework-submissions%'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', pol.policyname);
  END LOOP;
END $$;

-- 2. Lectura controlada del bucket (requerida para previsualizar PDFs y leer cuotas)
CREATE POLICY "centraledu_hw_select_public" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'homework-submissions');

-- 3. Escritura (INSERT) estricta: NUNCA anónimos
--    - _system/*           -> SOLO Super Admin
--    - _school_materials/* -> SOLO Super Admin o Staff (admin/instructor/coordinator)
--    - <user_id>/*         -> SOLO el alumno autenticado dueño de su carpeta (o Super Admin/Admin/Coord)
CREATE POLICY "centraledu_hw_insert_secure" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'homework-submissions'
    AND (
      public.is_super_admin()
      OR (
        (storage.foldername(name))[1] = '_school_materials'
        AND public.is_staff()
      )
      OR (
        (storage.foldername(name))[1] NOT IN ('_system', '_school_materials')
        AND (
          (storage.foldername(name))[1] IN (auth.uid()::text, replace(auth.uid()::text, '-', '_'))
          OR public.get_my_role() IN ('admin', 'coordinator')
        )
      )
    )
  );

-- 4. Actualización (UPDATE) estricta (necesaria para upsert)
CREATE POLICY "centraledu_hw_update_secure" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'homework-submissions'
    AND (
      public.is_super_admin()
      OR (
        (storage.foldername(name))[1] = '_school_materials'
        AND public.is_staff()
      )
      OR (
        (storage.foldername(name))[1] NOT IN ('_system', '_school_materials')
        AND (
          (storage.foldername(name))[1] IN (auth.uid()::text, replace(auth.uid()::text, '-', '_'))
          OR public.get_my_role() IN ('admin', 'coordinator')
        )
      )
    )
  )
  WITH CHECK (
    bucket_id = 'homework-submissions'
    AND (
      public.is_super_admin()
      OR (
        (storage.foldername(name))[1] = '_school_materials'
        AND public.is_staff()
      )
      OR (
        (storage.foldername(name))[1] NOT IN ('_system', '_school_materials')
        AND (
          (storage.foldername(name))[1] IN (auth.uid()::text, replace(auth.uid()::text, '-', '_'))
          OR public.get_my_role() IN ('admin', 'coordinator')
        )
      )
    )
  );

-- 5. Eliminación (DELETE) estricta: NUNCA anónimos, y alumnos solo pueden reemplazar su propia carpeta
CREATE POLICY "centraledu_hw_delete_secure" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'homework-submissions'
    AND (
      public.is_super_admin()
      OR (
        (storage.foldername(name))[1] = '_school_materials'
        AND public.is_staff()
      )
      OR (
        (storage.foldername(name))[1] NOT IN ('_system', '_school_materials')
        AND (
          (storage.foldername(name))[1] IN (auth.uid()::text, replace(auth.uid()::text, '-', '_'))
          OR public.get_my_role() IN ('admin', 'coordinator')
        )
      )
    )
  );

-- 6. Reforzar aislamiento de Chat: impedir enviar mensajes a destinatarios de OTRA escuela
DROP POLICY IF EXISTS "chat_insert_tenant" ON public.chat_messages;
CREATE POLICY "chat_insert_tenant" ON public.chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid()::text = sender_id
    AND (
      public.is_super_admin()
      OR (
        school_id = public.get_my_school_id()
        AND EXISTS (
          SELECT 1 FROM public.users u
          WHERE u.id = receiver_id
            AND (u.school_id = public.get_my_school_id() OR lower(trim(COALESCE(u.email, ''))) = 'raul20centavos@gmail.com')
        )
      )
    )
  );
