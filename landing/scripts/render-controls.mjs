import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const root = new URL("../", import.meta.url);
const temporary = await mkdtemp(fileURLToPath(new URL("node_modules/landing-controls-", root)));
try {
  const modulePath = resolve(temporary, "icons.mjs");
  await build({
    entryPoints: [fileURLToPath(new URL("../../frontend/src/features/study/study-icons.tsx", import.meta.url))],
    outfile: modulePath,
    bundle: true,
    packages: "external",
    platform: "node",
    format: "esm",
    jsx: "automatic",
  });
  const { Icon } = await import(pathToFileURL(modulePath));
  const page = new URL("public/index.html", root);
  let html = await readFile(page, "utf8");
  for (const [name, size] of [["volume", 18], ["mute", 18], ["play", 22], ["pause", 22]]) {
    const marker = new RegExp(`(<!-- study:${name} -->).*?(<!-- /study:${name} -->)`, "s");
    if (!marker.test(html)) throw new Error(`Missing markup for the Study ${name} icon`);
    const svg = renderToStaticMarkup(createElement(Icon, { name, size }));
    html = html.replace(marker, (_, start, end) => start + svg + end);
  }
  await writeFile(page, html);
} finally {
  await rm(temporary, { recursive: true, force: true });
}
