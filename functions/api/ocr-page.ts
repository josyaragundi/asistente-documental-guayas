const SUPABASE_FUNCTION = "https://jjsxfmuzehihigrhfdsy.supabase.co/functions/v1/ocr-page";

export async function onRequest(context: any) {
  const request = context.request as Request;
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  const headers = new Headers();
  const authorization = request.headers.get("Authorization");
  if (authorization) headers.set("Authorization", authorization);
  headers.set("apikey", context.env.VITE_SUPABASE_ANON_KEY || "");
  headers.set("Content-Type", request.headers.get("Content-Type") || "application/json");
  const upstream = await fetch(SUPABASE_FUNCTION, { method: request.method, headers, body: request.method === "GET" ? undefined : await request.arrayBuffer() });
  return new Response(upstream.body, { status: upstream.status, headers: { "Content-Type": upstream.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" } });
}
