import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Terraces } from "./Terraces";
import { Horizon } from "./Horizon";
import { Plus } from "lucide-react";
import { Layers, CircleCheck } from "lucide-react";
export type Phase =
  | import("./queue").Outcome
  | "idle"
  | "hover"
  | "selected"
  | "pending"
  | "active";
import { type Job, busy, outcome, display } from "./queue";
const media = window.matchMedia("(prefers-reduced-motion: reduce)");
function subscribe(onChange: () => void) {
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
export function useReducedMotion() {
  return useSyncExternalStore(subscribe, () => media.matches);
}
export function Stage({
  jobs,
  archiveResult,
  drag,
  choose,
  saving,
  disabled,
}: {
  jobs: Job[];
  archiveResult: { batch: string } | null;
  drag: boolean;
  choose: () => void;
  saving: number;
  disabled: boolean;
}) {
  const [fallback, setFallback] = useState(false);
  const moving = jobs.some(busy),
    reduced = useReducedMotion();
  const settled = jobs.filter((j) => j.out || j.state === "same");
  const ready = jobs.filter((j) => j.state === "ready");
  const outcomeCode = outcome(jobs);
  const result =
    outcomeCode === "complete" && jobs.some((j) => j.state === "same")
      ? "partial"
      : outcomeCode;
  const success = result === "complete";
  const running = jobs.filter((j) => j.state === "running");
  const idle = !jobs.length;
  const phase: Phase = drag
    ? "hover"
    : (result ??
      (running.length
        ? "active"
        : moving || jobs.some((j) => j.state === "detect")
          ? "pending"
          : ready.length
            ? "selected"
            : "idle"));
  // A row with no denominator contributes only after it finishes. No simulated work.
  const measured = useRef(new WeakMap<object, number>());
  useLayoutEffect(() => {
    for (const j of running)
      if (j.flight && j.n !== undefined) measured.current.set(j.flight, j.n);
  }, [jobs]);
  // Preserve the last measured stage fraction through validation, without inventing a new one.
  const known =
    jobs.filter((j) => j.out).length +
    running.reduce(
      (n, j) => n + (j.n ?? measured.current.get(j.flight!) ?? 0),
      0,
    );
  const progress = success
    ? 1
    : moving || result === "partial"
      ? Math.min(1, known / Math.max(1, jobs.length))
      : 0;
  const waiting = running.some((j) => j.n === undefined);
  const area = useRef<HTMLElement>(null);
  const [hidden, hide] = useState(document.hidden);
  const [light, limit] = useState(
    () =>
      ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ??
        8) <= 4 || navigator.hardwareConcurrency <= 4,
  );
  const quiet = reduced || hidden;
  useLayoutEffect(() => {
    let onScreen = true;
    const update = () => hide(document.hidden || !onScreen);
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      update();
    });
    observer.observe(area.current!);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  // A bounded probe during work only. Shed highlights and long travel on slow frames.
  useLayoutEffect(() => {
    if (!moving || light || quiet) return;
    let previous = 0,
      frames = 0,
      slow = 0,
      id = 0;
    const sample = (time: number) => {
      if (previous && time - previous > 29) slow++;
      previous = time;
      if (slow >= 6) limit(true);
      else if (++frames < 36) id = requestAnimationFrame(sample);
    };
    id = requestAnimationFrame(sample);
    return () => cancelAnimationFrame(id);
  }, [moving, light, quiet]);
  return (
    <section
      ref={area}
      className={"sky" + (drag ? " dragging" : "")}
      data-phase={phase}
      data-waiting={jobs.some((j) => j.state === "queued") || undefined}
      data-quiet={quiet || undefined}
      data-light={light || undefined}
      data-outcome={result}
      aria-label="File drop area"
      onClick={() => !disabled && !moving && choose()}
    >
      <Horizon />
      <div className="art" aria-hidden>
        {!fallback ? (
          <Terraces
            jobs={jobs}
            archiveResult={archiveResult}
            quiet={quiet}
            light={light}
            phase={phase}
            progress={progress}
            waiting={waiting}
            onFailure={setFallback}
          />
        ) : (
          <div className="cloud still-terrace">
            {success ? <CircleCheck /> : <Layers />}
          </div>
        )}
      </div>
      <div className="prompt" aria-live="polite">
        <h2>
          {drag ? (
            "Drop to add files"
          ) : moving && !success ? (
            "Compressing files…"
          ) : result === "partial" ? (
            "Partially compressed · " + display(saving) + " saved"
          ) : result === "failure" ? (
            "Check failed files"
          ) : result === "cancellation" ? (
            "Compression canceled"
          ) : success ? (
            display(saving) + " saved"
          ) : ready.length ? (
            ready.length + " file" + (ready.length > 1 ? "s" : "") + " ready"
          ) : idle ? (
            <>
              <span className="drag-copy">Drag &amp; drop files here</span>
              <span className="tap-copy">Tap to add files</span>
            </>
          ) : jobs.some((j) => j.state === "detect") ? (
            "Checking files…"
          ) : settled.length ? (
            "Original size kept"
          ) : (
            "Check your files"
          )}
        </h2>
        {moving ? (
          <p>
            {running.length === 1
              ? running[0].label +
                (running[0].n !== undefined
                  ? " · " + Math.floor(running[0].n * 100) + "%"
                  : "") +
                (jobs.length > 1
                  ? " · " + settled.length + "/" + jobs.length + " complete"
                  : "")
              : settled.length + " of " + jobs.length + " processed"}
          </p>
        ) : (
          <button
            className="choose"
            disabled={disabled}
            onClick={(e) => {
              e.stopPropagation();
              choose();
            }}
          >
            <Plus />
            {idle
              ? "Choose files"
              : jobs.length >= 10
                ? "10 files added"
                : "Add files"}
          </button>
        )}
      </div>
      <span className="limit">
        Up to 10 files <i /> 50 MB each <i /> 100 MB total
      </span>
    </section>
  );
}
