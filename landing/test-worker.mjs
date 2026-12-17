import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import worker from "./worker.mjs";

const origin = "https://landing.example.com";
const endpoint = `${origin}/api/beta-requests`;
const migration = readFileSync(new URL("./migrations/0001_requests.sql", import.meta.url), "utf8");

function post(body, headers = { Origin: origin, "Content-Type": "application/json" }) {
  return new Request(endpoint, { method: "POST", headers, body, duplex: "half" });
}

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(migration);
  const assetRequests = [];
  const env = {
    BETA_REQUESTS: "1",
    DB: {
      prepare(sql) {
        const statement = db.prepare(sql);
        return { bind: (value) => ({ run: async () => statement.run(value) }) };
      },
    },
    ASSETS: {
      fetch(request) {
        assetRequests.push(request);
        return new Response(request.method === "HEAD" ? null : "landing");
      },
    },
  };
  const rows = () => db.prepare("SELECT email, created_at FROM beta_requests").all();
  return { env, db, assetRequests, rows };
}

test("only non-API GET and HEAD requests reach the static asset binding", async (t) => {
  const { env, assetRequests } = fixture(t);
  for (const method of ["GET", "HEAD"]) {
    const request = new Request(`${origin}/styles.css`, { method });
    assert.equal((await worker.fetch(request, env)).status, 200);
    assert.equal(assetRequests.at(-1), request);
  }
  assert.equal((await worker.fetch(new Request(origin, { method: "POST" }), env)).status, 405);
  for (const path of ["/api", "/api/", "/api/projects", "/api/beta-requests/"]) {
    assert.equal((await worker.fetch(new Request(origin + path), env)).status, 404);
  }
  assert.equal((await worker.fetch(new Request(endpoint), env)).status, 405);
  assert.deepEqual(assetRequests.map((request) => request.method), ["GET", "HEAD"]);
});

test("submission is disabled by default", async (t) => {
  const { env, rows } = fixture(t);
  delete env.BETA_REQUESTS;
  const response = await worker.fetch(post('{"email":"private@example.com"}'), env);
  assert.equal(response.status, 404);
  assert.deepEqual(rows(), []);
});

test("submission requires the exact origin and offers no CORS preflight", async (t) => {
  const { env, rows } = fixture(t);
  for (const requestOrigin of [undefined, "null", "http://landing.example.com", "https://external.example.com"]) {
    const headers = { "Content-Type": "application/json" };
    if (requestOrigin !== undefined) headers.Origin = requestOrigin;
    const response = await worker.fetch(post('{"email":"private@example.com"}', headers), env);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
  }
  const preflight = new Request(endpoint, { method: "OPTIONS", headers: { Origin: "https://external.example.com" } });
  assert.equal((await worker.fetch(preflight, env)).status, 405);
  assert.deepEqual(rows(), []);
});

test("duplicates return the same empty 202 and preserve the first timestamp", async (t) => {
  const { db, env, rows } = fixture(t);
  const first = await worker.fetch(post('{"email":"  Tester+Invite@Example.com  "}'), env);
  assert.equal(rows().length, 1);
  db.exec("UPDATE beta_requests SET created_at = '2026-01-01 00:00:00'");
  const duplicate = await worker.fetch(post('{"email":"tester+invite@example.com"}'), env);
  for (const response of [first, duplicate]) {
    assert.equal(response.status, 202);
    assert.equal(response.headers.get("Location"), null);
    assert.equal(response.headers.get("Set-Cookie"), null);
    assert.equal(await response.text(), "");
  }
  assert.deepEqual([...first.headers], [...duplicate.headers]);
  const [saved] = rows();
  assert.equal(rows().length, 1);
  assert.equal(saved.email, "tester+invite@example.com");
  assert.equal(saved.created_at, "2026-01-01 00:00:00");
});

test("invalid requests return a generic 422 without saving input", async (t) => {
  const { env, rows } = fixture(t);
  const payloads = [
    "", "null", "[]", "{}", '{"email":42}', '{"email":"private@example.com"',
    '{"email":"private@example.com","name":"private name"}', '{"email":"private@example"}',
    '{"email":"private..example@example.com"}', '{"email":"private@-example.com"}',
  ];
  for (const body of payloads) {
    const response = await worker.fetch(post(body), env);
    assert.equal(response.status, 422);
    assert.deepEqual(await response.json(), { detail: "Invalid email request" });
  }
  const plainText = post('{"email":"private@example.com"}', { Origin: origin, "Content-Type": "text/plain" });
  assert.equal((await worker.fetch(plainText, env)).status, 422);
  assert.deepEqual(rows(), []);
});

test("body limit uses actual bytes even without Content-Length", async (t) => {
  const { env, rows } = fixture(t);
  const payload = '{"email":"private@example.com"}';
  const encode = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encode.encode(payload + " ".repeat(1000)));
      controller.enqueue(encode.encode(" ".repeat(1049)));
      controller.close();
    },
  });
  assert.equal((await worker.fetch(post(body), env)).status, 413);
  assert.deepEqual(rows(), []);

  const atLimit = payload.padEnd(2048);
  assert.equal((await worker.fetch(post(atLimit), env)).status, 202);
  assert.equal(rows().length, 1);
});

test("storage failure returns a generic 503", async (t) => {
  const { env, rows } = fixture(t);
  env.DB.prepare = () => { throw new Error("D1 failure for private@example.com"); };
  const response = await worker.fetch(post('{"email":"private@example.com"}'), env);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { detail: "Could not save request" });
  assert.deepEqual(rows(), []);
});

test("public entry serves the preview without opening Study or the signup list", async t => {
  const entry = (await import("./private.mjs")).default;
  const { env, rows } = fixture(t);
  assert.equal((await entry.fetch(new Request(origin), env)).status, 503);
  env.PUBLIC_LANDING = "1";
  const page = await entry.fetch(new Request(origin), env);
  assert.equal(page.status, 200);
  assert.equal(page.headers.has("www-authenticate"), false);
  assert.equal((await entry.fetch(new Request(endpoint), env)).status, 405);
  assert.equal((await entry.fetch(new Request(origin + "/api/projects"), env)).status, 404);
  const submit = () => entry.fetch(post('{"email":"signup@example.com"}'), env);
  assert.equal((await submit()).status, 503);
  env.SIGNUP_LIMIT = { limit: async () => ({ success: false }) };
  assert.equal((await submit()).status, 429);
  assert.equal(rows().length, 0);
  env.SIGNUP_LIMIT.limit = async () => ({ success: true });
  assert.equal((await submit()).status, 202);
  assert.equal(rows().length, 1);
});
