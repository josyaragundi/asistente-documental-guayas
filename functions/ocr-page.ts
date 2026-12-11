import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = (req: Request) => ({ "Access-Control-Allow-Origin": ["https://asistente-documental-guayas.pages.dev", "http://localhost:5174"].includes(req.headers.get("Origin") ?? "") ? req.headers.get("Origin")! : "https://asistente-documental-guayas.pages.dev", "Vary": "Origin", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Content-Type": "application/json; charset=utf-8" });
const response = (body: unknown, status = 200, req?: Request) => new Response(JSON.stringify(body), { status, headers: cors(req ?? new Request("https://localhost")) });

export default async function ocrPage(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405, req);
  const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const baseUrl = Deno.env.get("SUPABASE_URL");
  if (!token || !baseUrl) return response({ error: "Authentication is required" }, 401, req);
  const ocrApiKey = Deno.env.get("OCR_SPACE_API_KEY")?.trim();
  if (!ocrApiKey) return response({ error: "OCR service is not configured" }, 503, req);
  const client = createClient(baseUrl!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: auth } = await client.auth.getUser();
  if (!auth?.user?.id) return response({ error: "Authentication required" }, 401, req);
  let form: FormData;
  try { form = await req.formData(); } catch { return response({ error: "Invalid multipart form" }, 400, req); }
  const file = form.get("file");
  if (!(file instanceof File)) return response({ error: "page.jpg is required" }, 400, req);
  if (file.type !== "image/jpeg") return response({ error: "page.jpg must be a JPEG" }, 415, req);
  if (file.size > 1_000_000) return response({ error: "page.jpg must be smaller than 1 MB" }, 413, req);
  const upstream = new FormData();
  upstream.append("file", file, file.name || "page.jpg");
  upstream.append("apikey", ocrApiKey);
  upstream.append("language", "spa");
  upstream.append("OCREngine", "2");
  upstream.append("isOverlayRequired", "false");
  upstream.append("isCreateSearchablePdf", "false");
  const controller = new AbortController();
  // La cola gratuita de OCR.space puede tardar más con páginas escaneadas,
  // tablas o documentos rotados. El cliente espera 58 s; dejamos margen para
  // que la función devuelva una respuesta JSON en vez de cortar prematuramente.
  const timer = setTimeout(() => controller.abort("OCR timeout"), 55_000);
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
}
