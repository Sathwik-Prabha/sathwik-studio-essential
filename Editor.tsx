import { byteCount, SizeGuide, useSizes } from "./SizeGuide";
import { useState } from "react";
import {
  maximumPDF,
  readablePDF,
  compactScanPDF,
  pngResizeConflict,
  type Options,
} from "./settings";
import { isImage, type Job } from "./queue";

export function Editor({
  job,
  initial,
  jobs,
  save,
  inherit,
}: {
  job?: Job;
  initial: Options;
  jobs: Job[];
  save: (o: Options) => void;
  inherit: () => void;
}) {
  const [o, set] = useState(initial);
  const update = (patch: Partial<Options>) => set({ ...o, ...patch });
  const [unit, changeUnit] = useState(initial.bytes >= 1e6 ? 1e6 : 1000);
  const goal = o.mode === "target";
  const relevant = job ? [job] : jobs;
  const candidates = job
    ? [{ ...job, custom: undefined }]
    : jobs.filter((j) => !j.custom);
  const rows = useSizes(candidates, o, goal);
  const anchors = [
    1000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000, 5000000,
    10000000, 20000000, 50000000,
  ];
  const end = (anchors.length - 1) * 100;
  const bounded = Math.min(50e6, Math.max(1000, o.bytes));
  const segment = anchors.findIndex((n) => n >= bounded);
  const position =
    segment <= 0
      ? 0
      : 100 *
        (segment -
          1 +
          (bounded - anchors[segment - 1]) /
            (anchors[segment] - anchors[segment - 1]));
  function slide(n: number) {
    const i = Math.min(Math.floor(n / 100), anchors.length - 2);
    update({
      bytes: Math.round(
        anchors[i] + ((n - i * 100) * (anchors[i + 1] - anchors[i])) / 100,
      ),
    });
  }
  const image = !relevant.length || relevant.some(isImage),
    pdf = !relevant.length || relevant.some((j) => j.kind === "pdf");
  const png = !relevant.length || relevant.some((j) => j.kind === "png");
  const onlyExact =
    o.pngExact &&
    relevant.length > 0 &&
    relevant.filter(isImage).every((j) => j.kind === "png");
  function cap(key: "max" | "pdfMax") {
    return (
      <label>
        Longest edge
        <select
          name={key}
          value={o[key]}
          onChange={(e) =>
            update({
              [key]: +e.target.value,
              ...(key === "max" ? { width: 0, height: 0, lock: true } : {}),
            })
          }
        >
          <option value="0">Original resolution</option>
          {(key === "pdfMax"
            ? [3840, 2560, 1920, 1680, 1280, 960, 640, 320]
            : [3840, 2560, 1920, 1280, 960, 640]
          ).map((n) => (
            <option key={n} value={n}>
              {n} px maximum
            </option>
          ))}
        </select>
      </label>
    );
  }
  function check(key: "lock" | "shrink" | "pngExact" | "strip", label: string) {
    return (
      <label className="check">
        <input
          type="checkbox"
          name={key}
          checked={o[key]}
          onChange={(e) =>
            update({
              [key]: e.target.checked,
              ...(key === "lock" && !e.target.checked ? { max: 0 } : {}),
            })
          }
        />
        {label}
      </label>
    );
  }
  function quality(key: "imageQ" | "pdfQ") {
    return (
      <div className="fine">
        <label htmlFor={key}>{goal ? "Minimum quality" : "Quality"} (%)</label>
        <input
          type="range"
          aria-valuetext={o[key] + "% quality"}
          aria-label={
            key === "imageQ" ? "Image quality slider" : "PDF quality slider"
          }
          min={20}
          max={95}
          value={Math.max(20, o[key])}
          onChange={(e) => update({ [key]: Number(e.target.value) })}
        />
        <input
          type="number"
          id={key}
          name={key}
          min="20"
          max="95"
          required
          value={o[key] || ""}
          onChange={(e) => update({ [key]: +e.target.value })}
        />
      </div>
    );
  }
  return (
    <form
      className="editor"
      onInvalid={(e) => {
        const group = (e.target as HTMLElement).closest("details");
        if (group) group.open = true;
      }}
      onSubmit={(e) => {
        e.preventDefault();
        save(o);
      }}
    >
      <h2>{job ? "File settings" : "Shared settings"}</h2>
      <p>
        {job
          ? job.file.name
          : "Applies to ready files without individual settings."}
      </p>
      <div className="modes">
        {(["target", "advanced"] as const).map((mode) => (
          <button
            type="button"
            key={mode}
            aria-pressed={o.mode === mode}
            onClick={() => update({ mode })}
          >
            {mode === "target" ? "Target file size" : "Advanced settings"}
          </button>
        ))}
      </div>
      {!goal && <SizeGuide rows={rows} />}
      {goal && (
        <>
          <p>
            Set a limit for each file. Very small targets can blur detail or be
            impossible.
          </p>
          <label className="targetRange">
            <span>
              Requested per file{" "}
              <strong id="requested-size">{byteCount(o.bytes)} B</strong>
            </span>
            <input
              type="range"
              aria-label="Requested bytes per file"
              aria-describedby="requested-size"
              min={0}
              max={end}
              step="any"
              value={position}
              aria-valuetext={byteCount(o.bytes) + " bytes per file"}
              onKeyDown={(e) => {
                const delta = (
                  {
                    ArrowUp: 1,
                    ArrowRight: 1,
                    ArrowLeft: -1,
                    ArrowDown: -1,
                  } as Record<string, number>
                )[e.key];
                if (delta) {
                  e.preventDefault();
                  update({
                    bytes: Math.min(50e6, Math.max(1000, o.bytes + delta)),
                  });
                }
              }}
              onChange={(e) => slide(Math.round(+e.target.value))}
            />
            <small>1 KB – 50 MB · Arrow keys adjust one byte</small>
          </label>
          <div className="chips">
            {[20, 50, 100, 200, 500, 1000].map((n) => (
              <button
                type="button"
                key={n}
                aria-pressed={o.bytes === n * 1000}
                onClick={() => {
                  changeUnit(n === 1000 ? 1e6 : 1000);
                  update({ bytes: n * 1000 });
                }}
              >
                {n === 1000 ? "1 MB" : n + " KB"}
              </button>
            ))}
          </div>
          <div className="fields">
            <label>
              Custom size
              <input
                required
                type="number"
                name="bytes"
                inputMode="decimal"
                min={1000 / unit}
                max={50e6 / unit}
                step={1 / unit}
                value={o.bytes / unit || ""}
                onChange={(e) =>
                  update({ bytes: Math.round(+e.target.value * unit) })
                }
              />
            </label>
            <label>
              Unit
              <select
                value={unit}
                onChange={(e) => {
                  const u = +e.target.value;

                  changeUnit(u);
                }}
              >
                <option value={1000}>KB</option>
                <option value={1000000}>MB</option>
              </select>
            </label>
          </div>
          <label>
            Target policy
            <select
              name="policy"
              value={o.strict ? "strict" : "approx"}
              onChange={(e) => update({ strict: e.target.value === "strict" })}
            >
              <option value="strict">Strict maximum</option>
              <option value="approx">Approximate · keep best effort</option>
            </select>
          </label>
          <p>
            {byteCount(o.bytes)} bytes per file.{" "}
            {o.strict
              ? "Oversize results are withheld."
              : "If the target is missed, a smaller file above the limit can still be downloaded."}{" "}
            Only smaller files are offered.
          </p>
        </>
      )}
      {image && (
        <details open={!goal && image && !pdf}>
          <summary>Images</summary>
          {png && check("pngExact", "Lossless PNG · keep original pixels")}
          {png && o.pngExact && (
            <>
              <p role="status">
                Lossless savings depend on the source. Exact PNG preserves
                original dimensions and cannot resize images.
                {pngResizeConflict(o) &&
                  " Resize settings will be ignored for exact PNGs. Turn off lossless PNG to resize them."}
              </p>
              {check("strip", "Remove PNG text and time metadata")}
            </>
          )}
          {!onlyExact && (
            <>
              <div className="fields">
                {quality("imageQ")}
                {cap("max")}
              </div>
              <div className="fields">
                {(["width", "height"] as const).map((key) => (
                  <label key={key}>
                    {key === "width" ? "Width" : "Height"} (px)
                    <input
                      type="number"
                      placeholder="Auto"
                      name={key}
                      min="1"
                      max="12000"
                      required={!o.lock}
                      value={o[key] || ""}
                      onChange={(e) =>
                        update({ max: 0, [key]: +e.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
              {check("lock", "Lock aspect ratio")}
              <p>
                {o.lock
                  ? "Custom dimensions fit inside the box."
                  : "Unlocked dimensions can stretch the image."}{" "}
                No enlargement. Re-encoding is lossy and removes original
                metadata. PNG retains alpha.
              </p>
              {goal &&
                check("shrink", "Allow further resizing down to 25% per side")}
            </>
          )}
        </details>
      )}
      {pdf && (
        <details open={!goal && pdf && !image}>
          <summary>PDF documents</summary>
          {!goal && (
            <div className="chips">
              {[95, 75, 45].map((n, i) => (
                <button
                  type="button"
                  key={n}
                  aria-pressed={!o.pdfSubset && !o.pdfScans && o.pdfQ === n}
                  onClick={() =>
                    update({
                      pdfQ: n,
                      pdfSubset: false,
                      pdfScans: false,
                      pdfMax: o.pdfSubset || o.pdfScans ? 0 : o.pdfMax,
                    })
                  }
                >
                  {["Maximum quality", "Balanced", "Small file"][i]}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={o.pdfSubset}
                onClick={() => update(maximumPDF)}
              >
                Maximum savings
              </button>
              <button
                type="button"
                aria-pressed={!!o.pdfScans && o.pdfMax === readablePDF.pdfMax}
                onClick={() => update(readablePDF)}
              >
                Readable scans
              </button>
              <button
                type="button"
                aria-pressed={
                  !!o.pdfScans && o.pdfMax === compactScanPDF.pdfMax
                }
                onClick={() => update(compactScanPDF)}
              >
                Compact scans · 960 px
              </button>
            </div>
          )}
          <div className="fields">
            {quality("pdfQ")}
            {cap("pdfMax")}
          </div>
          {!goal && o.pdfSubset && (
            <p>
              Maximum savings subsets supported embedded fonts and reduces image
              resolution. Text stays selectable where the original has
              selectable text. Check diagrams and scans before sharing.
            </p>
          )}
          {!goal && o.pdfScans && (
            <p>
              Readable scans processes eligible JPEG scans one at a time using a
              higher document processing budget. Check small handwriting and
              diagram labels in the result.
            </p>
          )}
          <p>
            Applies to eligible embedded RGB JPEGs on all pages. Text is never
            rasterized. Scans can lose detail. Signed, password-protected and
            specialist PDFs are unsupported.
          </p>
        </details>
      )}
      <p>
        {goal && image && !onlyExact && (
          <>Minimum image quality is {o.imageQ}%. </>
        )}
        {goal && pdf && <>Minimum PDF JPEG quality is {o.pdfQ}%. </>}
        {image && !onlyExact && "Re-encoding can discard metadata."}
      </p>
      <div className="apply">
        <button type="button" onClick={inherit}>
          {job ? "Use shared" : "Use Quick"}
        </button>
        <button className="primary" type="submit">
          Apply settings
        </button>
      </div>
    </form>
  );
}
