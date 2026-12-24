import { build, type Plugin } from "vite";

// Bundle the worker as text without Vite's self-revoking inline wrapper.
// Both preview and portable builds use the same explicitly owned Blob.
const engineSource: Plugin = {
  name: "compressor-engine",
  resolveId(id) {
    if (id === "virtual:compressor-engine") return "\0" + id;
  },
  async load(id) {
    if (id !== "\0virtual:compressor-engine") return;
    const result = await build({
      configFile: false,
      publicDir: false,
      logLevel: "error",
      build: {
        write: false,
        rolldownOptions: {
          input: "engine.ts",
          output: { format: "iife", codeSplitting: false },
        },
      },
    });
    if (!("output" in result)) throw Error("Expected a single engine build");
    const entry = result.output.find(
      (asset) => asset.type === "chunk" && asset.isEntry,
    );
    if (!entry || entry.type !== "chunk") throw Error("Missing engine bundle");
    for (const path of entry.moduleIds)
      if (!path.startsWith("\0")) this.addWatchFile(path);
    return "export default " + JSON.stringify(entry.code);
  },
};
// Preview matches the production bundle. Development needs Vite's module loader.
export default {
  base: "./",
  plugins: [engineSource],
  server: { hmr: false, port: 3000, strictPort: true, host: "localhost" },
  preview: {
    host: "localhost",
    headers: {
      "Content-Security-Policy":
        "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  },
};
