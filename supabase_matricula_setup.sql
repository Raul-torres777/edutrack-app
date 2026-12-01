-- Agregar columnas de matrícula única y fecha de nacimiento a public.users
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS matricula TEXT,
  ADD COLUMN IF NOT EXISTS birth_date TEXT;

-- Asignar matrícula a TODOS los usuarios existentes (sin importar su rol: estudiante, instructor, coordinador o admin)
-- Formato: DDMMAA (registro) + DDMMAA (nacimiento, o 000000 si no tiene) + 0001 (consecutivo)
WITH numbered AS (
  SELECT id,
         TO_CHAR(COALESCE(registered_at::timestamptz, NOW()), 'DDMMYY') ||
         COALESCE(TO_CHAR(NULLIF(birth_date, '')::date, 'DDMMYY'), '000000') ||
         LPAD(ROW_NUMBER() OVER (ORDER BY registered_at ASC NULLS LAST, id ASC)::text, 4, '0') AS gen_mat
  FROM public.users
  WHERE matricula IS NULL OR matricula = '' OR matricula LIKE 'CE-%'
)
UPDATE public.users u
SET matricula = n.gen_mat
FROM numbered n
WHERE u.id = n.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_matricula_unique
  ON public.users (matricula)
  WHERE matricula IS NOT NULL AND matricula <> '';

NOTIFY pgrst, 'reload schema';
