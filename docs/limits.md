# File limits and privacy

Choose up to ten still JPG, PNG, WebP or PDF files. The maximum is 50 MB per file and 100 MB combined in decimal units. Duplicate files are matched by content, even if renamed.

Files are processed in your browser. No account, conversion upload, analytics or document history. A hosted page requests site assets and samples and the host may log connections. Local downloads, browser caching, extensions and OS storage are outside the app's control. Clear releases the queue, without guaranteeing secure deletion. Exact PNG can retain metadata and hidden RGB. Re-encoding can change colour profiles and applies image orientation. PDFs can retain authors, links, comments, private objects and metadata. Use trusted inputs. This tool does not disinfect documents.

## Limits and maintenance

Still images up to 12,000 px per side and 24 MP, PNG 12 MP. Large headers, inconsistent frames, animations and malformed images can fail. Browser decoders can tolerate some corruption. Exact PNG preserves dimensions. Compare transparency and colour in the intended viewer.

Standard unsigned, unencrypted PDFs only. Keep original page objects, text and fonts. Only eligible plain RGB photographs are resampled. Check small print and scans. No archival or accessibility conformance claim. Forms, attachments, scripts, unsupported actions, named opening destinations, specialist filters and unusual structures can be rejected. No comprehensive detection of all active or malicious content.

Maximum PDF savings is optional. It reduces eligible embedded JPEGs to a 320 px longest edge and tries to subset embedded TrueType fonts with a supported identity character-to-glyph mapping. It leaves unsupported or protected font programs intact. The PDF’s text operators and page sizes remain in place. Check scanned text, diagrams, and small images before using the smaller copy. This option loads a bundled HarfBuzz browser module only if a file is eligible for font subsetting. Files still stay on the device.

Readable PDF scans uses a 1680 px longest edge and 45% JPEG quality. Eligible scans are processed sequentially in an exclusive worker, with a 16 megapixel limit per optimized image and a 180-second processing deadline. It allows 500 megapixels of cumulative input instead of 120 megapixels. Images beyond the budget are kept and counted in the result. Check fine writing at your usual zoom.

Compact PDF scans applies the same scan workflow at 960 px. Sharper PDF scans uses 1280 px. Check fine print before sharing. The actual PDF size appears after compression.

Quick Balanced uses 65% quality for JPEG and WebP and 75% for PNG. For detected image-only PDF scans, it uses a 1280 px longest edge and 45% JPEG quality under the sequential scan budget. Strong also uses 1280 px at 45% for detected scans, and Light uses 1920 px at 90%. Moving the quality slider selects a manual Quick setting. Text PDFs and ambiguous page structures use the standard PDF path. Scan detection is conservative. Complex documents can still reach the processing budget or timeout.

Quick estimates scanned PDF size from a bounded sample of eligible images. Estimates may be unavailable for mixed or complex PDFs and can differ from the actual download size.

Eligible PDF JPEGs can be stored directly or inside a simple Flate wrapper. The wrapper is decoded within an 8 MiB per-image and 64 MiB cumulative budget per pass. Custom filter parameters, including color transforms and predictors, are kept as-is. A failed integrity check on a supported wrapper withholds the output. If a pass does not save enough, the app reports no meaningful size reduction and keeps the original.

Worker-local pdf-lib 1.17.1 hooks in budget.ts bound parser decode buffer requests to 8 MiB each and 64 MiB cumulative growth, 250,000 parsed objects/tokens, 30,000 context assignments, depth 64 and 60,000 tree visits across retries and reopens. Requalify hooks on any parser or bundler change. Raw or simple Flate object and cross-reference streams only. Page content up to 64 MiB per validation with 1 KiB compressed input slices. At most 1,000 pages and 14,400 scaled units per side. Embedded images follow the 24 MP surface limit, with 16 MP per optimized JPEG and 120 MP aggregate optimization budget per pass. These conservative checks can reject valid files. They do not cap total browser memory, all parser allocations, thumbnails or native decoders. Try a smaller batch after a timeout or low-memory failure. One or two scheduled workers, exclusive large jobs from 10 MB. Encoding and archive deadlines are 180 seconds after dispatch.
