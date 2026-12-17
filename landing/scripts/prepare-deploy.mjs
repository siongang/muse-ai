import { readFile, writeFile } from "node:fs/promises";

const databaseId = process.env.LANDING_D1_DATABASE_ID;
const databaseIdPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

if (!databaseIdPattern.test(databaseId ?? "") || databaseId === "00000000-0000-0000-0000-000000000000") {
  throw new Error("Set LANDING_D1_DATABASE_ID to the existing piano-beta-requests database ID.");
}

const template = new URL("../wrangler.public.jsonc", import.meta.url);
const config = JSON.parse(await readFile(template, "utf8"));
config.d1_databases[0].database_id = databaseId;
config.workers_dev = true;

const output = new URL("../wrangler.build.jsonc", import.meta.url);
await writeFile(output, JSON.stringify(config, null, 2) + "\n");
