import { build } from "vite";
import { attribution } from "./phase6-notices.mjs";

// Hash the notice alongside the entry and apply after minification.
await build({
  plugins: [
    {
      name: "essential-attribution",
      enforce: "post",
      augmentChunkHash(chunk) {
        if (chunk.isEntry) return attribution;
      },
      generateBundle(_, bundle) {
        for (const chunk of Object.values(bundle)) {
          if (chunk.type === "chunk" && chunk.isEntry)
            chunk.code = attribution + chunk.code;
        }
      },
    },
  ],
});
await import("./phase6-static.mjs");
