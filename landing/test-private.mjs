// Exercise the real Worker runtime with the disposable local password in README.md.
import assert from "node:assert/strict";
const origin = "http://127.0.0.1:33198";
const basic = password => "Basic " + btoa("tester:" + password);
const auth = { Authorization: basic("local-test-only") };
for (const path of ["/", "/index.html", "/landing.css", "/landing.js", "/poster.png", "/ballade.mp4", "/api/beta-requests"]) {
  for (const headers of [{}, {Authorization: basic("wrong-test-only")}]) {
    const r = await fetch(origin + path, { headers, redirect: "manual" });
    assert.equal(r.status, 401, path);
    assert.match(r.headers.get("www-authenticate"), /^Basic /);
    assert.equal(r.headers.get("cache-control"), "private, no-store");
  }
}
const url = origin + "/api/beta-requests";
const post = headers => fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin, ...headers }, body: JSON.stringify({email: "local-test@example.com"}) });
assert.equal((await post({})).status, 401);
assert.equal((await post({...auth, Origin: "https://example.com"})).status, 403);
assert.equal((await post(auth)).status, 202);
assert.equal((await fetch(origin, {headers: auth})).status, 200);
assert.equal((await fetch(origin + "/study", {headers: auth})).status, 404);
const range = await fetch(origin + "/ballade.mp4", {headers: {...auth, Range:"bytes=0-99"}});
assert.equal(range.status, 206);
assert.equal((await range.arrayBuffer()).byteLength, 100);
console.log("Private entry, assets, range playback, signup and denied requests passed.");
