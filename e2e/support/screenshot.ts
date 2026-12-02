import type { Page, TestInfo } from '@playwright/test';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * `-<browser>` is added for a browser other than Chromium, because `webkit-mobile` and
 * `chromium-mobile` share the 360 px width and two workers would otherwise write the same file.
 */
export function screenshotFile(
  rootDir: string,
  name: string,
  width: number,
  browserName: string,
): string {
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

/** Where the page scrolls and how tall it is; a page locked against scrolling reports no height. */
interface PageExtent {
  coarsePointer: boolean;
  scrollX: number;
  scrollY: number;
  scrollHeight: number;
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
  };
}

/**
 * The whole page as a PNG, with animations stopped at a fixed frame. On a Chromium touch project
 * the viewport grows to the page and a viewport capture is taken: a full-page capture there turns
 * touch emulation off, so the page would draw pointer-fine sizes and hover fills a phone never
 * shows. The two frames after each resize let handlers such as CDK `reposition` move popups first.
 */
export async function capturePage(page: Page): Promise<Buffer> {
  const viewport = page.viewportSize();
  const chromium = page.context().browser()?.browserType().name() === 'chromium';
  const extent = viewport && chromium ? await page.evaluate(measurePage) : undefined;
  if (!viewport || !extent?.coarsePointer) {
    return page.screenshot({ fullPage: true, animations: 'disabled' });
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

/**
 * Give each test its own `name` (add the role or case to a name a loop reuses): two tests that run
 * on different workers and share a name still write one file, and the last one wins. The write goes
 * to a temporary file first and is renamed into place, so the file is never half written.
 */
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
