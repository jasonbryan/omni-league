import type { CDPSession, ElementHandle, Page, TestInfo } from '@playwright/test';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

function screenshotFile(rootDir: string, name: string, width: number, browserName: string): string {
  const browser = browserName === 'chromium' ? '' : `-${browserName}`;
  return join(rootDir, 'screenshots', `${name}-${width}${browser}.png`);
}

const nextFrames = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });

interface PageExtent {
  coarsePointer: boolean;
  scrollX: number;
  scrollY: number;
  scrollHeight: number;
  locked: boolean;
  overlayPane: boolean;
}

function measurePage(): PageExtent {
  const root = getComputedStyle(document.documentElement).overflowY;
  const viewportOverflow = root === 'visible' ? getComputedStyle(document.body).overflowY : root;
  const locked = viewportOverflow === 'hidden' || viewportOverflow === 'clip';
  return {
    coarsePointer: matchMedia('(pointer: coarse)').matches,
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    scrollHeight: locked ? 0 : document.documentElement.scrollHeight,
    locked,
    overlayPane: document.querySelector('.cdk-overlay-pane') !== null,
  };
}

const WEBKIT_CAPTURE_LIMIT_PX = 32767;

async function capturePage(page: Page): Promise<Buffer> {
  const viewport = page.viewportSize();
  const chromium = page.context().browser()?.browserType().name() === 'chromium';
  const extent = viewport && chromium ? await page.evaluate(measurePage) : undefined;
  if (extent && !extent.coarsePointer && capturableFromTop(extent)) {
    return captureFromTop(page, extent);
  }
  if (!viewport || !extent?.coarsePointer) {
    return page.screenshot({ ...(await fullPage(page, chromium)), animations: 'disabled' });
  }
  const height = Math.max(viewport.height, extent.scrollHeight);
  if (height === viewport.height) return page.screenshot({ animations: 'disabled' });
  await page.setViewportSize({ width: viewport.width, height });
  try {
    await page.evaluate(nextFrames);
    return await page.screenshot({ animations: 'disabled' });
  } finally {
    await page.setViewportSize(viewport);
    await page.evaluate(
      ({ x, y }) => {
        window.scrollTo(x, y);
      },
      { x: extent.scrollX, y: extent.scrollY },
    );
    await page.evaluate(nextFrames);
  }
}

type FullPageOptions = Pick<NonNullable<Parameters<Page['screenshot']>[0]>, 'fullPage' | 'clip'>;

async function fullPage(page: Page, chromium: boolean): Promise<FullPageOptions> {
  if (chromium) return { fullPage: true };
  const devicePixelRatio = await page.evaluate(() => window.devicePixelRatio);
  return {
    fullPage: true,
    clip: {
      x: 0,
      y: 0,
      width: Number.MAX_SAFE_INTEGER,
      height: Math.floor(WEBKIT_CAPTURE_LIMIT_PX / devicePixelRatio),
    },
  };
}

function capturableFromTop(extent: PageExtent): boolean {
  const scrolled = extent.scrollX > 0 || extent.scrollY > 0;
  return scrolled && !extent.locked && !extent.overlayPane;
}

async function scrollPage(page: Page, x: number, y: number): Promise<void> {
  await page.evaluate(
    ([left, top]) => {
      window.scrollTo({ left, top, behavior: 'instant' });
    },
    [x, y] as const,
  );
}

const HOVER_RETURN_TIMEOUT_MS = 1000;

interface Restore {
  pointerOff: Node | undefined;
  x: number;
  y: number;
  awaitHover: boolean;
  timeout: number;
}

function restorePage({ pointerOff, x, y, awaitHover, timeout }: Restore): Promise<void> {
  const hoverBack = awaitHover
    ? new Promise<void>((resolve) => {
        const done = (): void => {
          removeEventListener('mouseover', done, true);
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(done, timeout);
        addEventListener('mouseover', done, true);
      })
    : Promise.resolve();
  pointerOff?.parentNode?.removeChild(pointerOff);
  window.scrollTo({ left: x, top: y, behavior: 'instant' });
  return hoverBack;
}

const cdpSessions = new WeakMap<Page, CDPSession>();

async function cdpSession(page: Page): Promise<CDPSession> {
  const existing = cdpSessions.get(page);
  if (existing) return existing;
  const session = await page.context().newCDPSession(page);
  cdpSessions.set(page, session);
  return session;
}

async function captureFromTop(page: Page, extent: PageExtent): Promise<Buffer> {
  const session = await cdpSession(page);
  const hovered: number[] = [];
  let pointerOff: ElementHandle | undefined;
  try {
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const { root } = await session.send('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await session.send('DOM.querySelectorAll', {
      nodeId: root.nodeId,
      selector: ':hover',
    });
    pointerOff = await page.addStyleTag({ content: '* { pointer-events: none !important; }' });
    for (const nodeId of nodeIds) {
      await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
      hovered.push(nodeId);
    }
    await scrollPage(page, 0, 0);
    await page.evaluate(nextFrames);
    return await page.screenshot({ fullPage: true, animations: 'disabled' });
  } finally {
    await page.evaluate(restorePage, {
      pointerOff,
      x: extent.scrollX,
      y: extent.scrollY,
      awaitHover: hovered.length > 0,
      timeout: HOVER_RETURN_TIMEOUT_MS,
    });
    await page.evaluate(nextFrames);
    for (const nodeId of hovered) {
      await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
    }
    await session.send('CSS.disable');
    await session.send('DOM.disable');
  }
}

export async function screenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  const width = page.viewportSize()?.width ?? 0;
  const file = screenshotFile(
    testInfo.config.rootDir,
    name,
    width,
    testInfo.project.use.browserName ?? 'chromium',
  );
  const png = await capturePage(page);
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${String(testInfo.workerIndex)}.tmp`;
  await writeFile(temporary, png);
  await rename(temporary, file);
  await testInfo.attach(`${name}-${width}.png`, { body: png, contentType: 'image/png' });
}
