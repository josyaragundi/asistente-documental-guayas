-- Trabajos OCR por página. Permite reanudar documentos sin mantener una
-- petición HTTP abierta mientras el proveedor OCR procesa la imagen.
CREATE TABLE IF NOT EXISTS public.ocr_page_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_id uuid NOT NULL,
  source text NOT NULL,
  page_number integer NOT NULL CHECK (page_number > 0),
  image_key text NOT NULL,
  image_base64 text,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','completed','failed')),
  text text,
  error text,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, source, page_number)
);

CREATE INDEX IF NOT EXISTS ocr_page_jobs_owner_status_idx
  ON public.ocr_page_jobs (owner_id, status, updated_at);

ALTER TABLE public.ocr_page_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ocr_page_jobs_admin_access ON public.ocr_page_jobs;
CREATE POLICY ocr_page_jobs_admin_access
  ON public.ocr_page_jobs FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.app_admins a WHERE a.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.app_admins a WHERE a.user_id = auth.uid()));
