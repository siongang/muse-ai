import landing from "./worker.mjs";

const encode = new TextEncoder();
export default {
  async fetch(request, env) {
    const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
    const url = new URL(request.url);
    if (url.protocol !== "https:" && url.hostname !== "127.0.0.1") {
      url.protocol = "https:";
      return Response.redirect(url.toString(), 308);
    }
    headers["Strict-Transport-Security"] = "max-age=86400";
    if (env.PUBLIC_LANDING !== "1") {
      if (!env.TESTER_PASSWORD) return new Response(null, { status: 503, headers });

      const expected = encode.encode("Basic " + btoa("tester:" + env.TESTER_PASSWORD));
      const supplied = encode.encode(request.headers.get("Authorization") || "");
      if (supplied.length !== expected.length || !crypto.subtle.timingSafeEqual(supplied, expected)) {
        return new Response(null, {
          status: 401,
          headers: { ...headers, "WWW-Authenticate": 'Basic realm="Private piano beta"' },
        });
      }
    } else if (request.method === "POST" && url.pathname === "/api/beta-requests") {
      if (!env.SIGNUP_LIMIT) return new Response(null, { status: 503, headers });
      const { success } = await env.SIGNUP_LIMIT.limit({
        key: request.headers.get("CF-Connecting-IP") || "unknown",
      });
      if (!success) return new Response(null, { status: 429, headers: { ...headers, "Retry-After": "60" } });
    }

    const clean = new Request(request);
    clean.headers.delete("Authorization");
    clean.headers.delete("Cookie");
    const response = await landing.fetch(clean, env);
    const result = await withVideoRange(clean, response);
    for (const [key, value] of Object.entries(headers)) result.headers.set(key, value);
    return result;
  },
};

// Safari probes the video with a short range. The assets binding can return
// the entire 6 MB clip even when the client requested only a few bytes.
async function withVideoRange(request, response) {
  const range = request.headers.get("Range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (request.method !== "GET" || new URL(request.url).pathname !== "/ballade.mp4" ||
      response.status !== 200 || !range || (!range[1] && !range[2]) || request.headers.has("If-Range")) {
    return new Response(response.body, response);
  }
  const clip = await response.blob();
  const start = range[1] ? Number(range[1]) : Math.max(0, clip.size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), clip.size - 1) : clip.size - 1;
  if (start > end) {
    return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + clip.size } });
  }
  const headers = new Headers(response.headers);
  headers.set("Content-Range", `bytes ${start}-${end}/${clip.size}`);
  headers.set("Content-Length", String(end - start + 1));
  headers.set("Accept-Ranges", "bytes");
  return new Response(clip.slice(start, end + 1), { status: 206, headers });
}
