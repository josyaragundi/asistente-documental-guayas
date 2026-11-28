/**
 * WhatsApp Cloud API webhook.
 *
 * Required server secrets:
 * - META_VERIFY_TOKEN: random value configured in Meta webhook verification.
 * - META_ACCESS_TOKEN: Meta permanent/system-user token.
 * - META_PHONE_NUMBER_ID: WhatsApp phone number ID.
 * - META_RAG_ACCESS_TOKEN: private internal token shared with ask (not a user token).
 * - RAG_FUNCTIONS_URL: deployed InsForge functions host, e.g. https://...function2.insforge.app
 */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8" },
});

const text = (body: string, status = 200) => new Response(body, {
  status,
  headers: { "Content-Type": "text/plain; charset=utf-8" },
});

function env(name: string): string {
  return Deno.env.get(name)?.trim() ?? "";
}

function extractIncomingText(payload: any): { from: string; body: string } | null {
  const change = payload?.entry?.[0]?.changes?.[0]?.value;
  const message = change?.messages?.[0];
  if (!message || message.type !== "text") return null;
  const from = typeof message.from === "string" ? message.from : "";
  const body = typeof message.text?.body === "string" ? message.text.body.trim() : "";
  return from && body ? { from, body } : null;
}

async function askRag(question: string): Promise<string> {
  const functionsUrl = env("RAG_FUNCTIONS_URL").replace(/\/$/u, "");
  const accessToken = env("META_RAG_ACCESS_TOKEN");
  if (!functionsUrl || !accessToken) throw new Error("RAG_FUNCTIONS_URL or META_RAG_ACCESS_TOKEN is not configured");

  const response = await fetch(`${functionsUrl}/ask`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ question }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result?.detail ?? result?.error ?? `RAG ask failed (${response.status})`);
  return typeof result?.answer === "string" && result.answer.trim()
    ? result.answer.trim()
    : "No se encontró una respuesta documental para esta consulta.";
}

async function sendWhatsAppMessage(to: string, body: string): Promise<void> {
  const accessToken = env("META_ACCESS_TOKEN");
  const phoneNumberId = env("META_PHONE_NUMBER_ID");
  if (!accessToken || !phoneNumberId) throw new Error("META_ACCESS_TOKEN or META_PHONE_NUMBER_ID is not configured");

  const graphVersion = env("META_GRAPH_API_VERSION") || "v23.0";
  const response = await fetch(`https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: false, body: body.slice(0, 4096) },
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Meta send failed (${response.status}): ${detail.slice(0, 500)}`);
  }
}

async function verifySignature(req: Request, body: string): Promise<boolean> {
  const secret = env("META_APP_SECRET");
  const signature = req.headers.get("X-Hub-Signature-256") || "";
  if (!secret || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  const expected = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
  return signature.toLowerCase() === `sha256=${expected}`;
}

export default async function metaWebhook(req: Request): Promise<Response> {
  if (req.method === "GET") {
    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode === "subscribe" && token && token === env("META_VERIFY_TOKEN") && challenge) return text(challenge);
    return text("Webhook verification failed", 403);
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const rawBody = await req.text();
    if (rawBody.length > 1_000_000) return json({ error: "Payload too large" }, 413);
    if (!(await verifySignature(req, rawBody))) return json({ error: "Invalid webhook signature" }, 401);
    const payload = JSON.parse(rawBody);
    const incoming = extractIncomingText(payload);
    // Meta sends status updates and non-text messages; acknowledge them without processing.
    if (!incoming) return json({ ok: true, ignored: true });

    const answer = await askRag(incoming.body);
    await sendWhatsAppMessage(incoming.from, answer);
    return json({ ok: true });
  } catch (error) {
    console.error("Meta webhook failed:", error);
    return json({ error: "Webhook processing failed" }, 500);
  }
}
