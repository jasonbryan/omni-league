export const TICK_MS = 1_000;
export const SUSPEND_GAP_MS = 10_000;

const toSeconds = (ms) => Math.round(ms / 1000);

export function clockTime(epochMs) {
  return new Date(epochMs).toTimeString().slice(0, 8);
}

export function watchSuspension({
  perfNow = () => performance.now(),
  wallNow = Date.now,
  setInterval: every = setInterval,
  clearInterval: stopEvery = clearInterval,
  onSuspend = () => {},
} = {}) {
  let lastPerf = 0;
  let lastWall = 0;
  let timer;
  let suspendedMs = 0;
  let count = 0;

  const observe = () => {
    const perf = perfNow();
    const wall = wallNow();
    const interval = perf - lastPerf;
    if (interval > TICK_MS + SUSPEND_GAP_MS) {
      const ms = interval - TICK_MS;
      suspendedMs += ms;
      count += 1;
      onSuspend({ ms, from: lastWall, to: wall });
    }
    lastPerf = perf;
    lastWall = wall;
    return perf;
  };

  return {
    start() {
      lastPerf = perfNow();
      lastWall = wallNow();
      timer = every(observe, TICK_MS);
      timer?.unref?.();
    },
    stop() {
      stopEvery(timer);
      observe();
      return { count, ms: suspendedMs };
    },
    awakeNow: () => observe() - suspendedMs,
    suspendedMs: () => {
      observe();
      return suspendedMs;
    },
  };
}

export async function reportSuspensions(run, { error = console.error, ...clocks } = {}) {
  const watch = watchSuspension({
    ...clocks,
    onSuspend: ({ ms, from, to }) =>
      error(
        `e2e: the host was suspended for ${toSeconds(ms)} s (${clockTime(from)} to ${clockTime(to)}, ` +
          'from Date.now()) during the playwright step; tests running then time out',
      ),
  });
  watch.start();
  try {
    return await run();
  } finally {
    const { count, ms } = watch.stop();
    if (count > 0) {
      error(
        `e2e: the host was suspended ${count} ${count === 1 ? 'time' : 'times'} (${toSeconds(ms)} s ` +
          'in all) during the playwright step; rerun the failures with the host awake',
      );
    }
  }
}
