export type Options = {
  mode: "quick" | "target" | "advanced";
  bytes: number;
  strict: boolean;
  imageQ: number;
  pdfQ: number;
  max: number;
  width: number;
  height: number;
  lock: boolean;
  shrink: boolean;
  pngExact: boolean;
  strip: boolean;
  pdfMax: number;
  pdfSubset: boolean;
  pdfScans?: boolean;
};
export const defaults: Options = {
  mode: "quick",
  bytes: 200000,
  strict: true,
  imageQ: 75,
  pdfQ: 75,
  max: 0,
  width: 0,
  height: 0,
  lock: true,
  shrink: false,
  pngExact: false,
  strip: false,
  pdfMax: 0,
  pdfSubset: false,
};
export const maximumPDF = {
  pdfQ: 45,
  pdfMax: 320,
  pdfSubset: true,
  pdfScans: false,
} as const;
export const readablePDF = {
  pdfQ: 45,
  pdfMax: 1680,
  pdfSubset: false,
  pdfScans: true,
} as const;
export const compactScanPDF = { ...readablePDF, pdfMax: 960 } as const;
export const sharperScanPDF = { ...readablePDF, pdfMax: 1280 } as const;
export function quickQuality(kind: string, manual: number | null) {
  return manual ?? (kind === "jpg" || kind === "webp" ? 65 : 75);
}
export function quickPDFOptions(base: Options, manual: number | null): Options {
  return {
    ...base,
    pdfMax: manual === null ? sharperScanPDF.pdfMax : 0,
    pdfQ: manual === null ? sharperScanPDF.pdfQ : defaults.pdfQ,
  };
}
export type SizeRange = { low: number; high: number };
export function target(o: Options) {
  return o.mode === "target" ? o.bytes : 0;
}
export function pngResizeConflict(o: Options) {
  return (
    o.pngExact && !!(o.width || o.height || o.max || (target(o) && o.shrink))
  );
}
export function description(o: Options, k: string, q: number, limit: boolean) {
  if (o.mode === "quick")
    return "Quick · " + q + "%" + (limit && k !== "pdf" ? " · ≤1920 px" : "");
  const goal = target(o);
  const label = goal
    ? (o.strict ? "Max " : "Aim ") + goal.toLocaleString() + " B · "
    : "Advanced · ";
  const cap = (n: number) => (n ? "≤" + n + " px" : "original resolution");
  const quality = (n: number) => (goal ? n + "–95%" : n + "%");
  if (k === "pdf")
    return (
      label +
      "JPEG " +
      quality(o.pdfQ) +
      " · " +
      cap(o.pdfMax) +
      (o.mode === "advanced" && o.pdfScans ? " · readable scans" : "") +
      (o.mode === "advanced" && o.pdfSubset
        ? " · font subsetting where supported"
        : "")
    );
  if (k === "png" && o.pngExact)
    return (
      label +
      "Exact PNG" +
      (o.strip ? " · strip text" : "") +
      (pngResizeConflict(o) ? " · resize ignored" : " · original dimensions")
    );
  return (
    label +
    quality(o.imageQ) +
    " · " +
    (o.width || o.height
      ? (o.lock ? "Fit " : "Stretch ") +
        (o.width || "auto") +
        " × " +
        (o.height || "auto")
      : goal && o.shrink && !o.max
        ? "original start"
        : cap(o.max)) +
    (goal && o.shrink ? " · resize allowed" : "")
  );
}
export type Report = {
  attempts: number;
  actualQuality?: number;
  before?: string;
  after?: string;
  detail?: string;
  miss?: boolean;
};
