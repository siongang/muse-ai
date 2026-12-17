const MAX_BODY_BYTES = 2048;
const BETA_REQUEST_PATH = "/api/beta-requests";
const LOCAL_PART_ATOM = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function error(status, detail) {
  return Response.json({ detail }, { status, headers: { "Cache-Control": "no-store" } });
}

function methodNotAllowed(allow) {
  return new Response(null, { status: 405, headers: { Allow: allow, "Cache-Control": "no-store" } });
}

async function readBody(request) {
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_BODY_BYTES);
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.byteLength > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(value, length);
      length += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length));
}

function parseEmail(payload) {
  if (payload === null || typeof payload !== "object" ||
      Object.keys(payload).length !== 1 || typeof payload.email !== "string") {
    return null;
  }

  const email = payload.email.trim().toLowerCase();
  if (email.length > 254) return null;
  const [local, domain, additional] = email.split("@");
  if (!local || local.length > 64 || !domain || additional !== undefined) return null;
  if (!local.split(".").every((atom) => LOCAL_PART_ATOM.test(atom))) return null;

  const labels = domain.split(".");
  if (labels.length < 2 || !/[a-z]/.test(labels.at(-1)) ||
      !labels.every((label) => DOMAIN_LABEL.test(label))) {
    return null;
  }
  return email;
}

async function submitBetaRequest(request, env, url) {
  if (env.BETA_REQUESTS !== "1") return error(404, "Not Found");
  if (request.method !== "POST") return methodNotAllowed("POST");
  if (request.headers.get("Origin") !== url.origin) return error(403, "Forbidden");

  const contentType = request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json" || request.body === null) {
    return error(422, "Invalid email request");
  }
  if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) {
    return error(413, "Request too large");
  }

  let email;
  try {
    const body = await readBody(request);
    if (body === null) return error(413, "Request too large");
    email = parseEmail(JSON.parse(body));
  } catch {
    return error(422, "Invalid email request");
  }
  if (email === null) return error(422, "Invalid email request");

  try {
    await env.DB.prepare("INSERT INTO beta_requests (email) VALUES (?) ON CONFLICT(email) DO NOTHING")
      .bind(email).run();
  } catch {
    return error(503, "Could not save request");
  }
  return new Response(null, { status: 202, headers: { "Cache-Control": "no-store" } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === BETA_REQUEST_PATH) return submitBetaRequest(request, env, url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return error(404, "Not Found");
    if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
    return env.ASSETS.fetch(request);
  },
};
