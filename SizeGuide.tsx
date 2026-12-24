import { useEffect, useState } from "react";
import { estimate, isImage, size, display, percent, type Job } from "./queue";
import { defaults, type Options } from "./settings";

// Keep cold locale setup out of the completion render.
export const byteCount = new Intl.NumberFormat().format;

function reason(j: Job, o: Options) {
  if (o.mode === "target")
    return "Requested target · actual size after compression";
  if (j.kind === "pdf") return "Final size depends on embedded PDF content.";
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
type Prediction = { key: string; bytes: number };
export function useSizes(
  jobs: Job[],
  shared: Options,
  paused = false,
  q = 75,
  limit = false,
) {
  const [results, set] = useState<Record<number, Prediction>>({});
  const rows = jobs.map((j) => {
    const base = j.custom ?? shared;
    const o =
      base.mode === "quick"
        ? {
            ...defaults,
            imageQ: q,
            max: limit ? 1920 : 0,
          }
        : base;
    const note = reason(j, o);
    const key = JSON.stringify([
      j.id,
      note || [o.imageQ, o.max, o.width, o.height, o.lock],
    ]);
    const bytes = results[j.id]?.key === key ? results[j.id].bytes : undefined;
    return {
      j,
      o,
      key,
      bytes,
      note: note || (bytes === 0 ? "Estimate unavailable." : ""),
      pending: !note && bytes === undefined,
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
      stop = estimate(j, o, (bytes) => {
        if (disposed) return;
        set((old) => ({
          ...Object.fromEntries(
            rows
              .filter((r) => old[r.j.id]?.key === r.key)
              .map((r) => [r.j.id, old[r.j.id]]),
          ),
          [j.id]: { bytes, key },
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
  if (!row.bytes) return "Estimating…";
  return (
    <span data-estimate={row.bytes}>
      Est. ≈ {size(row.bytes)} · sample
      {row.bytes >= row.j.file.size ? " · may stay unchanged" : ""}
    </span>
  );
}
export function SizeGuide({ rows }: { rows: Rows }) {
  const known = rows.filter((r) => r.bytes);
  const total = rows.reduce((n, r) => n + r.j.file.size, 0);
  const output = known.reduce((n, r) => n + r.bytes!, 0);
  const missing = rows.length - known.length;
  const pending = rows.some((r) => r.pending);
  const larger = known.some((r) => r.bytes! >= r.j.file.size);
  const detail = missing
    ? pending
      ? "Sampling images · final sizes appear after compression"
      : rows.length === 1
        ? rows[0].note || "Size depends on content."
        : known.length
          ? "Estimate covers " +
            known.length +
            " of " +
            rows.length +
            " files only"
          : "Final sizes appear after compression"
    : (larger
        ? "May stay unchanged"
        : "Est. saving " + display(percent(total, output))) +
      " · " +
      "sampled";
  const label = output ? (missing ? "Est. subtotal" : "Estimated") : "";
  const value = output
    ? "≈ " + size(output)
    : pending
      ? "Estimating…"
      : rows.every((row) => row.j.kind === "pdf")
        ? "Final size after compression"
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
        <strong>
          {label} {value}
        </strong>
      </div>
      <div className="sizeDetail">{detail}</div>
      <span className="spoken" role="status" aria-atomic="true">
        {spoken}
      </span>
    </div>
  );
}
