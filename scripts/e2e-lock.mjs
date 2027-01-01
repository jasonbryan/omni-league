import { linkSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const DEFAULT_LOCK_PATH = join(homedir(), '.cache', 'omni-league', 'e2e.lock');
export const POLL_MS = 1_000;

export function processIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

function readHolder(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
  const pid = Number.parseInt(text, 10);
  return Number.isInteger(pid) && pid > 0 ? pid : 0;
}

function tryCreateLock(path, pid) {
  mkdirSync(dirname(path), { recursive: true });
  const scratch = `${path}.${pid}.tmp`;
  writeFileSync(scratch, `${pid}\n`);
  try {
    linkSync(scratch, path);
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  } finally {
    rmSync(scratch, { force: true });
  }
}

export function takeOver(path, deadPid, isAlive, ownPid) {
  const guard = `${path}.takeover`;
  if (!tryCreateLock(guard, ownPid)) {
    const guardHolder = readHolder(guard);
    if (guardHolder === 0 || (guardHolder !== undefined && !isAlive(guardHolder))) {
      rmSync(guard, { force: true });
    }
    return;
  }
  try {
    if (readHolder(path) === deadPid) rmSync(path, { force: true });
  } finally {
    rmSync(guard, { force: true });
  }
}

export async function acquireLock({
  path = DEFAULT_LOCK_PATH,
  pid = process.pid,
  isAlive = processIsAlive,
  pollMs = POLL_MS,
  onWait = () => {},
  signal,
} = {}) {
  let announced;
  for (;;) {
    signal?.throwIfAborted();
    if (tryCreateLock(path, pid)) return () => release(path, pid);
    const holder = readHolder(path);
    if (holder === undefined) continue;
    if (holder === pid) return () => release(path, pid);
    if (holder === 0 || !isAlive(holder)) {
      takeOver(path, holder, isAlive, pid);
      continue;
    }
    if (announced !== holder) {
      announced = holder;
      onWait(holder);
    }
    await sleep(pollMs, signal);
  }
}

export function release(path, pid) {
  if (readHolder(path) !== pid) return;
  try {
    unlinkSync(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
    function done() {
      signal?.removeEventListener('abort', onAbort);
      resolve(undefined);
    }
    function onAbort() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
  });
}

export async function withLock(task, options) {
  const releaseLock = await acquireLock(options);
  const onExit = () => releaseLock();
  process.on('exit', onExit);
  try {
    return await task();
  } finally {
    process.off('exit', onExit);
    releaseLock();
  }
}
