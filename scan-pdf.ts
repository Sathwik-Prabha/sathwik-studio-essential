import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";

const name = PDFName.of;

async function smallProgram(stream: PDFRawStream) {
  const filter = stream.dict.lookup(name("Filter"));
  if (stream.contents.length > 8192 || stream.dict.has(name("DecodeParms")))
    return;
  const decoder = new TextDecoder("latin1");
  if (!filter) return decoder.decode(stream.contents);
  if (String(filter) !== "/FlateDecode") return;
  const reader = new Blob([stream.contents.slice()])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  let program = "";
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) return program;
      if (program.length + result.value.length > 8192) return;
      program += decoder.decode(result.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Only automatically resize straightforward image-only scans. Text, form
// XObjects, vectors and ambiguous page programs keep the existing Quick path.
export async function isScannedPDF(doc: PDFDocument) {
  let remaining = 256 * 1024;
  for (const page of doc.getPages()) {
    const resources = page.node.Resources();
    const images = resources?.lookup(name("XObject"));
    if (
      !resources ||
      !(images instanceof PDFDict) ||
      resources
        .keys()
        .some((key) => !["/ProcSet", "/XObject"].includes(String(key)))
    )
      return false;
    const contents = page.node.Contents();
    if (!contents) return false;
    const parts =
      contents instanceof PDFArray ? contents.asArray() : [contents];
    if (!parts.length || parts.length > 8) return false;
    let program = "";
    for (const ref of parts) {
      const stream = doc.context.lookup(ref);
      if (!(stream instanceof PDFRawStream)) return false;
      const text = await smallProgram(stream);
      if (text === undefined || (remaining -= text.length) < 0) return false;
      program += " " + text;
    }
    let area = 1,
      largest = 0;
    const stack: number[] = [];
    let args: string[] = [];
    const counts = new Map([
      ["RG", 3],
      ["rg", 3],
      ["G", 1],
      ["g", 1],
      ["Tr", 1],
    ]);
    for (const token of program
      .replace(/%[^\r\n]*/g, " ")
      .trim()
      .split(/\s+/)) {
      if (
        /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(token) ||
        /^\/[A-Za-z0-9_]+$/.test(token)
      ) {
        args.push(token);
        if (args.length > 6) return false;
        continue;
      }
      if (token === "q" && !args.length) stack.push(area);
      else if (token === "Q" && !args.length && stack.length)
        area = stack.pop()!;
      else if (token === "cm" && args.length === 6) {
        const [a, b, c, d, x, y] = args.map(Number);
        if (![a, b, c, d, x, y].every(Number.isFinite)) return false;
        area *= Math.abs(a * d - b * c);
        if (!Number.isFinite(area)) return false;
      } else if (
        token === "Do" &&
        args.length === 1 &&
        args[0].startsWith("/")
      ) {
        const image = images.lookup(name(args[0].slice(1)));
        if (
          !(image instanceof PDFRawStream) ||
          String(image.dict.lookup(name("Subtype"))) !== "/Image"
        )
          return false;
        largest = Math.max(largest, area);
      } else if (
        counts.get(token) !== args.length ||
        args.some((value) => !Number.isFinite(Number(value)))
      )
        return false;
      args = [];
    }
    const { width, height } = page.getSize();
    if (stack.length || args.length || largest < width * height * 0.6)
      return false;
  }
  return true;
}
