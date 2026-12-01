-- Agregar columna de matrícula única a la tabla de usuarios
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS matricula TEXT;

-- Asignar matrícula automática a estudiantes existentes que aún no tienen una
WITH numbered AS (
  SELECT id,
         'CE-' || EXTRACT(YEAR FROM COALESCE(registered_at::timestamptz, NOW()))::int::text || '-' ||
         LPAD(ROW_NUMBER() OVER (ORDER BY registered_at ASC NULLS LAST, id ASC)::text, 4, '0') AS gen_mat
  FROM public.users
  WHERE (matricula IS NULL OR matricula = '')
    AND role = 'student'
)
UPDATE public.users u
SET matricula = n.gen_mat
FROM numbered n
WHERE u.id = n.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_matricula_unique
  ON public.users (matricula)
  WHERE matricula IS NOT NULL AND matricula <> '';

NOTIFY pgrst, 'reload schema';
