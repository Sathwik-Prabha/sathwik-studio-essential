import { createServer } from "node:http";
import fs from "node:fs";

import { createHash } from "node:crypto";
const rules = fs
  .readFileSync("dist/_headers", "utf8")
  .trim()
  .split(/\r?\n\r?\n/)
  .map((block) => {
    const [path, ...lines] = block.split(/\r?\n/);
    return [
      path,
      Object.fromEntries(
        lines.map((l) =>
          l
            .trim()
            .split(/: (.*)/)
            .slice(0, 2),
        ),
      ),
    ];
  });
const map = new Map();
for (const entry of fs.readdirSync("dist", { recursive: true })) {
  const disk = "dist/" + entry;
  if (!fs.statSync(disk).isFile() || entry === "_headers") continue;
  const key = "/" + entry.replaceAll("\\", "/"),
    body = fs.readFileSync(disk);
  map.set(key, { body, hash: createHash("sha256").update(body).digest("hex") });
}

const server = createServer((req, res) => {
  let path;
  try {
    path = decodeURIComponent(req.url.split("?")[0]);
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }
  const obj = map.get(path === "/" ? "/index.html" : path);
  if (!obj) {
    res.writeHead(404);
    res.end();
    return;
  }
  const h = {
    "Content-Type":
      {
        js: "text/javascript",
        txt: "text/plain; charset=utf-8",
        json: "application/json",
        html: "text/html",
        woff2: "font/woff2",
        wasm: "application/wasm",
        css: "text/css",
        svg: "image/svg+xml",
        jpg: "image/jpeg",
        pdf: "application/pdf",
      }[path === "/" ? "html" : path.split(".").pop()] ||
      "application/octet-stream",
    ETag: '"' + obj.hash + '"',
  };
  for (const [pattern, values] of rules)
    if (
      pattern.endsWith("*")
        ? path.startsWith(pattern.slice(0, -1))
        : path === pattern
    )
      Object.assign(h, values);
  const cached = req.headers["if-none-match"] === h.ETag;
  res.writeHead(cached ? 304 : 200, h);
  res.end(cached ? undefined : obj.body);
});
server.listen(Number(process.env.PORT || 5881), "127.0.0.1");
