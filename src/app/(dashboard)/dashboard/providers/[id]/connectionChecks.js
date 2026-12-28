const CHECK_DELAY_MS = 1000;

// Event handlers need the current guard even before React renders disabled controls.
export function createCheckGuard(publish, known = true) {
  let pending = 0;
  const ready = () => known && pending === 0;
  return {
    ready,
    setKnown(value) {
      known = value;
      publish(ready());
    },
    beginChange() {
      pending++;
      publish(false);
      return () => {
        pending--;
        publish(ready());
      };
    },
  };
}

async function testConnection(id, signal) {
  try {
    const res = await fetch(`/api/providers/${encodeURIComponent(id)}/test`, { method: "POST", signal });
    const data = await res.json();
    if (res.ok && data?.valid === true) return { state: "success" };
    const status = res.ok ? data?.statusCode : res.status;
    return { state: "failed", error: Number.isInteger(status) ? `HTTP ${status}` : null };
  } catch {
    return { state: "failed", error: "Không nhận được phản hồi hợp lệ" };
  }
}

// Keep the original row references: a removed, edited or disabled row must not
// inherit a pending check (or a result) from an earlier configuration.
export function startConnectionChecks(connections, onChange) {
  const queue = new Map(connections.filter(c => c.id && c.isActive !== false).map(c => [c.id, c]));
  const rows = new Map(Array.from(queue.keys(), id => [id, { state: "queued" }]));
  let currentId = null;
  let controller;
  let timer;
  let stopped = false;

  function publish() {
    const results = {};
    let passed = 0;
    let failed = 0;
    for (const [id, row] of rows) {
      if (row.state === "success") passed++;
      else if (row.state === "failed") failed++;
      else if (stopped) continue;
      results[id] = row;
    }
    const completed = passed + failed;
    onChange({
      results, currentId, stopped, completed, passed, failed,
      total: queue.size, skipped: queue.size - rows.size,
      remaining: rows.size - completed,
    });
  }

  function dispose() {
    clearTimeout(timer);
    controller?.abort();
    currentId = null;
  }

  function advance() {
    publish();
    if (!stopped && Array.from(rows.values()).some(row => row.state === "queued")) {
      timer = setTimeout(next, CHECK_DELAY_MS);
    }
  }

  async function next() {
    const entry = Array.from(rows).find(([, row]) => row.state === "queued");
    if (!entry || stopped) return;
    const [id] = entry;
    controller = new AbortController();
    const { signal } = controller;
    currentId = id;
    rows.set(id, { state: "testing" });
    publish();
    const result = await testConnection(id, signal);
    if (signal.aborted) return;
    rows.set(id, result);
    currentId = null;
    advance();
  }

  function skip(ids) {
    const previousSize = rows.size;
    for (const id of ids) rows.delete(id);
    if (rows.size === previousSize) return;
    if (currentId && !rows.has(currentId)) {
      dispose();
      advance();
    } else {
      publish();
    }
  }

  next();
  return {
    get running() {
      return !stopped && Array.from(rows.values()).some(row => row.state === "queued" || row.state === "testing");
    },
    dispose,
    skip,
    stop() {
      dispose();
      stopped = true;
      publish();
    },
    updateConnections(latest) {
      const active = new Set(latest.filter(c => c.isActive !== false));
      skip(Array.from(rows.keys()).filter(id => !active.has(queue.get(id))));
    },
  };
}
