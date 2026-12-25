# Sathwik Studio Essential

Compress still images and PDFs in your browser. Add your files, compare images side by side, and save individually or as a ZIP. The portable HTML works without a connection and includes two optional examples.

![Desktop view of the compressor](docs/desktop.png)

## Choose a workflow

| Mode | When to use it |
| --- | --- |
| Quick | Start with Balanced for automatic compression by file type. Still images keep their dimensions unless you enable the resolution limit. Eligible scanned PDFs are optimized at up to 1280 px per scan image. |
| Advanced | Set image dimensions and quality, preserve PNG pixels or tune PDF image quality. Override settings per file. |
| Target | Set a byte budget per file. Strict withholds results over budget. Approximate can offer a smaller file marked **Target missed**. |

Choose **Maximum PDF savings** for a smaller PDF when you can accept lower-resolution images. It applies a 320 px cap to eligible embedded JPEGs and subsets supported embedded fonts. Check scans and diagrams before sharing.

Exact PNG keeps original dimensions. Image estimates are sampled, and Quick can show an estimated range for eligible scanned PDFs. The actual download size appears after compression. Quick mode keeps the original unless it saves at least 1% and 100 bytes. An unchanged file can be saved individually. Select **Include unchanged originals** to add original bytes and metadata to both batch options. The selection resets when the queue changes. **Try stronger compression** retries only that file at 45% quality. It is unavailable for target mode, exact PNG and settings already at 45% or less. Keep your originals. Each successful result has its own download button. Choose **Download All** to request each result as a separate file. If your browser limits multiple downloads, use the individual buttons for missing files. **Download ZIP** creates a single archive.

![Two sample outputs with individual and ZIP download options](docs/result.png)

[Phone layout](docs/mobile.png) · [Supported files and processing limits](docs/limits.md) · [Sample provenance](docs/assets.md) · [Security](SECURITY.md)

After rapid downloads, Essential may briefly queue the next group so the browser can process it. Changing the original-file selection cancels pending batch requests. Already requested downloads remain under browser control.

## Run locally

Use Node.js 24 and npm. From the repository root run

```sh
npm ci
npm run build
node phase6-static.mjs
node preview.mjs
```

Open [the local preview](http://127.0.0.1:5881/). The preview serves only the built files on loopback. For development use `npm run dev`. Build the portable version in a second terminal with

```sh
npm run offline
npm run verify:notices
```

Open `Sathwik-Compressor.html` directly. Keep the notices with both distributions. The browser has to support workers, canvas image encoders and local downloads. WebGL 2 is optional. A static indicator takes over when it is unavailable.

## Verify

Use Node 24 with an installed desktop Chrome or Edge. Keep the preview running. PowerShell example

```powershell
$env:URL = 'http://127.0.0.1:5881/'
$env:CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
$env:EVIDENCE = 'evidence/local'
npm test
npm run test:hosted
```

The suites run sequentially. They cover offline downloads, ZIP contents, duplicates, limits, retries, cancellation, strict and approximate budgets, subdirectory hosting, keyboard and reduced motion. The exact byte and JPEG hash fixtures were measured with Windows Chrome 159. Encoder versions can change results. Investigate deviations before updating expectations. For the animation tests enable WebGL 2. The size boundary suite uses padded files for queue admission and tests decoded pixel limits separately.

## Privacy and distribution

Compression runs locally. A hosted visit loads application assets. A host can log those requests. No account or analytics is required. Downloads, browser caches, extensions and file metadata remain under your control. Use trusted files.

## License and contributions

Copyright © 2026 Sathwik Studio. The original Essential software is available under the [ISC license](LICENSE). Keep the copyright and permission notices in all copies.

Third-party code, icons and fonts retain their own terms, including the [GSAP Standard License](https://gsap.com/standard-license/). See the [notices](notices/THIRD-PARTY.txt), [dependency inventory](notices/inventory.json) and [asset sources](docs/assets.md). Please read the [contribution notes](CONTRIBUTING.md) before submitting changes.
