import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";

const read = (f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const list = JSON.parse(read("notices/inventory.json"));
const lock = JSON.parse(read("package-lock.json")).packages;
const text = read("notices/THIRD-PARTY.txt");
const html = read("Sathwik-Compressor.html");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const fontWasm = fs.readFileSync(
  "node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm",
);
assert.deepEqual(fs.readFileSync("dist/pdf-font-subset.wasm"), fontWasm);
assert(
  script.includes(
    "data:application/wasm;base64," + fontWasm.toString("base64"),
  ),
);
assert.match(html, /script-src '[^']+' 'wasm-unsafe-eval'/);
assert.match(read("dist/_headers"), /script-src 'self' 'wasm-unsafe-eval'/);
const sha = createHash("sha256").update(script).digest("base64");
assert(
  html.includes("script-src 'sha256-" + sha + "'"),
  "portable CSP mismatch",
);
const entry = read("dist/index.html").match(/src="(?:\.)?\/([^"]+\.js)"/)[1];
const js = read("dist/" + entry);
const copies = [text, read("dist/notices/THIRD-PARTY.txt"), js, script];
const license = read("LICENSE").trimEnd();
assert(
  license.startsWith("ISC License\n\nCopyright (c) 2026 Sathwik Studio\n"),
);
assert.equal(read("dist/LICENSE").trimEnd(), license);
assert(js.includes(license) && script.includes(license), "Missing ISC notice");
console.log("PASS Essential ISC in hosted files and standalone HTML");
assert.equal(copies[1], text);
assert.equal(
  read("dist/notices/inventory.json"),
  read("notices/inventory.json"),
);
assert.equal(
  read("dist/notices/HARFBUZZ-COPYING.txt"),
  read("notices/HARFBUZZ-COPYING.txt"),
);
function required(block, label) {
  assert(block && block.length > 40, label);
  for (const [i, body] of copies.entries())
    assert(
      body.includes(block),
      label + " missing from " + ["source", "static", "JS", "HTML"][i],
    );
  console.log("PASS", label);
}
required(
  read("notices/HARFBUZZ-COPYING.txt").trim(),
  "HarfBuzz native license",
);
assert.deepEqual(
  list.map((x) => x.name).sort(),
  Object.keys(lock)
    .filter((f) => f && !lock[f].dev)
    .map((f) => f.slice(13))
    .sort(),
);
for (const { name, version, sources } of list) {
  const dir = "node_modules/" + name;
  assert.equal(version, lock[dir].version);
  assert.equal(version, JSON.parse(read(dir + "/package.json")).version);
  const files = fs
    .readdirSync(dir)
    .filter((n) => /^(license|notice|copying|ofl)/i.test(n));
  assert(files.length || name === "gsap");
  for (const f of files) required(read(dir + "/" + f), name + "/" + f);
  if (name === "gsap") {
    assert.equal(version, "3.15.1");
    for (const f of ["gsap-core.js", "CSSPlugin.js"]) {
      const s = read(dir + "/" + f);
      const banner = s.slice(s.indexOf("/*!"), s.indexOf("*/") + 2);
      assert(
        banner.includes("Copyright") &&
          banner.includes("standard-license") &&
          banner.includes("Jack Doyle"),
      );
      required(banner, f);
    }
  }
  if (name === "pako") {
    assert.equal(version, "1.0.11");
    const z =
      "adler32 constants crc32 deflate gzheader inffast inflate inftrees messages trees zstream"
        .split(" ")
        .map((n) => "lib/zlib/" + n + ".js");
    assert.deepEqual(sources.filter((x) => x.endsWith(".js")).sort(), z);
    for (const f of z) {
      const s = read(dir + "/" + f);
      const header = s.slice(
        s.indexOf("// (C)"),
        s.indexOf("source distribution.") + "source distribution.".length,
      );
      assert(header.includes("Gailly") && header.includes("Puzrin"));
      for (const body of copies)
        assert(body.includes(f) && body.includes("bundled and minified"), f);
      required(header, f);
    }
  }
}
console.log(
  "PASS",
  list.length,
  "packages, 11 zlib modules, both GSAP banners. Offline CSP sha256-" + sha,
);
