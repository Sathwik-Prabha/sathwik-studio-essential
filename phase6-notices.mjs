import fs from "node:fs";
import assert from "node:assert/strict";

const read = (path) => fs.readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const lock = JSON.parse(read("package-lock.json")).packages;
const items = [],
  sections = [];
for (const [path, pkg] of Object.entries(lock)) {
  if (!path || pkg.dev) continue;
  const name = path.slice("node_modules/".length);
  assert.equal(JSON.parse(read(path + "/package.json")).version, pkg.version);
  const section = ["----- " + name + " " + pkg.version + " -----"];
  const sources = fs
    .readdirSync(path)
    .filter((f) => /^(license|notice|copying|ofl)/i.test(f))
    .sort();
  for (const f of sources) section.push(read(path + "/" + f));
  if (name === "harfbuzzjs") {
    section.push(
      "This app embeds only the HarfBuzz subsetter binary.",
      "HarfBuzz source revision: https://github.com/harfbuzz/harfbuzz/tree/35f656a1a2bab548ea7f54a6dd3fba2b09680d14",
      "JavaScript package build source: https://github.com/harfbuzz/harfbuzzjs/tree/3f162fa2c6ba68b40839fe2c11502a26632e20df",
      read("notices/HARFBUZZ-COPYING.txt"),
    );
  }
  if (name === "gsap") {
    for (const f of ["gsap-core.js", "CSSPlugin.js"]) {
      const banner = read(path + "/" + f).match(/\/\*![\s\S]*?\*\//)?.[0];
      assert(banner?.includes(pkg.version) && banner.includes("GreenSock"), f);
      section.push(banner);
      sources.push(f);
    }
    section.push("https://gsap.com/standard-license/");
  }
  if (name === "pako") {
    section.push(
      "These modules have been bundled and minified for Essential. The following upstream notices apply to the listed files.",
    );
    const groups = new Map();
    for (const f of fs
      .readdirSync(path + "/lib/zlib")
      .filter((f) => f.endsWith(".js"))
      .sort()) {
      const file = "lib/zlib/" + f;
      const block = read(path + "/" + file).match(
        /^\/\/ \(C\)[^\n]*(?:\n\/\/[^\n]*)*/m,
      )?.[0];
      assert(block?.includes("source distribution."), file);
      if (!groups.has(block)) groups.set(block, []);
      groups.get(block).push(file);
      sources.push(file);
    }
    for (const [block, files] of groups) section.push(files.join("\n"), block);
  }
  assert(sources.length, name);
  sections.push(section.join("\n\n"));
  items.push({
    name,
    version: pkg.version,
    license: pkg.license,
    scope: ["@types/react", "csstype"].includes(name)
      ? "Type declarations only"
      : "Production dependency tree (may be tree-shaken)",
    sources,
    integrity: pkg.integrity,
    url: pkg.resolved,
  });
}
const text =
  ["Sathwik Studio Compressor | Third-party materials | Essential", ...sections]
    .join("\n\n")
    .trimEnd() + "\n";
fs.mkdirSync("notices", { recursive: true });
fs.writeFileSync("notices/THIRD-PARTY.txt", text);
fs.writeFileSync(
  "notices/inventory.json",
  JSON.stringify(items, null, 2) + "\n",
);

// Emit the original GSAP banners as separate comments. Retain the rest verbatim.
const license = read("LICENSE").trimEnd();
assert(!/<\/script/i.test(text + license) && !license.includes("*/"));
export const attribution =
  text
    .split(/(\/\*![\s\S]*?\*\/)/g)
    .map((part) => {
      if (part.startsWith("/*!")) return part;
      assert(
        !part.includes("*/"),
        "Unexpected comment terminator in third-party text",
      );
      return "/*!\n" + part + "\n*/";
    })
    .join("\n") + "\n/*!\n" + license + "\n*/\n";
