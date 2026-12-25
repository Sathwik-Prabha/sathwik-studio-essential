import { byteCount, SizeGuide, useSizes, estimateLine } from "./SizeGuide";
import { Editor } from "./Editor";
import { currentInfoPage, infoOrigin, InfoLinks, SiteInfo } from "./SiteInfo";
import {
  defaults,
  description,
  maximumPDF,
  compactScanPDF,
  quickQuality,
  readablePDF,
  sharperScanPDF,
  target,
  type Options,
} from "./settings";
import { configure } from "./queue";
import { createRoot } from "react-dom/client";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { MotionConfig, motion, animate } from "motion/react";
import {
  ShieldCheck,
  CircleHelp,
  SlidersHorizontal,
  ArrowDownToLine,
  Play,
  ChevronRight,
  Image as Picture,
  FileText,
  X,
  RotateCcw,
  Columns2,
  CheckCircle2,
  CircleAlert,
  Zap,
  Target,
  Settings2,
  ZoomIn,
  ZoomOut,
  LockKeyhole,
  Info,
  Minimize2,
  ArrowRight,
  FileArchive,
  Sun,
  Moon,
  Trash2,
} from "lucide-react";
import { Stage, useReducedMotion } from "./Stage";
import { Thumb, useURL } from "./Art";
import {
  add,
  dispose,
  archive,
  useZip,
  cancelArchive,
  canStrengthen,
  tryStronger,
  asset,
  busy,
  cancel,
  display,
  download,
  downloadGroup,
  cancelPendingDownloads,
  usePendingDownloads,
  isImage,
  percent,
  remove,
  retry,
  size,
  start,
  useJobs,
  type Job,
} from "./queue";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import "./controls.css";
import "./studio.css";
const hasEmbeddedSamples = asset("Alpine.jpg").startsWith("data:");
const commonTargets = [20, 50, 100, 200, 500, 1000];
const info = [
  {
    name: "Images",
    detail: "JPG, PNG, WebP",
    Icon: Picture,
    body: "Re-encoding can soften text, reduce colors and change profiles. JPEG orientation is applied to the pixels. Original EXIF, GPS and timestamps are not copied by the canvas encoder. Exact PNG keeps original pixels, profiles and metadata unless you choose to remove PNG text and time. This does not remove all private data. A center sample estimates encoded size. Screenshots and uneven detail can skew the estimate. Quality is an encoder setting, not a savings percentage. Still images only, up to 24 MP (12 MP for PNG) and 12,000 pixels per side.",
  },
  {
    name: "Documents",
    detail: "PDF",
    Icon: FileText,
    body: "PDF objects are repacked, raw streams are compressed and eligible RGB JPEG photos are re-encoded at your quality setting. Pages are never flattened. Document properties, links, comments and identifying information may remain. Large or complex structures can exceed safety limits. Signed, protected, interactive and specialist documents can be refused. No PDF/A or PDF/UA guarantee. Check scans before sharing. Optimized or text-only PDFs may stay the same size.",
  },
];
function Savings({ value }: { value: number }) {
  const played = useRef(false),
    ref = useRef<HTMLSpanElement>(null),
    reduced = useReducedMotion();
  useEffect(() => {
    if (reduced || played.current) {
      if (ref.current) ref.current.textContent = display(value);
      played.current = true;
      return;
    }
    played.current = true;
    const a = animate(0, value, {
      duration: 0.66,
      ease: "easeOut",
      onUpdate: (v) => {
        if (ref.current) ref.current.textContent = display(v);
      },
    });
    return () => a.stop();
  }, [value, reduced]);
  return (
    <span className="saved">
      <ArrowDownToLine />
      <span aria-hidden="true" ref={ref}>
        {display(value)}
      </span>
      <span className="spoken">{display(value)} saved</span>
    </span>
  );
}
function Dimensions({ job }: { job: Job }) {
  if (!job.out || !job.report?.before || !job.report.after) return null;
  return (
    <span>
      {job.report.before} → {job.report.after}
    </span>
  );
}
function Comparison({ job }: { job: Job }) {
  const [zoom, enlarge] = useState(false);
  const [split, move] = useState(50),
    left = useURL(job.file),
    right = useURL(job.out!);
  return (
    <>
      <h2>Compare images</h2>
      <p>{job.file.name}</p>
      <p>
        <Dimensions job={job} />
      </p>
      <div className="inspection">
        <span>Original</span>
        <button aria-pressed={zoom} onClick={() => enlarge(!zoom)}>
          {zoom ? <ZoomOut /> : <ZoomIn />}
          {zoom ? "Fit image" : "2× center"}
        </button>
        <span>Compressed</span>
      </div>
      <div className={"compare" + (zoom ? " zoom" : "")}>
        <div className="original">
          <img src={left || undefined} alt="Original" />
        </div>
        <div
          className="reveal"
          style={{ clipPath: "inset(0 0 0 " + split + "%)" }}
        >
          <img src={right || undefined} alt="Compressed" />
        </div>
        <span style={{ left: split + "%" }}>
          <Columns2 />
        </span>
        <input
          aria-label="Before and after divider"
          aria-valuetext={
            split + "% original, " + (100 - split) + "% compressed"
          }
          type="range"
          value={split}
          onChange={(e) => move(+e.target.value)}
        />
      </div>
      <div className="line">
        <strong>Before · {size(job.file.size)}</strong>
        <strong>After · {size(job.out!.size)}</strong>
      </div>
      <p className="compare-note">
        {display(percent(job.file.size, job.out!.size))} saved · Drag the
        divider or use the arrow keys.
      </p>
      <button
        className="primary"
        onClick={() => download(job.out!, job.out!.name)}
      >
        <ArrowDownToLine />
        Download image
      </button>
    </>
  );
}
function eligibleOriginal(j: Job) {
  return j.state === "same" && !j.report?.miss && !!j.kind;
}
// Preserve original bytes. Restrict suggested names, including ZIP entries, to the validated format.
function originalCopy(j: Job) {
  const raw = j.file.name.replace(
    /[\\/:*?"<>|\p{Cc}\u202a-\u202e\u2066-\u2069]/gu,
    "_",
  );
  const ext = raw.split(".").pop()!;
  const suffix =
    ext.toLowerCase() === j.kind ||
    (j.kind === "jpg" && ext.toLowerCase() === "jpeg")
      ? ext
      : j.kind;
  const base =
    Array.from(raw.replace(/\.[^.]*$/, ""))
      .slice(0, 120)
      .join("") || "original";
  return new File([j.file], base + "." + suffix, { type: j.file.type });
}
function App() {
  const [infoPage, setInfoPage] = useState(currentInfoPage);
  useEffect(() => {
    const onNavigate = () => setInfoPage(currentInfoPage());
    window.addEventListener("hashchange", onNavigate);
    return () => window.removeEventListener("hashchange", onNavigate);
  }, []);
  const lastInfo = useRef<ReturnType<typeof currentInfoPage>>(undefined);
  const returnLink = useRef<ReturnType<typeof infoOrigin>>(undefined);
  useEffect(() => {
    if (infoPage) {
      returnLink.current = infoOrigin();
      window.scrollTo(0, 0);
      document.getElementById("info-title")?.focus({ preventScroll: true });
    } else if (lastInfo.current) {
      const link = returnLink.current
        ? document.querySelector<HTMLAnchorElement>(
            `.site-footer a[href="#${returnLink.current}"]`,
          )
        : null;
      if (link) {
        link.focus({ preventScroll: true });
        link.scrollIntoView({ block: "nearest" });
      } else {
        window.scrollTo(0, 0);
        document
          .getElementById("compressor-title")
          ?.focus({ preventScroll: true });
      }
    }
    lastInfo.current = infoPage;
  }, [infoPage]);
  const [shared, share] = useState<Options>(defaults),
    [editor, edit] = useState<{ job?: Job; initial: Options } | null>(null);
  const [q, quality] = useState<number | null>(null),
    [limit, resize] = useState(false),
    [drag, over] = useState(false),
    [message, alert] = useState(""),
    [modal, open] = useState<number | Job | null>(null),
    [loading, load] = useState(false),
    [includedBatch, includeBatch] = useState(""),
    [comparing, compareFiles] = useState(false),
    [archiveResult, setArchiveResult] = useState<{ batch: string } | null>(
      null,
    ),
    zipState = useZip(),
    zipping = zipState !== "idle",
    [dark, theme] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      request.current?.abort();
      dispose();
    },
    [],
  );
  const input = useRef<HTMLInputElement>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const dialogScroll = useRef<number>(0);
  const jobs = useJobs(),
    downloadsWaiting = usePendingDownloads(),
    ready = jobs.filter((j) => j.state === "ready"),
    running = jobs.some(busy),
    checking = comparing || jobs.some((j) => j.state === "detect"),
    finished = jobs.filter((j) => j.state === "done"),
    outputs = finished.map((j) => j.out!),
    fixed = running || loading || zipping || checking;
  const total = jobs.reduce((n, j) => n + j.file.size, 0),
    final = jobs.reduce((n, j) => n + (j.out || j.file).size, 0);
  const saving = total ? percent(total, final) : 0;
  const choose = () => {
    if (!fixed) input.current?.click();
  };
  const sizes = useSizes(
    ready,
    shared,
    running || checking || !!editor,
    q,
    limit,
  );
  const showSizes = ready.length > 0 && !checking && !running;
  const quickFiles = ready.filter((j) => !j.custom);
  const sliderQuality = quickQuality(
    quickFiles.length &&
      quickFiles.every(({ kind }) => quickQuality(kind, null) === 65)
      ? "jpg"
      : "",
    q,
  );
  useLayoutEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    if (modal !== null || editor) {
      if (!panel.open) {
        dialogScroll.current = window.scrollY;
        panel.showModal();
      }
    } else if (panel.open) {
      panel.close();
      window.scrollTo({ top: dialogScroll.current, behavior: "instant" });
    }
  }, [modal, editor]);
  function closeDialog() {
    edit(null);
    open(null);
  }
  async function pick(files: File[], sampleRequest?: AbortController) {
    if (!files.length || (request.current && request.current !== sampleRequest))
      return;
    const controller = sampleRequest ?? new AbortController();
    request.current = controller;
    compareFiles(true);
    const timer = window.setTimeout(() => {
      if (request.current !== controller || controller.signal.aborted) return;
      controller.abort();
      alert("File check timed out. Try selecting the files again.");
    }, 30_000);
    try {
      const message = await add(files, controller.signal);
      if (!controller.signal.aborted) alert(message);
    } catch {
      if (!controller.signal.aborted)
        alert("Could not compare files. Select them again.");
    } finally {
      clearTimeout(timer);
      if (request.current === controller) {
        compareFiles(false);
        if (!sampleRequest) request.current = null;
      }
    }
  }
  function cancelSelection() {
    request.current?.abort();
    request.current = null;
    compareFiles(false);
    load(false);
    alert("File selection canceled.");
  }
  async function samples() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    load(true);
    try {
      const files = await Promise.all(
        ["Alpine.jpg", "Field notes.pdf"].map(async (name) => {
          const r = await fetch(asset(name), { signal });
          if (!r.ok) throw Error();
          const blob = await r.blob();
          return new File([blob], name, { type: blob.type });
        }),
      );
      if (!signal.aborted) await pick(files, controller);
    } catch {
      if (signal.aborted) return;
      alert(
        "Sample files could not load. Try choosing files from this device.",
      );
    } finally {
      if (request.current === controller) {
        request.current = null;
        load(false);
      }
    }
  }
  const unchanged = jobs.filter(eligibleOriginal);
  const batchKey = jobs
    .map((j) => [j.id, j.attempt, j.state].join("."))
    .join(",");
  const withOriginals = !!unchanged.length && includedBatch === batchKey;
  const selection = withOriginals
    ? jobs.filter((j) => j.out || eligibleOriginal(j))
    : finished;
  const selectedFiles = selection.map((j) => j.out ?? originalCopy(j));
  // Adding, removing or retrying files requires a fresh opt-in.
  useLayoutEffect(() => () => cancelPendingDownloads(true), [batchKey]);
  useEffect(() => {
    includeBatch("");
  }, [batchKey]);
  function downloadAll() {
    const used = new Set<string>();
    const files = selectedFiles.map((file) => {
      const dot = file.name.lastIndexOf(".");
      const stem = dot > 0 ? file.name.slice(0, dot) : file.name;
      const ext = dot > 0 ? file.name.slice(dot) : "";
      let name = file.name;
      for (let n = 2; used.has(name.toLowerCase()); n++)
        name = stem + " (" + n + ")" + ext;
      used.add(name.toLowerCase());
      return { file, name };
    });
    downloadGroup(files);
  }
  function batch() {
    const batch = finished.map((j) => j.id + "." + j.attempt).join(",");
    archive(selectedFiles, (error) => {
      if (!error) setArchiveResult({ batch });
      alert(error);
    });
  }
  const allDone =
    outputs.length && ready.length === 0 && !running && !checking && !loading;
  const label = running
    ? jobs.some((j) => busy(j) && !j.out)
      ? "Cancel compression"
      : "Finishing…"
    : allDone
      ? "Download file"
      : checking
        ? "Checking files…"
        : loading
          ? "Loading samples…"
          : jobs.length && !ready.length
            ? jobs.length >= 10
              ? "Review files"
              : "Choose more files"
            : "Compress files";
  const settled =
    jobs.length > 0 && !ready.length && !running && !checking && !loading;
  const missed = jobs.some((j) => j.report?.miss);
  const aboveLimit = finished.filter((j) => j.report?.miss).length;
  const complete = outputs.length === jobs.length && !missed;
  const mixed =
    unchanged.length > 0 &&
    outputs.length + unchanged.length === jobs.length &&
    !missed;
  const outputBytes = selectedFiles.reduce((sum, file) => sum + file.size, 0);
  function action() {
    if (running) cancel();
    else if (allDone && outputs.length === 1)
      download(outputs[0], outputs[0].name);
    else if (ready.length) {
      start(q, limit, shared);
      document.querySelector(".workspace")?.scrollIntoView({
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
        block: "nearest",
      });
    } else if (jobs.length >= 10) {
      document.querySelector(".queue")?.scrollIntoView({ block: "start" });
    } else choose();
  }
  return (
    <div
      className={"app" + (dark ? " dark" : "")}
      onDragOver={(e) => {
        e.preventDefault();
        if (!fixed) over(true);
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) over(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        over(false);
        if (infoPage) return;
        if (!fixed) pick(Array.from(e.dataTransfer.files));
        else alert("Finish or cancel this batch before adding more files.");
      }}
    >
      <header>
        <div className="wrap line">
          <div className="brand">
            <svg viewBox="0 0 40 40" aria-hidden>
              <defs>
                <linearGradient id="brand" x2=".25" y2="1">
                  <stop stopColor="#59acff" />
                  <stop offset="1" stopColor="#1155ed" />
                </linearGradient>
              </defs>
              <rect
                x="1"
                y="1"
                width="38"
                height="38"
                rx="12"
                fill="url(#brand)"
              />
              <path
                fill="white"
                d="M10 19L17 10H32L25 19ZM8 30L15 21H30L23 30Z"
              />
            </svg>
            <span>
              Sathwik <b>Studio</b>
            </span>
          </div>
          <div className="local">
            <LockKeyhole /> Local processing
          </div>
          <button
            className="help"
            aria-label="How it works"
            onClick={() => open(3)}
          >
            <CircleHelp />
            <span>How it works</span>
          </button>
          <span className="divider" />
          <button
            className="theme"
            type="button"
            role="switch"
            aria-checked={dark}
            aria-label="Dark mode"
            title={dark ? "Light mode" : "Dark mode"}
            onClick={() => theme((current) => !current)}
          >
            <span className="theme-track" aria-hidden="true">
              <span className="theme-thumb" />
              <Sun size={16} />
              <Moon size={16} />
            </span>
          </button>
        </div>
      </header>
      <main className="wrap" hidden={!!infoPage}>
        <div className="heading line">
          <div>
            <h1 id="compressor-title" tabIndex={-1}>
              File compressor
            </h1>
            <p>Compress images and PDFs directly in your browser.</p>
          </div>
          {hasEmbeddedSamples && (
            <button
              className="sample"
              aria-label="Try sample files"
              onClick={samples}
              disabled={fixed || jobs.length >= 10}
            >
              <Play />
              <span>Try sample files</span>
            </button>
          )}
        </div>
        <input
          hidden
          type="file"
          multiple
          accept=".jpg,.jpeg,.webp,.png,.pdf"
          ref={input}
          onChange={(e) => {
            pick(Array.from(e.target.files || []));
            e.target.value = "";
          }}
        />
        {message && (
          <div className="alert line" role="alert">
            {message}
            <button aria-label="Dismiss" onClick={() => alert("")}>
              <X />
            </button>
          </div>
        )}
        <div className="workspace">
          <Stage
            {...{ jobs, drag, choose, saving, archiveResult }}
            disabled={fixed || jobs.length >= 10}
          />
          <aside className={settled ? "results" : running ? "processing" : ""}>
            {settled ? (
              <div className="receipt" role="status">
                <h2>
                  {complete || mixed ? <CheckCircle2 /> : <CircleAlert />}
                  {mixed
                    ? outputs.length
                      ? outputs.length +
                        " compressed · " +
                        unchanged.length +
                        " unchanged"
                      : "No meaningful size reduction"
                    : complete
                      ? "Compression complete"
                      : missed
                        ? "Target missed"
                        : outputs.length
                          ? "Partial success"
                          : jobs.some((j) => j.state === "error")
                            ? "Compression failed"
                            : jobs.some((j) => j.state === "cancel")
                              ? "Compression canceled"
                              : "Originals kept"}
                </h2>
                <p>
                  {unchanged.length ? (
                    mixed ? (
                      "Originals kept where these settings didn’t save enough space."
                    ) : (
                      outputs.length +
                      " compressed · " +
                      unchanged.length +
                      " unchanged · check the other files below."
                    )
                  ) : (
                    <>
                      {outputs.length} of {jobs.length} ready to download
                    </>
                  )}
                </p>
                {selectedFiles.length > 0 && (
                  <dl>
                    <div>
                      <dt>Originals in queue</dt>
                      <dd>{size(total)}</dd>
                    </div>
                    <div>
                      <dt>
                        {unchanged.length
                          ? "Actual selected size"
                          : "Actual download size"}
                      </dt>
                      <dd>{size(outputBytes)}</dd>
                    </div>
                    <div>
                      <dt>Space saved</dt>
                      <dd>
                        {size(total - final)} · {display(saving)}
                      </dd>
                    </div>
                  </dl>
                )}
                {!mixed && (
                  <p>
                    {aboveLimit
                      ? aboveLimit +
                        (aboveLimit === 1
                          ? " download exceeds its target. "
                          : " downloads exceed their targets. ")
                      : !complete
                        ? "Review the queue for details. "
                        : ""}
                    {!unchanged.length && outputs.length !== jobs.length
                      ? "Only compressed files are included. "
                      : ""}
                    {jobs.some((j) => j.kind)
                      ? "Retry a file to change its settings."
                      : "Remove unsupported files and choose a valid input."}
                  </p>
                )}
              </div>
            ) : (
              <>
                <h2>
                  <SlidersHorizontal />
                  Compression settings
                </h2>
                <fieldset disabled={fixed}>
                  <legend className="modeTitle">Compression mode</legend>
                  <div className="modeWrap">
                    {shared.mode === "quick" ? (
                      <Zap />
                    ) : shared.mode === "target" ? (
                      <Target />
                    ) : (
                      <Settings2 />
                    )}
                    <select
                      aria-label="Compression mode"
                      className="mode"
                      value={shared.mode}
                      onChange={(e) => {
                        const mode = e.target.value as Options["mode"];
                        if (mode === "quick") share(defaults);
                        else if (mode === "target") share({ ...shared, mode });
                        else edit({ initial: { ...shared, mode } });
                      }}
                    >
                      <option value="quick">Quick compression</option>
                      <option value="target">Target file size</option>
                      <option value="advanced">Advanced settings</option>
                    </select>
                    <ChevronRight />
                  </div>
                  {shared.mode === "target" && (
                    <div className="target-controls">
                      <div className="target-label">
                        <span id="target-size-label">Target per file</span>
                        {!commonTargets.includes(shared.bytes / 1000) && (
                          <span>{byteCount(shared.bytes)} B</span>
                        )}
                      </div>
                      <div
                        className="target-sizes"
                        role="group"
                        aria-labelledby="target-size-label"
                      >
                        {commonTargets.map((kb) => (
                          <button
                            key={kb}
                            aria-pressed={shared.bytes === kb * 1000}
                            onClick={() =>
                              share({
                                ...shared,
                                bytes: kb * 1000,
                              })
                            }
                          >
                            {kb === 1000 ? "1 MB" : kb + " KB"}
                          </button>
                        ))}
                      </div>
                      <div
                        className="target-policy"
                        role="group"
                        aria-label="Target policy"
                        aria-describedby="target-policy-note"
                      >
                        {(["Strict maximum", "Approximate"] as const).map(
                          (policy) => (
                            <button
                              key={policy}
                              aria-pressed={
                                shared.strict === (policy === "Strict maximum")
                              }
                              onClick={() =>
                                share({
                                  ...shared,
                                  strict: policy === "Strict maximum",
                                })
                              }
                            >
                              {policy}
                            </button>
                          ),
                        )}
                      </div>
                      <p id="target-policy-note">
                        {shared.strict
                          ? "Files above the target are withheld."
                          : "A smaller file can still be downloaded if it exceeds the target."}
                      </p>
                    </div>
                  )}
                  {shared.mode === "quick" ? (
                    <>
                      {showSizes && <SizeGuide rows={sizes} />}
                      {ready.some((j) => j.kind === "pdf" && !j.custom) && (
                        <div className="overview">
                          <p>
                            Want a smaller scan? Try Compact or set a target
                            size.
                          </p>
                          <div className="scan-presets">
                            <button
                              onClick={() =>
                                edit({
                                  initial: {
                                    ...defaults,
                                    ...readablePDF,
                                    mode: "advanced",
                                    imageQ: q ?? defaults.imageQ,
                                    max: limit ? 1920 : 0,
                                  },
                                })
                              }
                            >
                              Readable PDF scans <ChevronRight aria-hidden />
                            </button>
                            {[
                              {
                                label: "Compact PDF scans · 960 px",
                                settings: compactScanPDF,
                              },
                              {
                                label: "Sharper PDF scans · 1280 px",
                                settings: sharperScanPDF,
                              },
                            ].map(({ label, settings }) => (
                              <button
                                key={label}
                                onClick={() =>
                                  share({
                                    ...defaults,
                                    ...settings,
                                    mode: "advanced",
                                    imageQ: q ?? defaults.imageQ,
                                    max: limit ? 1920 : 0,
                                  })
                                }
                              >
                                {label}
                              </button>
                            ))}
                            <button
                              onClick={() =>
                                edit({
                                  initial: {
                                    ...defaults,
                                    ...maximumPDF,
                                    mode: "advanced",
                                    imageQ: q ?? defaults.imageQ,
                                    max: limit ? 1920 : 0,
                                  },
                                })
                              }
                            >
                              Maximum PDF savings <ChevronRight aria-hidden />
                            </button>
                          </div>
                        </div>
                      )}
                      {ready.some((j) => !j.custom) && (
                        <div className="overview">
                          <button
                            onClick={() => share({ ...shared, mode: "target" })}
                          >
                            Target file size <ChevronRight aria-hidden />
                          </button>
                        </div>
                      )}
                      <div className="presetLabel">Compression level</div>
                      <div
                        className="presets"
                        role="group"
                        aria-label="Compression level"
                      >
                        {(["Light", "Balanced", "Strong"] as const).map(
                          (p, i) => {
                            const preset = [90, null, 45][i];
                            const selected = q === preset;
                            return (
                              <button
                                key={p}
                                aria-pressed={selected}
                                onClick={() => quality(preset)}
                              >
                                {selected && (
                                  <motion.i
                                    transition={{
                                      type: "spring",
                                      stiffness: 400,
                                      damping: 32,
                                    }}
                                    layoutId="active"
                                  />
                                )}
                                <span aria-hidden className="bars">
                                  {[0, 1, 2].map((n) => (
                                    <span
                                      key={n}
                                      style={{ opacity: n <= i ? 1 : 0.28 }}
                                    />
                                  ))}
                                </span>
                                {p}
                              </button>
                            );
                          },
                        )}
                      </div>
                      {!showSizes && (
                        <div className="line quality">
                          <label htmlFor="quality">Output quality</label>
                          <span>{q === null ? "By file type" : q + "%"}</span>
                        </div>
                      )}
                      <input
                        id="quality"
                        aria-label="Output quality"
                        aria-valuetext={
                          q === null
                            ? "Balanced, by file type"
                            : q + "% quality"
                        }
                        type="range"
                        min="20"
                        max="95"
                        step="1"
                        value={sliderQuality}
                        onChange={(e) => quality(+e.target.value)}
                        style={{
                          backgroundImage:
                            "linear-gradient(to right,var(--blue) " +
                            (sliderQuality - 20) / 0.75 +
                            "%,var(--track) 0)",
                        }}
                      />
                      <div className="line ticks">
                        <span>Smaller size</span>
                        {showSizes ? (
                          <b>
                            {q === null ? "By file type" : "Quality " + q + "%"}
                          </b>
                        ) : (
                          <span>Higher quality</span>
                        )}
                      </div>
                      {q === null && (
                        <p className="quick-profile">
                          JPEG/WebP 65% · PNG 75% · Detected PDF scans 1280 px
                        </p>
                      )}
                      <button
                        className="option"
                        role="switch"
                        aria-checked={limit}
                        onClick={() => resize(!limit)}
                      >
                        <span>
                          Limit resolution
                          <small>Cap images at 1920 px</small>
                        </span>
                        <b>
                          <motion.i layout />
                        </b>
                      </button>
                    </>
                  ) : shared.mode === "target" ? (
                    <div className="overview">
                      <button onClick={() => edit({ initial: shared })}>
                        Edit shared settings <ChevronRight aria-hidden />
                      </button>
                    </div>
                  ) : (
                    <div className="overview">
                      {showSizes &&
                        sizes.some((r) => r.o.mode !== "target") && (
                          <SizeGuide rows={sizes} />
                        )}
                      <h3>
                        {shared.pdfScans
                          ? "PDF scans · " +
                            (shared.pdfMax
                              ? shared.pdfMax + " px"
                              : "original resolution")
                          : "Custom compression"}
                      </h3>
                      <p>Settings adapt to each format.</p>
                      <button onClick={() => edit({ initial: shared })}>
                        Edit shared settings <ChevronRight />
                      </button>
                      <p>
                        Use File settings in the queue to override one file.
                        Originals are optional when a file stays unchanged.
                      </p>
                    </div>
                  )}
                </fieldset>
              </>
            )}
            {settled &&
              unchanged.length > 0 &&
              unchanged.length + outputs.length > 1 && (
                <div className="original-choice">
                  <label>
                    <input
                      type="checkbox"
                      checked={withOriginals}
                      disabled={zipping}
                      onChange={(e) => {
                        cancelPendingDownloads(true);
                        includeBatch(e.target.checked ? batchKey : "");
                        setArchiveResult(null);
                      }}
                    />
                    Include unchanged originals in Download All and ZIP
                  </label>
                  <p>
                    Originals keep their metadata. {selectedFiles.length}{" "}
                    selected.
                  </p>
                </div>
              )}
            {settled && unchanged.length === 1 && !outputs.length ? (
              <button
                className="primary"
                onClick={() => {
                  const file = originalCopy(unchanged[0]);
                  download(file, file.name);
                }}
              >
                <ArrowDownToLine />
                Download original
              </button>
            ) : settled && outputs.length + unchanged.length > 1 ? (
              <div className="downloads">
                <h3>
                  {selectedFiles.length
                    ? "Download files"
                    : "Select originals above to download"}
                </h3>
                <div
                  className="file-options"
                  role="group"
                  aria-label="Individual downloads"
                >
                  {selection.map((job, i) => {
                    const file = selectedFiles[i];
                    return (
                      <button
                        key={job.id}
                        className="file-download"
                        title={file.name}
                        onClick={() => download(file, file.name)}
                      >
                        <ArrowDownToLine aria-hidden />
                        <span className="spoken">Download file {i + 1} </span>
                        <bdi dir="auto">
                          {!job.out && "Original · "}
                          {job.file.name}
                        </bdi>
                        <span>{size(file.size)}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="bulk-actions">
                  <button
                    className="separate-all"
                    disabled={downloadsWaiting || !selectedFiles.length}
                    aria-describedby="download-help"
                    onClick={downloadAll}
                  >
                    <ArrowDownToLine aria-hidden />
                    Download All
                  </button>
                  <button
                    className="zip-option"
                    disabled={
                      downloadsWaiting || zipping || !selectedFiles.length
                    }
                    onClick={batch}
                  >
                    <FileArchive aria-hidden />
                    {zipping
                      ? zipState === "queued"
                        ? "ZIP queued"
                        : "Preparing ZIP…"
                      : "Download ZIP"}
                  </button>
                </div>
                <p id="download-help" role="status">
                  {downloadsWaiting
                    ? "Waiting briefly before requesting more downloads…"
                    : "Download All saves separate files. If prompted, allow multiple downloads or save files individually above."}
                </p>
              </div>
            ) : (
              <button
                className={"primary" + (running ? " stop" : "")}
                disabled={
                  loading ||
                  (zipping && !running) ||
                  checking ||
                  !!(running && !jobs.some((j) => busy(j) && !j.out))
                }
                onClick={action}
              >
                {running ? (
                  <X />
                ) : allDone ? (
                  <ArrowDownToLine />
                ) : (
                  <Minimize2 />
                )}
                {zipping && !running
                  ? zipState === "queued"
                    ? "ZIP queued"
                    : "Preparing ZIP…"
                  : !jobs.length && !loading && !checking
                    ? "Select files to compress"
                    : label}
              </button>
            )}
            {comparing && (
              <div className="overview">
                <button type="button" onClick={cancelSelection}>
                  <X aria-hidden /> Cancel file check
                </button>
              </div>
            )}
          </aside>
        </div>
        {jobs.length > 0 ? (
          <section className="queue" id="queue">
            <div className="line">
              <h2>
                File queue <em>{jobs.length}</em>
              </h2>
              <span className="total">
                {size(total)}
                {saving > 0 && (
                  <>
                    {" "}
                    <ArrowRight /> {size(final)}
                  </>
                )}
              </span>
              <button
                className="clear"
                onClick={() => {
                  request.current?.abort();
                  request.current = null;
                  load(false);
                  compareFiles(false);
                  remove();
                  alert("");
                }}
              >
                <Trash2 />
                Clear all
              </button>
            </div>
            {jobs.some((j) => j.kind) && (
              <details className="notes">
                <summary>
                  <Info />
                  Quality and metadata may change
                </summary>
                <div className="spec" role="note">
                  {jobs.some((j) => isImage(j)) && (
                    <div>
                      Re-encoding can soften text, change color and drop EXIF.
                      Exact PNG keeps pixels and may retain personal data.
                    </div>
                  )}
                  {jobs.some((j) => j.kind === "jpg") && (
                    <div>JPEG exports contain the main still image only.</div>
                  )}
                  {jobs.some((j) => j.kind === "pdf") && (
                    <div>
                      Check scan detail. PDF properties and comments can remain.
                      Use standard unsigned PDFs without forms.
                    </div>
                  )}
                </div>
              </details>
            )}
            {zipping && (
              <div className="zip-status line">
                <span role="status">
                  {zipState === "queued" ? "ZIP queued" : "Preparing ZIP…"}
                </span>
                <button onClick={cancelArchive}>Cancel ZIP</button>
              </div>
            )}
            {jobs.map((j) => (
              <motion.div
                className={"job " + j.state}
                key={j.id}
                initial={{ y: 8, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
              >
                <div className="thumb" data-landing={j.id}>
                  {j.kind ? <Thumb file={j.file} /> : <FileText />}
                </div>
                <div className="details">
                  <strong title={j.file.name}>{j.file.name}</strong>
                  <small>
                    {j.kind && j.kind.toUpperCase() + " · "}
                    {size(j.file.size)}
                    {showSizes &&
                      j.state === "ready" &&
                      (j.custom ?? shared).mode !== "target" && (
                        <>
                          {" "}
                          · {estimateLine(sizes.find((r) => r.j.id === j.id)!)}
                        </>
                      )}
                    {j.state === "done" && (
                      <>
                        {" "}
                        → <b>{size(j.out!.size)}</b> · Actual
                      </>
                    )}
                  </small>
                  {j.kind && (
                    <div className="spec">
                      {j.custom ? "Individual · " : ""}
                      {description(
                        j.options ?? j.custom ?? shared,
                        j.kind,
                        j.options
                          ? (j.report?.actualQuality ?? j.q!)
                          : quickQuality(j.kind, q),
                        j.options ? !!j.capped : limit,
                      )}
                      {j.report?.after && (
                        <div>
                          <Dimensions job={j} />
                        </div>
                      )}
                      {j.report && (
                        <div>
                          {j.out && j.options && !target(j.options) && (
                            <>{byteCount(j.out.size)} B · </>
                          )}
                          {j.report.detail}
                          {j.report.detail ? " · " : ""}
                          {j.report.attempts}{" "}
                          {j.report.attempts === 1 ? "pass" : "passes"}
                        </div>
                      )}
                      {j.options && target(j.options) > 0 && j.report && (
                        <strong className={j.report.miss ? "miss" : "hit"}>
                          {j.report.miss ? "Target missed" : "Within target"}
                          {j.out ? " · " + byteCount(j.out.size) + " B" : ""}
                        </strong>
                      )}
                      {eligibleOriginal(j) && (
                        <div className="unchanged-actions">
                          <button
                            className="original-save"
                            onClick={() => {
                              const file = originalCopy(j);
                              download(file, file.name);
                            }}
                          >
                            <ArrowDownToLine />
                            Download original
                          </button>
                          {canStrengthen(j) && settled && (
                            <>
                              <button
                                className="stronger"
                                disabled={fixed}
                                onClick={() => tryStronger(j.id)}
                              >
                                Try stronger compression
                              </button>
                              <small>
                                45% quality for this file only. Fine detail may
                                change.
                              </small>
                            </>
                          )}
                        </div>
                      )}
                      {j.state === "ready" && (
                        <button
                          disabled={fixed}
                          aria-label={"File settings for " + j.file.name}
                          onClick={() =>
                            edit({
                              job: j,
                              initial:
                                j.custom ??
                                (shared.mode === "quick"
                                  ? {
                                      ...defaults,
                                      mode: "advanced",
                                      imageQ: quickQuality(j.kind, q),
                                      pdfQ: q ?? defaults.pdfQ,
                                      max: limit ? 1920 : 0,
                                    }
                                  : shared),
                            })
                          }
                        >
                          File settings <ChevronRight />
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="status" role="status">
                  {j.state === "done" ? (
                    <>
                      <Savings value={percent(j.file.size, j.out!.size)} />
                      {j.report?.miss && (
                        <small className="miss">Best effort</small>
                      )}
                    </>
                  ) : (
                    <span>
                      {j.label}
                      {busy(j) && j.n !== undefined && (
                        <progress
                          max="1"
                          value={j.n}
                          aria-label={j.file.name}
                        />
                      )}
                      {j.n !== undefined
                        ? " · " + Math.round(j.n * 100) + "%"
                        : ""}
                    </span>
                  )}
                </div>
                <div className="controls">
                  {j.state === "done" && isImage(j) && (
                    <button
                      title="Compare"
                      aria-label={"Compare " + j.file.name}
                      onClick={() => open(j)}
                    >
                      <Columns2 />
                    </button>
                  )}
                  {["cancel", "same", "error", "done"].includes(j.state) &&
                    j.kind &&
                    !running && (
                      <button
                        aria-label={"Retry " + j.file.name}
                        disabled={zipping}
                        title="Reset to try new settings"
                        onClick={() => retry(j.id)}
                      >
                        <RotateCcw />
                      </button>
                    )}
                  {j.state === "done" && (
                    <motion.button
                      initial={{ scale: 0.6 }}
                      animate={{ scale: 1 }}
                      className="save"
                      aria-label={"Download " + j.file.name}
                      title="Download"
                      onClick={() => download(j.out!, j.out!.name)}
                    >
                      <ArrowDownToLine />
                    </motion.button>
                  )}
                  <button
                    disabled={comparing || (zipping && !busy(j))}
                    title={busy(j) ? "Cancel" : "Remove"}
                    aria-label={(busy(j) ? "Cancel " : "Remove ") + j.file.name}
                    onClick={() => (busy(j) ? cancel(j.id) : remove(j.id))}
                  >
                    <X />
                  </button>
                </div>
              </motion.div>
            ))}
            {outputs.length >= 2 && !allDone && (
              <button disabled={zipping} onClick={batch}>
                <FileArchive />
                Download completed ZIP
              </button>
            )}
          </section>
        ) : (
          <section className="formats">
            <h2>Supported formats</h2>
            <div className="cards">
              {info.map(({ name, detail, Icon }, i) => (
                <button key={name} onClick={() => open(i)}>
                  <span className={"format f" + i}>
                    {i === 1 ? (
                      <Thumb file={paper} />
                    ) : (
                      <span className="landscape">
                        <Picture />
                      </span>
                    )}
                  </span>
                  <span>
                    {name}
                    <small>{detail}</small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </div>
          </section>
        )}
        <footer className="site-footer">
          <div>
            <ShieldCheck aria-hidden /> Your files stay on this device. Nothing
            is uploaded.
          </div>
          <InfoLinks />
        </footer>
      </main>
      {infoPage && <SiteInfo page={infoPage} />}
      <dialog
        ref={dialog}
        onCancel={(event) => {
          event.preventDefault();
          closeDialog();
        }}
        aria-label={
          editor
            ? editor.job
              ? "File settings"
              : "Shared settings"
            : typeof modal === "object" && modal
              ? "Compare images"
              : "File compressor details"
        }
        onClick={(e) => {
          if (e.target === dialog.current) closeDialog();
        }}
      >
        <article>
          <button
            className="close"
            aria-label="Close"
            onClick={() => closeDialog()}
          >
            <X />
          </button>
          {editor && (
            <Editor
              {...editor}
              jobs={ready}
              save={(o) => {
                if (editor.job) configure(editor.job.id, o);
                else share(o);
                edit(null);
              }}
              inherit={() => {
                if (editor.job) configure(editor.job.id);
                else share(defaults);
                edit(null);
              }}
            />
          )}
          {modal !== null &&
            (typeof modal === "object" ? (
              <Comparison job={modal} />
            ) : modal === 3 ? (
              <>
                <h2>How it works</h2>
                <h3>1. Choose your files</h3>
                <p>
                  Add or drop up to 10 files.
                  {hasEmbeddedSamples &&
                    " You can also try the built-in examples."}
                  {
                    " Files are checked by their content and processed in your browser."
                  }
                </p>
                <h3>2. Adjust and compress</h3>
                <p>
                  Strong favors smaller sizes. Light preserves more detail. The
                  optional resolution cap scales the longest edge down to 1920
                  pixels. Compression can remove metadata and reduce quality.
                  Keep your originals.
                </p>
                <h3>3. Check your results</h3>
                <p>
                  Compare images using the split view. Download smaller results
                  separately or together in a ZIP. Quick mode keeps the original
                  unless a file shrinks by at least 1% and 100 bytes. If nothing
                  shrinks, try stronger compression using the retry arrow.
                  Clearing or reloading removes all results.
                </p>
              </>
            ) : (
              <>
                <h2>{info[modal].name}</h2>
                <h3>{info[modal].detail}</h3>
                <p>{info[modal].body}</p>
              </>
            ))}
        </article>
      </dialog>
    </div>
  );
}
const paper = new File([], "brief.pdf");
const root = createRoot(document.getElementById("root")!);
window.addEventListener("pagehide", (e) => {
  cancelPendingDownloads();
  if (!e.persisted) root.unmount();
});
root.render(
  <MotionConfig reducedMotion="user">
    <App />
  </MotionConfig>,
);
