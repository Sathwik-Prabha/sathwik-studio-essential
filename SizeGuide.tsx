import { useEffect, useState } from "react";
import { estimate, isImage, size, display, percent, type Job } from "./queue";
import {
  defaults,
  quickPDFOptions,
  quickQuality,
  type Options,
  type SizeRange,
} from "./settings";

// Keep cold locale setup out of the completion render.
export const byteCount = new Intl.NumberFormat().format;

function reason(j: Job, o: Options) {
  if (o.mode === "target")
    return "Requested target · actual size after compression";
  if (j.kind === "pdf" && o.mode !== "quick")
    return "Final size depends on embedded PDF content.";
  if (j.kind === "png" && o.pngExact)
    return "Lossless savings depend on the source.";
  if (
    isImage(j) &&
    (!Number.isInteger(o.imageQ) ||
      o.imageQ < 20 ||
      o.imageQ > 95 ||
      [o.width, o.height].some(
        (n) => !Number.isInteger(n) || n > 12000 || n < (o.lock ? 0 : 1),
      ))
  )
    return "Check image settings.";
  return "";
}
type Prediction = { key: string; range: SizeRange | null };
const rangeLabel = ({ low, high }: SizeRange) =>
  size(low) === size(high) ? "≈ " + size(high) : size(low) + "–" + size(high);
export function useSizes(
  jobs: Job[],
  shared: Options,
  paused = false,
  q: number | null = null,
  limit = false,
) {
  const [results, set] = useState<Record<number, Prediction>>({});
  const rows = jobs.map((j) => {
    const base = j.custom ?? shared;
    const quick = {
      ...defaults,
      imageQ: quickQuality(j.kind, q),
      max: limit ? 1920 : 0,
    };
    const o =
      base.mode !== "quick"
        ? base
        : j.kind === "pdf"
          ? quickPDFOptions(quick, q)
          : quick;
    const note = reason(j, o);
    const key = JSON.stringify([
      j.id,
      note || [o.imageQ, o.max, o.width, o.height, o.lock, o.pdfMax, o.pdfQ],
    ]);
    const range = results[j.id]?.key === key ? results[j.id].range : undefined;
    return {
      j,
      o,
      key,
      range,
      note:
        note ||
        (range === null
          ? j.kind === "pdf"
            ? "Actual size after compression."
            : "Estimate unavailable."
          : ""),
      pending: !note && range === undefined,
    };
  });
  // Keys change in the same render as the controls, before effect cleanup.
  const signature = paused ? "paused" : JSON.stringify(rows.map((r) => r.key));
  useEffect(() => {
    if (paused) return;
    const work = rows.filter((r) => r.pending);
    if (!work.length) return;
    let stop: (() => void) | undefined,
      disposed = false;
    function next() {
      const row = work.shift();
      if (!row || disposed) return;
      const { j, o, key } = row;
      stop = estimate(j, o, (range) => {
        if (disposed) return;
        set((old) => ({
          ...Object.fromEntries(
            rows
              .filter((r) => old[r.j.id]?.key === r.key)
              .map((r) => [r.j.id, old[r.j.id]]),
          ),
          [j.id]: { range, key },
        }));
        queueMicrotask(next);
      });
    }
    const timer = setTimeout(next, 350);
    return () => {
      disposed = true;
      clearTimeout(timer);
      stop?.();
    };
  }, [signature]);
  return rows;
}
type Rows = ReturnType<typeof useSizes>;
export function estimateLine(row: Rows[number]) {
  if (row.o.mode === "target") return null;
  if (row.note) return row.note;
  if (!row.range) return "Estimating…";
  return (
    <span data-estimate={row.range.high}>
      Est. {rangeLabel(row.range)} · sample
      {row.range.high >= row.j.file.size ? " · may stay unchanged" : ""}
    </span>
  );
}
export function SizeGuide({ rows }: { rows: Rows }) {
  const known = rows.filter((r) => r.range);
  const total = rows.reduce((n, r) => n + r.j.file.size, 0);
  const output = known.reduce(
    (total, row) => ({
      low: total.low + row.range!.low,
      high: total.high + row.range!.high,
    }),
    { low: 0, high: 0 },
  );
  const missing = rows.length - known.length;
  const pending = rows.some((r) => r.pending);
  const larger = known.some((r) => r.range!.high >= r.j.file.size);
  const sampledScans = known.some((r) => r.j.kind === "pdf");
  const pdfFallback =
    !output.high && !pending && rows.every((row) => row.j.kind === "pdf");
  const detail = pdfFallback
    ? ""
    : missing
      ? pending
        ? "Sampling files · actual sizes appear after compression"
        : rows.length === 1
          ? rows[0].note || "Size depends on content."
          : known.length
            ? "Estimate covers " +
              known.length +
              " of " +
              rows.length +
              " files only"
            : "Final sizes appear after compression"
      : sampledScans
        ? "Based on sampled scans · actual size may vary"
        : (larger
            ? "May stay unchanged"
            : "Est. saving " + display(percent(total, output.high))) +
          " · " +
          "sampled";
  const label = output.high
    ? missing
      ? "Est. subtotal"
      : "Estimated size"
    : "";
  const value = output.high
    ? rangeLabel(output)
    : pending
      ? "Estimating…"
      : pdfFallback
        ? rows.length === 1
          ? "Compress this PDF to see its exact download size."
          : "Compress these PDFs to see their exact download sizes."
        : "Size unknown";
  const [spoken, speak] = useState("");
  useEffect(() => {
    if (pending || !total) {
      if (spoken) speak("");
      return;
    }
    const t = setTimeout(() => speak([label, value, detail].join(" ")), 500);
    return () => clearTimeout(t);
  }, [label, value, detail, pending, total]);
  if (!total) return null;
  return (
    <div className="sizeGuide">
      <div className="sizePair">
        <span>
          Original <b title={byteCount(total) + " bytes"}>{size(total)}</b>
        </span>
        <strong
          data-estimate-low={output.high ? output.low : undefined}
          data-estimate-high={output.high || undefined}
        >
          {label} {value}
        </strong>
      </div>
      {detail && <div className="sizeDetail">{detail}</div>}
      <span className="spoken" role="status" aria-atomic="true">
        {spoken}
      </span>
    </div>
  );
}
