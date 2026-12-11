const SUPABASE_FUNCTION = "https://jjsxfmuzehihigrhfdsy.supabase.co/functions/v1/ocr-page";

export async function onRequest(context: any) {
  const request = context.request as Request;
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  const headers = new Headers();
  const authorization = request.headers.get("Authorization");
  if (!authorization) {
    return new Response(JSON.stringify({ error: "Authentication required", detail: "No se recibió la sesión del usuario." }), {
      status: 401,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
  headers.set("Authorization", authorization);
  const publicKey = context.env.VITE_SUPABASE_ANON_KEY || context.env.SUPABASE_ANON_KEY || request.headers.get("apikey");
  if (publicKey) headers.set("apikey", publicKey);
  const contentType = request.headers.get("Content-Type");
  if (contentType) headers.set("Content-Type", contentType);
  try {
    const upstream = await fetch(SUPABASE_FUNCTION, {
      method: request.method,
      headers,
      body: request.method === "GET" ? undefined : await request.arrayBuffer(),
    });
    const responseHeaders = new Headers({
      "Content-Type": upstream.headers.get("Content-Type") || "application/json",
      "Cache-Control": "no-store",
    });
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch (error) {
    return new Response(JSON.stringify({ error: "OCR upstream unavailable", detail: error instanceof Error ? error.message : "Upstream request failed" }), {
      status: 502,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
}
