# Asset inventory

| Material | Source and scope |
| --- | --- |
| Alpine.jpg | Daylight illustration drawn by samples.mjs from seeded geometry, waves and colour fields. No photograph or external file input. |
| Field notes.pdf | Newly written one-page Evening crossing sample. The sunset illustration uses a separate seed and palette. pdf-lib writes the text and embeds the RGB image. Helvetica and Helvetica Bold are standard PDF font references. No font binaries are embedded. |
| View.png, Mountain.webp, tiny.png | Generated test inputs from the same script. The 1×1 PNG checks the original-kept outcome. |
| Background | Horizon.tsx draws the lake, cirque, snow, sky and reflections as SVG geometry. |
| Sky Terraces | Project source in Terraces.tsx and terrace-renderer.js renders the layered cloud, moving cards and queue previews. The fallback uses Lucide icons. No reference video or third-party photographs are bundled. |
| Wordmark and icon | Project branding in main.tsx and public/studio.svg. The brand identifies the project. |
| Fonts and icons | Self-hosted Inter and Lucide. See the [notices](../notices/THIRD-PARTY.txt). |
| Documentation | Screenshots captured locally using the included samples. |

Run `node samples.mjs` with CHROME configured to regenerate samples in a scratch copy. This overwrites the checked-in inputs. Use the committed files for tests. Canvas encoding may vary by browser. A generated image has a known production process, which does not establish exclusivity or trademark rights.
