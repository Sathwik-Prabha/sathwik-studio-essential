// Prepare the static review tree. Keep internal evidence and source paths out.
import fs from "node:fs";
import assert from "node:assert/strict";

assert(fs.existsSync("dist/index.html"));
assert(
  fs.readFileSync("dist/_headers").equals(fs.readFileSync("public/_headers")),
);
const entry = fs
  .readFileSync("dist/index.html", "utf8")
  .match(/src="(?:\.)?\/([^"]+\.js)"/)?.[1];
assert(
  entry &&
    fs
      .readFileSync("dist/" + entry, "utf8")
      .includes("/*!\nSathwik Studio Compressor"),
  "Use npm run build to include the attribution",
);
fs.cpSync("notices", "dist/notices", { recursive: true });
fs.copyFileSync("LICENSE", "dist/LICENSE");
fs.copyFileSync(
  "node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm",
  "dist/pdf-font-subset.wasm",
);
