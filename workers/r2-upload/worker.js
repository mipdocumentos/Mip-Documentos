/**
 * MIP Documentos — Cloudflare Worker para upload/download no R2
 *
 * Endpoints:
 *   PUT  /{key}   — upload (requer Authorization: Bearer <UPLOAD_SECRET>)
 *   GET  /{key}   — download (público, se o objecto existir)
 *   DELETE /{key} — apagar (requer Authorization: Bearer <UPLOAD_SECRET>)
 *   OPTIONS /*    — CORS preflight
 *
 * Secrets (definir com: npx wrangler secret put UPLOAD_SECRET):
 *   UPLOAD_SECRET — string longa partilhada com config.js (R2_UPLOAD_SECRET)
 *
 * Opcional:
 *   SUPABASE_URL + SUPABASE_ANON_KEY — se quiser validar o JWT do utilizador
 *   (além do secret). Por agora o secret basta para a equipa interna.
 */

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB (igual ao limite do frontend)

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Supabase-Token, X-Filename",
    "Access-Control-Max-Age": "86400",
  };
}

function json(status, body, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}

function authorized(request, env) {
  const secret = env.UPLOAD_SECRET;
  if (!secret) return false;
  const h = request.headers.get("Authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return !!(m && m[1] === secret);
}

function sanitizeKey(raw) {
  // só path relativo simples, sem ".."
  let key = decodeURIComponent(String(raw || "").replace(/^\/+/, ""));
  key = key.replace(/\\/g, "/").replace(/\.\./g, "");
  key = key.replace(/[^a-zA-Z0-9._\-/\u00C0-\u024F]+/g, "_");
  if (!key || key.length > 200) return null;
  return key;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "*";
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    // health
    if (url.pathname === "/" || url.pathname === "/health") {
      return json(200, { ok: true, service: "mip-documentos-r2" }, origin);
    }

    const key = sanitizeKey(url.pathname);
    if (!key) return json(400, { error: "chave inválida" }, origin);

    try {
      if (request.method === "GET") {
        const obj = await env.BUCKET.get(key);
        if (!obj) return json(404, { error: "não encontrado" }, origin);
        const headers = new Headers();
        obj.writeHttpMetadata(headers);
        headers.set("etag", obj.httpEtag);
        headers.set("Cache-Control", "public, max-age=31536000, immutable");
        Object.entries(corsHeaders(origin)).forEach(([k, v]) => headers.set(k, v));
        return new Response(obj.body, { headers });
      }

      if (request.method === "PUT") {
        if (!authorized(request, env)) {
          return json(401, { error: "não autorizado" }, origin);
        }
        const len = Number(request.headers.get("Content-Length") || 0);
        if (len > MAX_BYTES) {
          return json(413, { error: "ficheiro > 2 MB" }, origin);
        }
        const contentType = request.headers.get("Content-Type") || "application/octet-stream";
        await env.BUCKET.put(key, request.body, {
          httpMetadata: { contentType },
        });
        return json(200, { ok: true, key }, origin);
      }

      if (request.method === "DELETE") {
        if (!authorized(request, env)) {
          return json(401, { error: "não autorizado" }, origin);
        }
        await env.BUCKET.delete(key);
        return json(200, { ok: true, key }, origin);
      }

      return json(405, { error: "método não permitido" }, origin);
    } catch (e) {
      return json(500, { error: String(e && e.message ? e.message : e) }, origin);
    }
  },
};
