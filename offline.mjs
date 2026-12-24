import { attribution } from "./phase6-notices.mjs";
import { build } from "vite";
import { createHash } from "node:crypto";
import fs from "node:fs";
const embedded = {};
embedded["pdf-font-subset.wasm"] =
  "data:application/wasm;base64," +
  fs.readFileSync("node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm").toString("base64");
for (const name of ["Alpine.jpg", "Field notes.pdf"]) {
  if (name === "_headers") continue;
  const type = {
    jpg: "image/jpeg",
    pdf: "application/pdf",
    js: "text/javascript",
  }[name.split(".").pop()];
  embedded[name] =
    "data:" +
    type +
    ";base64," +
    fs.readFileSync("public/" + name).toString("base64");
}
const bundle = await build({
  // Use the same engine source plugin as the hosted build.
  logLevel: "error",
  publicDir: false,
  build: {
    write: false,
    assetsInlineLimit: 1000000,
    cssCodeSplit: false,
    rolldownOptions: {
      input: "main.tsx",
      output: { codeSplitting: false, format: "iife", name: "Sathwik" },
    },
  },
});
const js = bundle.output.find((i) => i.type === "chunk").code;
const css = bundle.output.find((i) => i.fileName.endsWith(".css")).source;
console.log(bundle.output.map((i) => i.fileName));
const script =
  attribution +
  "window.pack=" +
  JSON.stringify(embedded) +
  ";" +
  js.replace(/<\/script/gi, "<\\/script");
const hash = createHash("sha256").update(script).digest("base64");
const policy =
  "default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'sha256-" +
  hash +
  "' 'wasm-unsafe-eval'; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:;  connect-src data:";
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sathwik Studio · Offline Compressor</title><style>body{margin:0}${css}</style><div id="root"></div><script>${script}</script></html>`;
fs.writeFileSync("Sathwik-Compressor.html", html);
