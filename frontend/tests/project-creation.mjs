// Run only against a disposable local API and media directory. This creates real records.
// STUDIO_TEST_URL=http://127.0.0.1:3054 node tests/project-creation.mjs
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

const base = new URL(process.env.STUDIO_TEST_URL);
assert.ok(["localhost", "127.0.0.1"].includes(base.hostname));
const mac = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_EXECUTABLE || (existsSync(mac) ? mac : undefined),
});
const page = await browser.newPage({ baseURL: base.origin, viewport: { width: 1280, height: 800 } });
page.setDefaultTimeout(10000);
const errors = [];
page.on("pageerror", error => errors.push(error.message));
const title = "Session " + Date.now();
const button = (name, scope = page) => scope.getByRole("button", { name, exact: typeof name === "string" });
const projects = async () => {
  const response = await page.request.get("/api/projects?limit=100");
  assert.equal(response.status(), 200);
  return response.json();
};
const shot = async name => {
  if (process.env.STUDIO_SHOTS) await page.screenshot({ path: process.env.STUDIO_SHOTS + "/" + name + ".png" });
};
function wave() {
  const data = Buffer.alloc(8000 * 2 * 6 + 44);
  data.write("RIFF");
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(8000, 24);
  data.writeUInt32LE(16000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(data.length - 44, 40);
  return data;
}

const input = page.locator('input[type="file"]');
const wav = { name: "practice.wav", mimeType: "audio/wav", buffer: wave() };
const keys = [];
page.on("request", req => {
  if (req.url().includes("/api/recordings/source-audio")) keys.push(req.headers()["idempotency-key"]);
});

try {
  const before = await projects();
  await page.route("**/api/projects?*", route => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto("/studio");
  await page.getByText("Couldn’t load projects.", { exact: false }).first().waitFor();
  await button("Retry").click();
  await page.getByRole("link", { name: /Saved recordings/ }).waitFor();
  await page.getByRole("status").waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).pathname, "/studio/projects");
  console.log("Project list failure and retry passed");

  await button("New project").click();
  await shot("guided-live");
  let pickers = 0;
  page.on("filechooser", () => pickers++);
  await button(/Choose a file/).click();
  const drop = button(/Drop audio or MIDI/);
  await drop.waitFor();
  assert.equal(pickers, 0);
  const chooser = page.waitForEvent("filechooser");
  await drop.click();
  const corrupt = Buffer.from(wav.buffer.subarray(0, 12));
  await (await chooser).setFiles({ ...wav, buffer: corrupt });
  assert.equal(pickers, 1);
  const rejected = page.waitForResponse(r => r.url().includes("/recordings/source-audio"));
  await button("Create project").click();
  assert.equal((await rejected).status(), 422);
  await page.getByRole("dialog").getByRole("alert").waitFor();
  assert.deepEqual(await projects(), before);
  console.log("Picker timing and real FFmpeg rejection without orphan passed");
  await button("Remove file").click();
  await button(/Choose a file/).click();
  await input.setInputFiles(wav);
  await page.getByLabel("Project name").fill(title);
  let committed;
  await page.route("**/api/recordings/source-audio**", async route => {
    const result = await route.fetch();
    assert.equal(result.status(), 201);
    committed = await result.json();
    await route.abort("failed");
  }, { times: 1 });
  await button("Create project").click();
  await button("Retry").waitFor();
  await page.getByRole("alert").filter({ hasText: "Couldn’t confirm the save" }).waitFor();
  await shot("retry");
  assert.equal((await projects()).filter(p => p.name === title).length, 1);
  await button("Retry").click();
  await page.getByRole("heading", { name: title, exact: true }).waitFor();
  const href = page.url();
  assert.equal(new URL(href).searchParams.get("recording"), committed.project_id);
  assert.equal(new URL(href).searchParams.get("original"), committed.artifact_id);
  assert.equal(keys.length, 3);
  assert.ok(keys[1]);
  assert.notEqual(keys[0], keys[1]);
  assert.equal(keys[1], keys[2]);
  const saved = (await projects()).filter(p => p.name === title);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].original.artifact_id, committed.artifact_id);
  await page.reload();
  await page.getByRole("heading", { name: title }).waitFor();
  await page.getByRole("link", { name: "Back to projects" }).click();
  await button(new RegExp("^" + title)).waitFor();
  await shot("projects");
  console.log("Lost save acknowledgement, stable retry, reload and return passed");

  const fresh = await browser.newPage({ baseURL: base.origin, viewport: {width: 390, height: 800} });
  fresh.setDefaultTimeout(10000);
  await fresh.goto("/studio/projects");
  await fresh.getByRole("searchbox").fill(title);
  await button(new RegExp("^" + title), fresh).waitFor();
  assert.equal(await fresh.evaluate(() => document.body.scrollWidth <= innerWidth), true);
  if (process.env.STUDIO_SHOTS) await fresh.screenshot({ path: process.env.STUDIO_SHOTS + "/narrow-live.png" });
  await button(new RegExp("^" + title), fresh).click();
  await fresh.getByRole("heading", { name: title }).waitFor();
  assert.equal(fresh.url(), href);
  await button("Play", fresh).click();
  await button("Pause", fresh).waitFor();
  await button("Pause", fresh).click();
  await fresh.close();
  console.log("Fresh browser reopen and playback passed");

  const midi = Buffer.from("4d546864000000060000000101e04d54726b0000000d00903c5a8360803c0000ff2f00", "hex");
  await button("Import").click();
  await input.setInputFiles({ name: "Local.mid", mimeType: "audio/midi", buffer: midi });
  await button("Open MIDI").click();
  await page.getByRole("heading", { name: "Local", exact: true }).waitFor();
  assert.equal(keys.length, 3);
  await page.getByRole("link", { name: "Back to projects" }).click();
  await button("New project").click();
  await button(/Try a sample/).click();
  await page.getByRole("heading", { name: "After Hours" }).waitFor();
  await page.getByRole("link", { name: "Back to projects" }).click();
  await button("New project").click();
  await button(/Paste a link/).click();
  await page.getByLabel("Recording link").fill(base.origin + "/api/projects/" + committed.project_id + "/artifacts/" + committed.artifact_id + "/download");
  await page.getByLabel("Project name").fill("Link " + title);
  await button("Create project").click();
  await page.getByRole("heading", { name: "Link " + title }).waitFor();
  await page.getByRole("link", { name: "Back to projects" }).click();
  console.log("Local MIDI, demo and direct audio link passed");

  await button("Import").click();
  await input.setInputFiles(wav);
  await page.getByLabel("Project name").fill("Piano " + title);
  await page.getByRole("checkbox", { name: /Transcribe solo piano/ }).check();
  await page.route("**/api/projects/*/jobs", route => route.fulfill({ status: 503 }), { times: 1 });
  await button("Create project").click();
  await page.getByText(/Transcription couldn’t be confirmed/).waitFor();
  const attempts = keys.length;
  await button("Retry").click();
  await page.getByRole("heading", { name: "Piano " + title }).waitFor();
  assert.equal(keys.length, attempts);
  assert.equal((await projects()).filter(p => p.name === "Piano " + title).length, 1);
  await page.getByRole("link", { name: "Back to projects" }).click();
  console.log("Transcription submission failure opened saved original without re-upload");

  async function retryEditorSave(endpoint, name) {
    await page.getByLabel("Project name").fill(name);
    await page.route(endpoint, async route => {
      const response = await route.fetch();
      assert.equal(response.status(), 201);
      await route.abort("failed");
    }, { times: 1 });
    await button("Create project").click();
    await button("Retry").click();
    await page.waitForURL("**/project/*");
    await page.getByText(name, { exact: true }).first().waitFor();
    const matches = (await projects()).filter(p => p.name === name);
    assert.equal(matches.length, 1);
    assert.equal(new URL(page.url()).pathname, "/project/" + matches[0].id);
    assert.equal(matches[0].original, null);
    return matches[0];
  }
  await button("New project").click();
  await button(/Start empty/).click();
  await retryEditorSave("**/api/projects", "Blank " + title);
  console.log("Lost blank creation response and editor load passed");

  await page.goto("/studio/projects");
  await button("Import").click();
  await input.setInputFiles([wav, { ...wav, name: "take-two.wav" }]);
  const mix = await retryEditorSave("**/api/projects/*/artifacts/source-audio", "Mix " + title);
  const artifacts = await page.request.get("/api/projects/" + mix.id + "/artifacts");
  assert.equal(artifacts.status(), 200);
  assert.equal((await artifacts.json()).filter(a => a.type === "audio_file" && !a.parent_artifact_id).length, 2);
  await page.goto("/studio/projects");
  await button(new RegExp("^Mix " + title)).click();
  await page.waitForURL("**/project/" + mix.id);
  await page.getByText(mix.name, { exact: true }).first().waitFor();
  assert.equal(new URL(page.url()).pathname, "/project/" + mix.id);
  const tree = await page.request.get("/api/projects/" + mix.id + "/tree");
  assert.equal(tree.status(), 200);
  assert.deepEqual(Object.values((await tree.json()).objects).map(track => track.name).sort(), ["practice.wav", "take-two.wav"]);
  await page.getByText("take-two.wav", { exact: true }).first().waitFor();
  assert.deepEqual(errors, []);
  console.log("Lost second track response, two artifacts and editor reopen passed");

  await page.goto("/studio/projects");
  await button("Import").click();
  await input.setInputFiles([wav, { ...wav, name: "second.wav" }]);
  const interrupted = "Interrupted " + title;
  await page.getByLabel("Project name").fill(interrupted);
  await page.route("**/api/projects/*/tree", route => route.abort("failed"), { times: 1 });
  await button("Create project").click();
  await button("Retry").waitFor();
  await button("Close new project").click();
  await page.reload();
  await button(new RegExp("^" + interrupted)).click();
  await page.waitForURL("**/project/*");
  for (const name of ["practice.wav", "second.wav"]) {
    await page.getByText(name, { exact: true }).first().waitFor();
  }
  assert.deepEqual(errors, []);
  console.log("Interrupted first tree save, dialog close and recovery from committed tracks passed");
} catch (failure) {
  console.error(page.url(), (await page.locator("body").innerText()).slice(-550), errors);
  throw failure;
} finally {
  await browser.close();
}
