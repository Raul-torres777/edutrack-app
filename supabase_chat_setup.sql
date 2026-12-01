-- Tabla de mensajes para Chat 1 a 1 (Opción A) y Seguimiento de Dudas (Opción C)
CREATE TABLE IF NOT EXISTS public.chat_messages (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL,
  sender_name TEXT,
  sender_role TEXT,
  receiver_id TEXT NOT NULL,
  course_id TEXT,
  feedback_id TEXT,
  message TEXT NOT NULL,
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_participants
  ON public.chat_messages (sender_id, receiver_id, created_at);

CREATE INDEX IF NOT EXISTS idx_chat_messages_feedback
  ON public.chat_messages (feedback_id, created_at);

-- Políticas compatibles con el cliente de EduTrack
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all operations on chat_messages" ON public.chat_messages;
CREATE POLICY "Allow all operations on chat_messages"
  ON public.chat_messages
  FOR ALL
  USING (true)
  WITH CHECK (true);

-- Habilitar Realtime para recibir mensajes al instante
ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
