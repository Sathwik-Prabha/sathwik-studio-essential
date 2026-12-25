import {
  defaults,
  quickPDFOptions,
  quickQuality,
  target,
  type Options,
  type Report,
  type SizeRange,
} from "./settings";
import { detect } from "./detect";
import source from "virtual:compressor-engine";
import { schedule } from "./scheduler";
const script = new Blob([source], { type: "text/javascript" });
import { useSyncExternalStore } from "react";
export type State =
  | "detect"
  | "ready"
  | "queued"
  | "running"
  | "done"
  | "same"
  | "error"
  | "cancel";
export type Job = {
  id: number;
  file: File;
  kind: string;
  state: State;
  label: string;
  out?: File;
  n?: number;
  q?: number;
  attempt?: number;
  flight?: object;
  custom?: Options;
  options?: Options;
  report?: Report;
  capped?: boolean;
};
let sequence = 0,
  items: Job[] = [];
const events = new Set<() => void>();
export const useJobs = () =>
  useSyncExternalStore(
    (cb) => {
      events.add(cb);
      return () => {
        events.delete(cb);
      };
    },
    () => items,
  );
const tasks = new Map<number, () => void>();
const set = (next: Job[]) => {
  items = next;
  events.forEach((fn) => fn());
};
function patch(id: number, data: Partial<Job>) {
  set(items.map((j) => (j.id === id ? { ...j, ...data } : j)));
}
export const isImage = (j: Job) => ["png", "webp", "jpg"].includes(j.kind);
export const busy = (j: Job) => ["queued", "running"].includes(j.state);
export const size = (b: number) =>
  b >= 1e6
    ? (b / 1e6).toFixed(2) + " MB"
    : b >= 1000
      ? (b / 1e3).toFixed(1) + " KB"
      : b + " B";
export const percent = (a: number, b: number) => (100 * (a - b)) / a;
export const display = (p: number) =>
  p > 0 && p < 0.1
    ? "<0.1%"
    : Math.min(99.9, p).toFixed(1).replace(/\.0$/, "") + "%";
const pack: Record<string, string> = (window as any).pack || {};
export function asset(name: string) {
  return pack[name] || new URL(name, location.href).href;
}

export type Outcome =
  "complete" | "partial" | "unchanged" | "failure" | "cancellation";
export function outcome(jobs: Job[]): Outcome | undefined {
  if (
    !jobs.length ||
    jobs.some((j) => busy(j) || j.state === "detect" || j.state === "ready")
  )
    return;
  const has = (state: State) => jobs.some((j) => j.state === state);
  if (has("done") && jobs.some((j) => j.report?.miss)) return "partial";
  if (has("done"))
    return has("error") || has("cancel") ? "partial" : "complete";
  if (has("error")) return "failure";
  return has("cancel") ? "cancellation" : "unchanged";
}
function stop(id: number) {
  tasks.get(id)?.();
}
const subsetsFonts = (j: Job) =>
  j.kind === "pdf" && j.options?.mode === "advanced" && j.options.pdfSubset;
function launch(
  j: Job,
  mode: "detect" | "estimate" | "run" | "zip",
  params: object,
  ondata: (data: any) => void,
) {
  stop(j.id);
  let worker: Worker | undefined;
  let url: string | undefined,
    timer: number | undefined,
    release: (() => void) | undefined;
  function revoke() {
    if (url) {
      URL.revokeObjectURL(url);
      url = undefined;
    }
  }
  const cleanup = () => {
    clearTimeout(timer);
    tasks.delete(j.id);
    release?.();
    revoke();
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
    }
  };
  const receive = (data: any) => {
    if (tasks.get(j.id) !== cleanup) return;
    revoke();
    if (data.ready) return;
    if (!data.label) cleanup();
    ondata(data);
  };
  const timeout = mode === "run" || mode === "zip" ? 180000 : 30000;
  const begin = () => {
    timer = window.setTimeout(
      () =>
        receive({
          error:
            mode === "detect"
              ? "Checking timed out. Remove and add again."
              : mode === "zip"
                ? "ZIP timed out. Download individually."
                : "Processing timed out. Retry or choose a smaller file.",
        }),
      timeout,
    );

    const failed = () =>
      receive({
        error:
          mode === "zip"
            ? "Unable to build ZIP. Download individually."
            : "Worker unavailable. Retry in Chrome or Edge.",
      });
    try {
      if (mode === "detect") {
        // Bounded header reads only. No decoder or PDF library per selected file.
        detect(j.file).then(receive, (e) =>
          receive({
            error:
              e instanceof RangeError
                ? "Truncated header"
                : e.message || "Could not read file",
          }),
        );
        return;
      }
      if (mode === "run")
        patch(j.id, { state: "running", label: "Starting encoder" });
      if (mode === "zip") setZip("running");
      url = URL.createObjectURL(script);
      worker = new Worker(url, {
        type:
          location.protocol === "file:" || (window as any).pack
            ? "classic"
            : "module",
      });
      worker.onmessage = ({ data }) => {
        if (!data || typeof data !== "object") return failed();
        const payload = data as Record<string, unknown>;
        const blob = (x: unknown) => x instanceof Blob && x.size > 0;
        if (payload.ready === true) receive({ ready: true });
        else if (typeof data.error === "string" && data.error)
          receive({ error: data.error });
        else if (
          (mode === "run" || mode === "estimate") &&
          typeof data.label === "string" &&
          data.label
        )
          receive({
            label: data.label,
            n: Number.isFinite(data.n) ? data.n : undefined,
          });
        else if (
          mode === "run" &&
          blob(data.out) &&
          Number.isSafeInteger(data.report?.attempts)
        )
          receive({ out: data.out, report: data.report });
        else if (
          mode === "estimate" &&
          Number.isSafeInteger(data.estimate?.low) &&
          Number.isSafeInteger(data.estimate?.high) &&
          data.estimate.low > 0 &&
          data.estimate.high >= data.estimate.low
        )
          receive({ estimate: data.estimate });
        else if (mode === "zip" && blob(data.zip)) receive({ zip: data.zip });
        else failed();
      };
      worker.onerror = (e) => {
        e.preventDefault();
        failed();
      };
      worker.onmessageerror = failed;
      worker.postMessage({ file: j.file, mode, ...params });
    } catch {
      failed();
    }
  };
  tasks.set(j.id, cleanup);
  if (mode === "detect") begin();
  else
    release = schedule({
      start: begin,
      exclusive:
        (mode === "estimate" && j.kind === "pdf") ||
        (mode === "run" && subsetsFonts(j)) ||
        (mode === "run" &&
          j.kind === "pdf" &&
          (j.options?.mode === "quick" ||
            (j.options?.mode === "advanced" && j.options.pdfScans === true))) ||
        (mode === "zip"
          ? (params as { files: File[] }).files.reduce((n, f) => n + f.size, 0)
          : j.file.size) >= 10e6,
    });
  return () => {
    if (tasks.get(j.id) === cleanup) cleanup();
  };
}
// Compare only equal-sized candidates. Read in bounded chunks, including the
// tail, so renamed copies match but different revisions can share a filename.
async function identical(a: File, b: File, signal: AbortSignal) {
  if (a === b) return true;
  const chunk = 512 * 1024;
  signal.throwIfAborted();
  let abortRead: () => void;
  const aborted = new Promise<never>((_, reject) => {
    abortRead = () => reject(signal.reason);
    signal.addEventListener("abort", abortRead, { once: true });
  });
  try {
    for (let offset = 0; offset < a.size; offset += chunk) {
      const read = Promise.all(
        [a, b].map((file) => file.slice(offset, offset + chunk).arrayBuffer()),
      );
      const [left, right] = await Promise.race([read, aborted]);
      signal.throwIfAborted();
      const x = new Uint8Array(left),
        y = new Uint8Array(right);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    }
    return true;
  } finally {
    signal.removeEventListener("abort", abortRead!);
  }
}

export async function add(selection: File[], signal: AbortSignal) {
  const files: File[] = [];
  const existing = items.map((j) => j.file);
  let total = existing.reduce((n, f) => n + f.size, 0);
  next: for (const file of selection) {
    signal.throwIfAborted();
    for (const prior of existing) {
      if (
        file.size === prior.size &&
        file.size <= 50e6 &&
        (await identical(file, prior, signal))
      )
        continue next;
    }
    if (existing.length >= 10)
      return "Up to 10 files at once. Remove files or clear the queue first.";
    total += file.size;
    if (total > 100e6)
      return "This batch exceeds 100 MB. Choose fewer or smaller files.";
    files.push(file);
    existing.push(file);
  }
  signal.throwIfAborted();
  const skipped = selection.length - files.length;
  const notice = skipped
    ? `Skipped ${skipped} duplicate file${skipped === 1 ? "" : "s"}.`
    : "";
  if (!files.length) return notice;
  const pending = files.map((file) => ({
    file,
    id: ++sequence,
    kind: "",
    state: "detect" as State,
    label: "Checking type",
  }));
  set([...items, ...pending]);
  for (const job of pending) {
    const id = job.id;
    if (!job.file.size || job.file.size > 50000000) {
      patch(id, {
        state: "error",
        label: job.file.size ? "Over 50 MB per file" : "Empty file",
      });
      continue;
    }
    launch(job, "detect", {}, ({ error, kind, mime }) => {
      stop(id);
      if (error) patch(id, { state: "error", label: error });
      else
        patch(id, {
          kind,
          file: new File([job.file], job.file.name, { type: mime }),
          state: "ready",
          label: "Ready",
        });
    });
  }
  return notice;
}
export function estimate(
  j: Job,
  o: Options,
  done: (range: SizeRange | null) => void,
) {
  if (
    items.some(busy) ||
    !items.some((i) => i.id === j.id && i.state === "ready")
  )
    return;
  return launch(
    j,
    "estimate",
    { q: o.imageQ, limit: false, options: o },
    ({ label, estimate }) => {
      if (!label) done(estimate ?? null);
    },
  );
}
export function configure(id: number, custom?: Options) {
  if (items.some((j) => j.id === id && j.state === "ready"))
    patch(id, { custom });
}
export function canStrengthen(j: Job) {
  return (
    j.state === "same" &&
    !!j.options &&
    j.options.mode !== "target" &&
    !(j.kind === "png" && j.options.pngExact) &&
    (j.report?.actualQuality ?? j.q ?? 0) > 45
  );
}
export function tryStronger(id: number) {
  const job = items.find((j) => j.id === id);
  if (
    !job ||
    !canStrengthen(job) ||
    zipState !== "idle" ||
    items.some((j) => busy(j) || j.state === "ready" || j.state === "detect")
  )
    return;
  const options = job.options!;
  retry(id);
  if (options.mode === "advanced")
    configure(id, {
      ...options,
      ...(isImage(job) ? { imageQ: 45 } : { pdfQ: 45 }),
    });
  start(45, !!job.capped, options);
}
export function start(q: number | null, limit: boolean, shared = defaults) {
  if (items.some((j) => busy(j) || j.state === "detect")) return;

  set(
    items.map((j) => {
      if (j.state !== "ready") return j;
      stop(j.id);
      const base = j.custom ?? shared;
      const options =
        base.mode === "quick" && j.kind === "pdf"
          ? quickPDFOptions(base, q)
          : base;
      return {
        ...j,
        state: "queued",
        attempt: (j.attempt ?? 0) + 1,
        flight: {},
        label: "Queued",
        options,
        capped: options.mode === "quick" && limit,
        q:
          options.mode === "quick"
            ? quickQuality(j.kind, q)
            : isImage(j)
              ? options.imageQ
              : options.pdfQ,
      };
    }),
  );
  for (const j of items) if (j.state === "queued") encode(j);
}
function encode(j: Job) {
  const id = j.id;
  launch(
    j,
    "run",
    {
      q: j.q,
      limit: j.capped,
      options: j.options,
      fontAsset: subsetsFonts(j)
        ? asset(
            import.meta.env.DEV
              ? "node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm"
              : "pdf-font-subset.wasm",
          )
        : undefined,
    },
    ({ out, label, n, error, report }) => {
      if (label) {
        patch(id, { label, n });
        return;
      }
      stop(id);
      const goal = target(j.options!);
      if (error) patch(id, { state: "error", label: error, n: undefined });
      else if (
        goal &&
        out.size > goal &&
        j.file.size > goal &&
        j.options!.strict
      )
        patch(id, {
          state: "error",
          label:
            "Target missed · best " +
            Math.min(j.file.size, out.size).toLocaleString() +
            " B. Raise limit or adjust settings.",
          report: { attempts: report.attempts, miss: true },
          n: undefined,
        });
      else if (
        j.file.size - out.size <
        (j.options!.mode === "quick" ? Math.max(100, j.file.size * 0.01) : 1)
      )
        patch(id, {
          state: "same",
          label: goal
            ? j.file.size <= goal
              ? "Original within target · kept"
              : "Target missed · original kept"
            : "No meaningful size reduction · original kept",
          report: {
            attempts: report?.attempts,
            actualQuality: report?.actualQuality,
            miss: !!goal && j.file.size > goal,
          },
          n: undefined,
        });
      else {
        const name =
          Array.from(
            j.file.name
              .replace(/\.[^.]*$/, "")
              .replace(/[\\/:*?"<>|\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, "_"),
          )
            .slice(0, 55)
            .join("") +
          "-compressed." +
          j.kind;
        patch(id, {
          state: "done",
          out: new File([out], name, { type: out.type }),
          label: "Compressed",
          report,
          n: undefined,
        });
      }
    },
  );
}
export function cancel(id?: number) {
  if (id === undefined) cancelArchive();
  set(
    items.map((j) => {
      if ((id === undefined || j.id === id) && busy(j) && !j.out) {
        stop(j.id);
        return { ...j, state: "cancel", label: "Canceled", n: undefined };
      }
      return j;
    }),
  );
}
export function remove(id?: number) {
  cancelPendingDownloads();
  if (id === undefined) cancelArchive();
  items.forEach((j) => {
    if (id === undefined || j.id === id) stop(j.id);
  });
  set(items.filter((j) => id !== undefined && j.id !== id));
}
export function retry(id: number) {
  const job = items.find((j) => j.id === id);
  if (
    !job?.kind ||
    items.some(busy) ||
    !["cancel", "done", "same", "error"].includes(job.state)
  )
    return;
  stop(id);
  patch(id, {
    state: "ready",
    label: "Ready",
    out: undefined,
    options: undefined,
    report: undefined,
    n: undefined,
  });
}
const downloads = new Map<string, number>();
// Chromium can silently drop the eleventh rapid download across all controls.
// Keep a fresh batch within its click when possible. Never retry a request
// already sent to the browser, which may have saved it or denied permission.
type Save = { file: Blob; name: string };
const pending: { files: Save[]; batch: boolean }[] = [];
let wake: number | undefined;
let sent = 0;
let lastSave = -Infinity;
const quietMs = 1250;
const burst = 10; // also the maximum queue size
export const usePendingDownloads = () =>
  useSyncExternalStore(
    (fn) => {
      events.add(fn);
      return () => {
        events.delete(fn);
      };
    },
    () => pending.length > 0,
  );
function flushDownloads() {
  clearTimeout(wake);
  wake = undefined;
  while (pending.length) {
    const wait = lastSave + quietMs - performance.now();
    if (wait <= 0) sent = 0;
    const group = pending[0];
    if (sent + group.files.length > burst) {
      wake = window.setTimeout(flushDownloads, Math.ceil(wait));
      break;
    }
    pending.shift();
    for (const { file, name } of group.files) {
      saveNow(file, name);
      sent++;
      lastSave = performance.now();
    }
  }
  events.forEach((fn) => fn());
}
export function cancelPendingDownloads(batchOnly = false) {
  if (!pending.length) return;
  for (let i = pending.length - 1; i >= 0; i--)
    if (!batchOnly || pending[i].batch) pending.splice(i, 1);
  flushDownloads();
}
export function downloadGroup(files: Save[], batch = true) {
  for (let i = 0; i < files.length; i += burst)
    pending.push({ files: files.slice(i, i + burst), batch });
  flushDownloads();
}
export function download(file: Blob, name: string) {
  downloadGroup([{ file, name }], false);
}
function saveNow(file: Blob, name: string) {
  const link = document.createElement("a");
  link.download = name;
  link.href = URL.createObjectURL(file);
  link.click();
  const url = link.href;
  downloads.set(
    url,
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
      downloads.delete(url);
    }, 10000),
  );
}
type ZipState = "idle" | "queued" | "running";
let zipState: ZipState = "idle";
function setZip(state: ZipState) {
  zipState = state;
  events.forEach((fn) => fn());
}
export const useZip = () =>
  useSyncExternalStore(
    (fn) => {
      events.add(fn);
      return () => {
        events.delete(fn);
      };
    },
    () => zipState,
  );
export function cancelArchive() {
  if (zipState === "idle") return;
  stop(-1);
  setZip("idle");
}
export function archive(files: File[], finish: (s: string) => void) {
  if (!files.length || zipState !== "idle") return;
  setZip("queued");
  launch(
    { id: -1, file: files[0], kind: "zip", state: "running", label: "ZIP" },
    "zip",
    {
      files: files.map((f, i) => new File([f], i + 1 + "-" + f.name)),
    },
    ({ zip, error }) => {
      setZip("idle");
      if (zip) downloadGroup([{ file: zip, name: "Sathwik-compressed.zip" }]);
      finish(error || "");
    },
  );
}
export function dispose() {
  cancelPendingDownloads();
  for (const cleanup of tasks.values()) cleanup();
  zipState = "idle";
  for (const [url, timer] of downloads) {
    clearTimeout(timer);
    URL.revokeObjectURL(url);
  }
  downloads.clear();
  items = [];
}
