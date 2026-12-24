// Installed once in a single-job worker. Requalify these hooks on any pdf-lib change.
import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFObjectParser,
  PDFContext,
  PDFPageLeaf,
  PDFPageTree,
  PDFRawStream,
  PDFNumber,
} from "pdf-lib";
import DecodeStream from "pdf-lib/es/core/streams/DecodeStream";
import { fail } from "./detect";
const mib = 1048576;
let remaining = 64 * mib,
  tokens = 250000,
  objects = 30000,
  depth = 0,
  visits = 60000;
const stop = (): never =>
  fail("Unsupported or resource-intensive PDF. Export a simpler copy.");
function wrap(
  target: object,
  key: string,
  body: (self: any, args: any[], run: () => any) => any,
) {
  const methods = target as Record<string, Function>,
    original = methods[key];
  if (typeof original !== "function") throw Error("Missing parser protection");
  methods[key] = function (...args: any[]) {
    return body(this, args, () => original.apply(this, args));
  };
}
wrap(DecodeStream.prototype, "ensureBuffer", (s, [n], run) => {
  if (!Number.isSafeInteger(n) || n < 0 || n > 8 * mib) stop();
  if (n > s.buffer.byteLength) {
    let cap = s.minBufferLength;
    while (cap < n) cap *= 2;
    if (cap > 8 * mib || (remaining -= cap) < 0) stop();
  }
  return run();
});
const name = PDFName.of;
function integer(x: unknown, max = 30000) {
  if (!(x instanceof PDFNumber)) return stop();
  const n = x.asNumber();
  if (!Number.isSafeInteger(n) || n < 0 || n > max) stop();
  return n;
}
function stream(d: PDFDict) {
  const read = (k: string) => d.lookup(name(k));
  const type = String(read("Type"));
  if (type !== "/ObjStm" && type !== "/XRef") return;
  const f = read("Filter");
  if (
    (f && (!(f instanceof PDFName) || String(f) !== "/FlateDecode")) ||
    d.has(name("DecodeParms"))
  )
    stop();
  if (type === "/ObjStm") {
    integer(read("First"), 8 * mib);
    integer(read("N"));
  } else {
    integer(read("Size"));
    const w = read("W"),
      i = read("Index");
    if (!(w instanceof PDFArray) || w.size() !== 3) return stop();
    w.asArray().forEach((x) => integer(x, 4));
    if (i) {
      if (!(i instanceof PDFArray) || i.size() % 2) return stop();
      let count = 0;
      i.asArray().forEach((x, k) => {
        const n = integer(x);
        if (k % 2 && (count += n) > 30000) stop();
      });
    }
  }
}
wrap(PDFObjectParser.prototype, "parseObject", (_, __, run) => {
  if (++depth > 64 || --tokens < 0) stop();
  try {
    const obj = run();
    if (obj instanceof PDFRawStream) stream(obj.dict);
    return obj;
  } finally {
    depth--;
  }
});
wrap(PDFContext.prototype, "assign", (_, [ref], run) => {
  if (--objects < 0 || ref.objectNumber > 1000000) stop();
  return run();
});
for (const [proto, key] of [
  [PDFPageLeaf.prototype, "ascend"],
  [PDFPageTree.prototype, "ascend"],
  [PDFPageTree.prototype, "traverse"],
] as const) {
  const active = new Set();
  wrap(proto, key, (self, _, run) => {
    if (active.has(self) || active.size >= 64 || --visits < 0) stop();
    active.add(self);
    try {
      return run();
    } finally {
      active.delete(self);
    }
  });
}
