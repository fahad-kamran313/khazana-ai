-- Migration 003: chat history belongs to a signed-in user. Run after 002.
BEGIN;

ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS user_id TEXT;

DROP INDEX IF EXISTS public.chat_messages_session_idx;
CREATE INDEX chat_messages_session_idx
    ON public.chat_messages (user_id, session_id, site_id, created_at, id);

COMMIT;
