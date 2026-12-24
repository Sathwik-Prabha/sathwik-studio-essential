// Install before navigation. Only keep URL strings and byte counts, never the underlying Blobs.
export function traceResources() {
  const create = URL.createObjectURL.bind(URL),
    revoke = URL.revokeObjectURL.bind(URL);
  const live = new Map(),
    history = [],
    workers = new Map(),
    scripts = [];
  let peak = 0,
    seq = 0,
    gate = false;
  const held = [];
  function log(action, extra = {}) {
    history.push({
      at: Math.round(performance.now()),
      action,
      ...extra,
      active: [...workers.values()],
    });
  }
  URL.createObjectURL = (blob) => {
    const url = create(blob);
    const kind = blob.type.includes("javascript")
      ? "script"
      : blob instanceof File
        ? "preview"
        : "other";
    const record = { kind, id: ++seq, bytes: blob.size };
    if (kind === "script") scripts.push(url);
    live.set(url, record);
    log("create", record);
    return url;
  };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download && live.has(this.href)) {
      const r = live.get(this.href);
      r.kind = "download";
      log("download", r);
    }
    return click.call(this);
  };
  URL.revokeObjectURL = (url) => {
    const r = live.get(url);
    log("revoke", r || { kind: "untracked" });
    live.delete(url);
    revoke(url);
  };
  const Real = Worker;
  window.Worker = class extends Real {
    constructor(...args) {
      super(...args);
      workers.set(this, "starting");
      peak = Math.max(peak, workers.size);
      log("worker", { id: live.get(args[0])?.id });
    }
    postMessage(data, ...rest) {
      workers.set(this, data.mode);
      log("post", { mode: data.mode });
      const send = () => {
        if (workers.has(this)) super.postMessage(data, ...rest);
      };
      if (gate) held.push(send);
      else send();
    }
    terminate() {
      workers.delete(this);
      log("terminate");
      super.terminate();
    }
  };
  window.trace = {
    scripts,
    Real,
    hold() {
      gate = true;
    },
    release() {
      gate = false;
      for (const send of held.splice(0)) send();
    },
    report() {
      return {
        peak,
        history,
        live: [...live.values()],
        active: [...workers.values()],
      };
    },
    snapshot() {
      return { peak, active: [...workers.values()], live: [...live.values()] };
    },
  };
}
