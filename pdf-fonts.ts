import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
} from "pdf-lib";
import { zlibSync } from "fflate";

const name = PDFName.of;
const explain = (dict: PDFDict, key: string) => String(dict.lookup(name(key)));
type Hb = Record<string, (...args: number[]) => number>;

async function loadSubsetter(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw Error("Font subsetter unavailable");
  const { instance } = await WebAssembly.instantiate(
    await response.arrayBuffer(),
  );
  const functions = instance.exports as unknown as Hb;
  functions._initialize();
  return { functions, memory: instance.exports.memory as WebAssembly.Memory };
}

let subsetter: ReturnType<typeof loadSubsetter> | undefined;
type Subsetter = Awaited<ReturnType<typeof loadSubsetter>>;

function allowsSubsetting(font: Uint8Array) {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const tables = view.getUint16(4);
  if (tables > 256 || 12 + tables * 16 > font.length) return false;
  for (let i = 0; i < tables; i++) {
    const entry = 12 + i * 16;
    if (view.getUint32(entry) !== 0x4f532f32) continue; // OS/2
    const offset = view.getUint32(entry + 8);
    const length = view.getUint32(entry + 12);
    if (length < 10 || offset + length > font.length) return false;
    // Restricted embedding, no subsetting, or bitmap-only embedding.
    return (view.getUint16(offset + 8) & 0x0302) === 0;
  }
  return false;
}

function subsetFont(
  { functions: f, memory }: Subsetter,
  bytes: Uint8Array,
  gids: Set<number>,
) {
  const address = f.malloc(bytes.length);
  if (!address) return;
  let inputBlob = 0,
    sourceFace = 0,
    input = 0,
    resultFace = 0,
    resultBlob = 0;
  try {
    new Uint8Array(memory.buffer, address, bytes.length).set(bytes);
    // HB_MEMORY_MODE_READONLY. Keep the allocation alive through subsetting.
    inputBlob = f.hb_blob_create(address, bytes.length, 1, 0, 0);
    if (!inputBlob) return;
    sourceFace = f.hb_face_create(inputBlob, 0);
    input = f.hb_subset_input_create_or_fail();
    if (!sourceFace || !input) return;
    // RETAIN_GIDS | NOTDEF_OUTLINE. PDF character codes and CIDs stay unchanged.
    f.hb_subset_input_set_flags(input, 0x2 | 0x40);
    const glyphs = f.hb_subset_input_glyph_set(input);
    if (!glyphs) return;
    for (const glyph of gids) f.hb_set_add(glyphs, glyph);
    resultFace = f.hb_subset_or_fail(sourceFace, input);
    if (!resultFace) return;
    resultBlob = f.hb_face_reference_blob(resultFace);
    if (!resultBlob) return;
    const size = f.hb_blob_get_length(resultBlob);
    const output = f.hb_blob_get_data(resultBlob, 0);
    if (size > 0 && size < bytes.length && output)
      return new Uint8Array(memory.buffer, output, size).slice();
  } finally {
    if (resultBlob) f.hb_blob_destroy(resultBlob);
    if (resultFace) f.hb_face_destroy(resultFace);
    if (input) f.hb_subset_input_destroy(input);
    if (sourceFace) f.hb_face_destroy(sourceFace);
    if (inputBlob) f.hb_blob_destroy(inputBlob);
    f.free(address);
  }
}

function collectHexGlyphs(program: string, glyphs: Set<number>) {
  // Scan a conservative superset of the glyphs. Every hex string counts, even
  // outside a text operator. Literal strings, inline images and unknown angle
  // syntax make this pass ineligible.
  const tokens =
    /%[^\r\n]*|<<|>>|<[0-9a-f\x00\t\n\f\r ]*>|[<>()]|[^\x00\t\n\f\r ()<>\[\]{}/%]+/gi;
  for (const match of program.matchAll(tokens)) {
    const token = match[0];
    if (token === "BI" || /^[<>()]$/.test(token)) return false;
    if (!token.startsWith("<") || token === "<<") continue;
    const hex = token.slice(1, -1).replace(/[\x00\t\n\f\r ]/g, "");
    if (hex.length % 4) return false;
    for (let i = 0; i < hex.length; i += 4)
      glyphs.add(parseInt(hex.slice(i, i + 4), 16));
    if (glyphs.size > 4096) return false;
  }
  return true;
}

export async function subsetPDFFonts(doc: PDFDocument, url: string) {
  const glyphs = new Set([0]);
  const fonts = new Map<PDFRef, PDFRawStream>();
  const seen = new Set<PDFRawStream>();
  let programBytes = 0;
  let fontBytes = 0;
  for (const page of doc.getPages()) {
    if (page.node.Annots()?.size()) return 0;
    const resources = page.node.Resources();
    const group = resources?.lookup(name("Font"));
    if (group && !(group instanceof PDFDict)) return 0;
    if (group instanceof PDFDict)
      for (const [key] of group.entries()) {
        const font = group.lookup(key);
        if (
          !(font instanceof PDFDict) ||
          explain(font, "Subtype") !== "/Type0" ||
          explain(font, "Encoding") !== "/Identity-H"
        )
          return 0;
        const descendants = font.lookup(name("DescendantFonts"));
        if (!(descendants instanceof PDFArray) || descendants.size() !== 1)
          return 0;
        const cid = descendants.lookup(0);
        if (
          !(cid instanceof PDFDict) ||
          explain(cid, "Subtype") !== "/CIDFontType2" ||
          !["undefined", "/Identity"].includes(explain(cid, "CIDToGIDMap"))
        )
          return 0;
        const descriptor = cid.lookup(name("FontDescriptor"));
        if (
          !(descriptor instanceof PDFDict) ||
          descriptor.has(name("FontFile")) ||
          descriptor.has(name("FontFile3"))
        )
          return 0;
        const ref = descriptor.get(name("FontFile2"));
        const program = descriptor.lookup(name("FontFile2"));
        if (!(ref instanceof PDFRef) || !(program instanceof PDFRawStream))
          return 0;
        fonts.set(ref, program);
        if (fonts.size > 12) return 0;
      }
    const contents = page.node.Contents();
    for (const ref of contents instanceof PDFArray
      ? contents.asArray()
      : contents
        ? [contents]
        : []) {
      const stream = doc.context.lookup(ref);
      if (!(stream instanceof PDFRawStream)) return 0;
      if (seen.has(stream)) continue;
      seen.add(stream);
      const filter = explain(stream.dict, "Filter");
      if (
        !["undefined", "/FlateDecode"].includes(filter) ||
        stream.dict.has(name("DecodeParms"))
      )
        return 0;
      const bytes =
        filter === "/FlateDecode"
          ? decodePDFRawStream(stream).decode()
          : stream.contents;
      programBytes += bytes.length;
      if (
        programBytes > 4_000_000 ||
        !collectHexGlyphs(new TextDecoder("latin1").decode(bytes), glyphs)
      )
        return 0;
    }
  }
  if (!fonts.size || glyphs.size < 2) return 0;

  let count = 0;
  for (const [ref, stream] of fonts) {
    try {
      if (
        explain(stream.dict, "Filter") !== "/FlateDecode" ||
        stream.dict.has(name("DecodeParms"))
      )
        continue;
      const original = decodePDFRawStream(stream).decode();
      fontBytes += original.length;
      if (fontBytes > 12_000_000) break;
      // Only unwrapped TrueType programs. Keep other embedded formats intact.
      if (
        original.length < 12 ||
        original[0] !== 0 ||
        original[1] !== 1 ||
        original[2] !== 0 ||
        original[3] !== 0
      )
        continue;
      if (!allowsSubsetting(original)) continue;
      const subset = subsetFont(
        await (subsetter ??= loadSubsetter(url)),
        original,
        glyphs,
      );
      if (!subset) continue;
      const compressed = zlibSync(subset, { level: 9 });
      if (compressed.length >= stream.contents.length) continue;
      const dict = stream.dict.clone();
      dict.set(name("Length1"), PDFNumber.of(subset.length));
      doc.context.assign(ref, PDFRawStream.of(dict, compressed));
      count++;
    } catch {
      // A font the subsetter cannot handle remains byte-identical.
    }
  }
  return count;
}
