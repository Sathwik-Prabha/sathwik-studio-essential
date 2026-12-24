import { useLayoutEffect, useRef } from "react";
import { createTerraces } from "./terrace-renderer.js";
import type { Job } from "./queue";
import type { Phase } from "./Stage";

type Props = {
  jobs: Job[];
  archiveResult: { batch: string } | null;
  phase: Phase;
  quiet: boolean;
  light: boolean;
  progress: number;
  waiting: boolean;
  onFailure: (failed: boolean) => void;
};

// Times refer to poses in the approved 8.8 s study, not estimates of worker progress.
// Stop on the pressed pose until the queue confirms every result.
const poses: Record<Phase, number> = {
  idle: 0,
  hover: 1.22,
  selected: 1.85,
  pending: 1.85,
  active: 4.55,
  complete: 7.78,
  partial: 0,
  unchanged: 0,
  cancellation: 0,
  failure: 0,
};

export function Terraces({
  jobs,
  archiveResult,
  phase,
  quiet,
  light,
  progress,
  waiting,
  onFailure,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<typeof createTerraces> | null>(null);
  const pose = useRef(0);
  const seen = useRef(new WeakSet<object>());
  const participating = jobs.filter(
    (j) => j.state === "queued" || j.state === "running" || j.state === "ready",
  );
  const output = jobs.filter((j) => j.out);
  const completed = phase === "complete";
  const outputsKey = output.map((j) => j.id + "." + j.attempt).join(",");
  const archive = completed && archiveResult?.batch === outputsKey;
  const kind = archive
    ? "zip"
    : output
        .slice(0, 2)
        .map((j) => j.kind)
        .join(",");
  // Only IDs and formats cross the renderer boundary.
  const visible = (completed ? output : participating).slice(0, 2);
  const inputs = visible.map((j) => j.id + ":" + j.kind).join(",");
  const cards = useRef<{ kind: string; id: number }[]>([]);
  const lastArchive = useRef(archiveResult);
  const active = phase === "active" || phase === "pending";

  const attempts = jobs.filter(
    (j) => j.flight && ["running", "queued", "done"].includes(j.state),
  );
  const sequence = attempts.map((j) => j.id + "." + j.attempt).join(",");
  const playback = useRef({ target: 0, low: false });
  const sync = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    const canvas = ref.current!;
    let frame = 0,
      failed = false;
    function fail() {
      failed = true;
      cancelAnimationFrame(frame);
      onFailure(true);
    }
    try {
      scene.current = createTerraces(canvas);
    } catch {
      fail();
      return;
    }
    canvas.addEventListener("webglcontextlost", fail);
    function paint() {
      if (failed) return;
      try {
        scene.current?.render(
          pose.current,
          cards.current,
          canvas.dataset.output || "",
          playback.current.low,
        );
      } catch {
        fail();
      }
    }
    function refresh() {
      if (failed) return;
      try {
        scene.current?.setCards(cards.current, canvas.dataset.output === "zip");
        paint();
      } catch {
        fail();
      }
    }
    function loaded(e: Event) {
      if (
        e.target instanceof HTMLImageElement &&
        e.target.matches(".thumb img.photo")
      )
        refresh();
    }
    document.addEventListener("load", loaded, true);
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    sync.current = () => {
      cancelAnimationFrame(frame);
      let previous = performance.now();
      function advance(time: number) {
        // Fast jobs catch up through intake and the press without blocking downloads.
        const done = playback.current.target === poses.complete;
        const rate =
          pose.current < poses.active && done
            ? Math.max(7, (poses.active - pose.current) * 12)
            : pose.current < poses.active &&
                playback.current.target === poses.active
              ? 5.6
              : playback.current.low
                ? 4.5
                : 3.36;
        const delta = Math.max(0, Math.min(0.075, (time - previous) / 1000));
        previous = time;
        pose.current = Math.min(
          playback.current.target,
          pose.current + rate * delta,
        );
        paint();
        if (!failed && pose.current < playback.current.target)
          frame = requestAnimationFrame(advance);
      }
      refresh();
      if (!failed && pose.current < playback.current.target)
        frame = requestAnimationFrame(advance);
    };
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("load", loaded, true);
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", fail);
      scene.current?.dispose();
      scene.current = null;
      sync.current = () => {};
    };
  }, [onFailure]);

  useLayoutEffect(() => {
    const fresh = attempts.some((j) => !seen.current.has(j.flight!));
    for (const j of attempts) seen.current.add(j.flight!);
    const previous = playback.current.target;
    let target = poses[phase];
    if (phase === "pending" && !attempts.length) target = 0;
    if (
      !active ||
      fresh ||
      !cards.current.length ||
      cards.current.some((card) => !jobs.some((j) => j.id === card.id))
    )
      cards.current = visible.map(({ id, kind }) => ({ id, kind }));
    const newArchive = archive && lastArchive.current !== archiveResult;
    lastArchive.current = archiveResult;
    // Retrying a row creates a new attempt. Removing old rows must never replay success.
    if (
      quiet ||
      target < pose.current ||
      (completed && !fresh && previous < poses.active)
    )
      pose.current = target;
    if (fresh && !quiet && previous >= poses.active)
      pose.current = poses.selected;
    if (newArchive && !quiet) pose.current = poses.active;
    playback.current = { target, low: light };
    sync.current();
  }, [phase, sequence, quiet, light, inputs, kind, archiveResult]);
  return (
    <>
      <canvas
        ref={ref}
        className="terraces"
        data-output={completed ? kind : undefined}
      />
      {active && (
        <span className="terrace-meter">
          {waiting || phase === "pending" ? (
            <span className="activity" />
          ) : (
            <span style={{ width: 100 * progress + "%" }} />
          )}
        </span>
      )}
    </>
  );
}
