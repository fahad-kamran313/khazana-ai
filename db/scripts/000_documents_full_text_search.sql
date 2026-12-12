BEGIN;

ALTER TABLE public.documents
ADD COLUMN search_vector tsvector
GENERATED ALWAYS AS (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(text, ''))
) STORED;

CREATE INDEX documents_search_vector_idx
ON public.documents USING gin (search_vector);

COMMIT;