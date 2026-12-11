import { test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { relative } from 'node:path';

// Scratch-only probe: logs the first time of each step in each test, with the worker and the
// test's order in that worker. Never merged.

const ordinals = new Map<string, number>();
let lastOrdinal = 0;
const logged = new Set<string>();

interface Current {
  key: string;
  worker: number;
  ordinal: number;
  retry: number;
  location: string;
}

let warmingUp = false;

export async function duringWarmUp(run: () => Promise<void>): Promise<void> {
  warmingUp = true;
  try {
    await run();
  } finally {
    warmingUp = false;
  }
}

export function currentTest(): Current | null {
  if (warmingUp) return null;
  let info;
  try {
    info = test.info();
  } catch {
    return null;
  }
  const key = `${info.testId}#${String(info.retry)}`;
  let ordinal = ordinals.get(key);
  if (ordinal === undefined) {
    ordinal = ++lastOrdinal;
    ordinals.set(key, ordinal);
  }
  const file = relative(info.config.rootDir, info.file);
  return {
    key,
    worker: info.workerIndex,
    ordinal,
    retry: info.retry,
    location: `${file}:${String(info.line)}:${String(info.column)}`,
  };
}

export function logStep(step: string, ms: number, current: Current | null, extra = ''): void {
  if (!current) return;
  const id = `${current.key}|${step}`;
  if (logged.has(id)) return;
  logged.add(id);
  console.log(
    `PROBE1109 w=${String(current.worker)} n=${String(current.ordinal)} retry=${String(current.retry)} step=${step} ms=${String(Math.round(ms))} test=${current.location}${extra}`,
  );
}

export async function probe<T>(step: string, run: () => Promise<T>): Promise<T> {
  const current = currentTest();
  const start = performance.now();
  try {
    return await run();
  } finally {
    logStep(step, performance.now() - start, current);
  }
}

let patched = false;
let contextPatched = false;
let pagePatched = false;

function isAppRoute(url: string): boolean {
  const path = new URL(url, 'http://probe.invalid').pathname;
  return path === '/app' || path.startsWith('/app/');
}

function patchPage(page: Page): void {
  if (pagePatched) return;
  pagePatched = true;
  const proto = Object.getPrototypeOf(page) as Page;
  const goto = proto.goto;
  proto.goto = async function (this: Page, url, options) {
    const toLoad = options?.waitUntil === undefined || options.waitUntil === 'load';
    const current = currentTest();
    const start = performance.now();
    try {
      return await goto.call(this, url, options);
    } finally {
      const ms = performance.now() - start;
      logStep('goto', ms, current);
      if (toLoad && isAppRoute(url)) logStep('gotoApp', ms, current);
    }
  };
  const screenshot = proto.screenshot;
  proto.screenshot = function (this: Page, options) {
    return probe('screenshot', () => screenshot.call(this, options));
  };
}

function patchContext(context: BrowserContext): void {
  if (contextPatched) return;
  contextPatched = true;
  const proto = Object.getPrototypeOf(context) as BrowserContext;
  const newPage = proto.newPage;
  proto.newPage = async function (this: BrowserContext) {
    const page = await probe('newPage', () => newPage.call(this));
    patchPage(page);
    return page;
  };
}

export function patchBrowser(browser: Browser): void {
  if (patched) return;
  patched = true;
  const proto = Object.getPrototypeOf(browser) as Browser;
  const newContext = proto.newContext;
  proto.newContext = async function (this: Browser, options) {
    const context = await probe('newContext', () => newContext.call(this, options));
    patchContext(context);
    return context;
  };
  const analyze = AxeBuilder.prototype.analyze;
  AxeBuilder.prototype.analyze = function (this: AxeBuilder) {
    return probe('axeScan', () => analyze.call(this));
  };
}
