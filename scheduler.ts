// All background encoders, estimates and archives share this budget.
// Header detection reads bounded Blob slices on the main thread.
type Request = { exclusive: boolean; start: () => void };
const waiting: Request[] = [];
const active = new Set<Request>();
let scheduled = false;
function pump() {
  scheduled = false;
  const limit =
    ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <=
    4
      ? 1
      : 2;
  while (active.size < limit && waiting.length) {
    const running = [...active];
    if (running.some((r) => r.exclusive)) return;
    const index = 0;
    if (waiting[index].exclusive && active.size) return;
    const [request] = waiting.splice(index, 1);
    active.add(request);
    request.start();
  }
}
export function schedule(request: Request) {
  waiting.push(request);
  // Batch all removals first so Clear cannot start another waiting worker.
  const wake = () => {
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(pump);
    }
  };
  wake();
  return () => {
    const i = waiting.indexOf(request);
    if (i >= 0) waiting.splice(i, 1);
    active.delete(request);
    wake();
  };
}
