export function snapshotDomGlobals(): () => void {
  const global = globalThis as unknown as Record<string, unknown>;
  const before = new Map<string, unknown>();
  for (const key of Object.getOwnPropertyNames(global)) {
    before.set(key, global[key]);
  }

  return () => {
    for (const key of Object.getOwnPropertyNames(global)) {
      const current = global[key];
      const previous = before.get(key);
      if (typeof current !== 'function' && typeof previous !== 'function') continue;
      if (!before.has(key)) {
        delete global[key];
      } else if (current !== previous) {
        global[key] = previous;
      }
    }
  };
}
