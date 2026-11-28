-- Contrato final de búsqueda RAG para embeddings BGE-M3 de 1024 dimensiones.
DROP FUNCTION IF EXISTS public.match_documents(vector, integer, double precision);
DROP FUNCTION IF EXISTS public.match_documents(vector, integer, double precision, text);

CREATE FUNCTION public.match_documents(
  query_embedding vector(1024),
  match_count integer DEFAULT 5,
  match_threshold double precision DEFAULT 0.0,
  source_filter text DEFAULT NULL
)
RETURNS TABLE(
  id uuid,
  content text,
  source text,
  similarity double precision,
  page_start integer,
  page_end integer,
  chunk_index integer
)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $$
  SELECT d.id, d.content, d.source,
    1 - (d.embedding <=> query_embedding) AS similarity,
    d.page_start, d.page_end, d.chunk_index
  FROM public.documents d
  WHERE (source_filter IS NULL OR d.source = source_filter)
    AND 1 - (d.embedding <=> query_embedding) >= match_threshold
  ORDER BY d.embedding <=> query_embedding
  LIMIT LEAST(GREATEST(match_count, 1), 10);
$$;

GRANT EXECUTE ON FUNCTION public.match_documents(vector, integer, double precision, text) TO authenticated;
