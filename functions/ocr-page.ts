import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = (req: Request) => ({ "Access-Control-Allow-Origin": ["https://asistente-documental-guayas.pages.dev", "http://localhost:5174"].includes(req.headers.get("Origin") ?? "") ? req.headers.get("Origin")! : "https://asistente-documental-guayas.pages.dev", "Vary": "Origin", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Max-Age": "86400", "Content-Type": "application/json; charset=utf-8" });
const response = (body: unknown, status = 200, req?: Request) => new Response(JSON.stringify(body), { status, headers: cors(req ?? new Request("https://localhost")) });

function toBase64(bytes: Uint8Array) {
  let value = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) value += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(value);
}

async function runOcr(job: any, client: any, ocrApiKey: string) {
  const binary = Uint8Array.from(atob(job.image_base64), (char) => char.charCodeAt(0));
  const upstream = new FormData();
  upstream.append("file", new Blob([binary], { type: "image/jpeg" }), "page.jpg");
  upstream.append("apikey", ocrApiKey);
  upstream.append("language", "spa");
  upstream.append("OCREngine", "2");
  upstream.append("isOverlayRequired", "false");
  upstream.append("isCreateSearchablePdf", "false");
  const resultResponse = await fetch("https://api.ocr.space/parse/image", { method: "POST", body: upstream });
  const result = await resultResponse.json().catch(() => ({}));
  if (!resultResponse.ok || result?.IsErroredOnProcessing) throw new Error("OCR provider failed");
  const text = (result?.ParsedResults ?? []).map((item: { ParsedText?: string }) => item.ParsedText || "").join("\n").replace(/\u0000/g, " ").trim();
  await client.from("ocr_page_jobs").update({ status: "completed", text, image_base64: null, error: null, updated_at: new Date().toISOString() }).eq("id", job.id);
}

export default async function ocrPage(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST" && req.method !== "GET") return response({ error: "Method not allowed" }, 405, req);
  const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const baseUrl = Deno.env.get("SUPABASE_URL");
  if (!token || !baseUrl) return response({ error: "Authentication is required" }, 401, req);
  const ocrApiKey = Deno.env.get("OCR_SPACE_API_KEY")?.trim();
  if (!ocrApiKey) return response({ error: "OCR service is not configured" }, 503, req);
  const client = createClient(baseUrl!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: auth } = await client.auth.getUser();
  if (!auth?.user?.id) return response({ error: "Authentication required" }, 401, req);
  if (req.method === "GET" || req.headers.get("content-type")?.includes("application/json")) {
    const jobId = req.method === "GET" ? new URL(req.url).searchParams.get("job_id") : ((await req.json().catch(() => ({}))) as any).job_id;
    if (!jobId) return response({ error: "job_id is required" }, 400, req);
    const { data: job, error } = await client.from("ocr_page_jobs").select("id,status,text,error").eq("id", jobId).eq("owner_id", auth.user.id).single();
    if (error || !job) return response({ error: "OCR job not found" }, 404, req);
    return response({ jobId: job.id, status: job.status, text: job.text || "", error: job.error || null }, 200, req);
  }
  let form: FormData;
  try { form = await req.formData(); } catch { return response({ error: "Invalid multipart form" }, 400, req); }
  const file = form.get("file");
  if (!(file instanceof File)) return response({ error: "page.jpg is required" }, 400, req);
  if (file.type !== "image/jpeg") return response({ error: "page.jpg must be a JPEG" }, 415, req);
  if (file.size > 1_000_000) return response({ error: "page.jpg must be smaller than 1 MB" }, 413, req);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const jobId = crypto.randomUUID();
  const { data: job, error: jobError } = await client.from("ocr_page_jobs").insert([{ id: jobId, owner_id: auth.user.id, document_id: crypto.randomUUID(), source: file.name || "page.jpg", page_number: 1, image_key: `${jobId}.jpg`, image_base64: toBase64(bytes), status: "queued" }]).select("id").single();
  if (jobError || !job) return response({ error: jobError?.message || "Could not create OCR job" }, 502, req);
  const process = async () => {
    await client.from("ocr_page_jobs").update({ status: "processing", attempts: 1 }).eq("id", jobId);
    const { data: queued } = await client.from("ocr_page_jobs").select("*").eq("id", jobId).single();
    try { await runOcr(queued, client, ocrApiKey); }
    catch (error) { await client.from("ocr_page_jobs").update({ status: "failed", error: error instanceof Error ? error.message : "OCR failed", image_base64: null }).eq("id", jobId); }
  };
  // Supabase Edge Runtime continúa el trabajo después de responder 202.
  (globalThis as any).EdgeRuntime?.waitUntil?.(process());
  if (!(globalThis as any).EdgeRuntime?.waitUntil) process();
  return response({ jobId, status: "queued" }, 202, req);
  /*
  try {
    const resultResponse = await fetch("https://api.ocr.space/parse/image", { method: "POST", body: upstream, signal: controller.signal });
    const result = await resultResponse.json().catch(() => ({}));
    if (!resultResponse.ok || result?.IsErroredOnProcessing) return response({ error: "OCR failed" }, 502, req);
    const text = (result?.ParsedResults ?? []).map((item: { ParsedText?: string }) => item.ParsedText || "").join("\n").replace(/\u0000/g, " ").trim();
    return response({ text }, 200, req);
  } catch (error) {
    console.error("OCR failed", error);
    return response({ error: "OCR service unavailable" }, 502, req);
  } finally {
    clearTimeout(timer);
  }
  */
}
