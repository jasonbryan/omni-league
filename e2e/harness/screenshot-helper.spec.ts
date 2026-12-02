import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import { screenshot, screenshotFile } from '../support/screenshot';

type Rgb = readonly [number, number, number];

interface Decoded {
  width: number;
  height: number;
  pixels: Rgb[];
  /** The rows, top to bottom, where the pixel at the searched `x` is exactly the searched colour. */
  rows: number[];
}

const HOVER_FILL: Rgb = [255, 0, 0];
const PLAIN_FILL: Rgb = [0, 0, 255];
const BAR_FILL: Rgb = [200, 0, 200];
const POPUP_FILL: Rgb = [0, 160, 0];

const fixture = (body: string, style: string): string =>
  '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1">' +
  `<title>Fixture</title><style>html,body{margin:0}${style}</style></head><body>${body}</body></html>`;

// A full-page capture of a page that fits the viewport keeps touch emulation, so these fixtures
// are taller than 800px.
// The pointer sits at y=30, over `.spacer` in the touch layout and over `.button` in the
// pointer-fine layout, where both are 20px tall.
const HOVER_POINTER = { x: 180, y: 30 };
const HOVER_PAGE = fixture(
  '<div class="spacer"></div><div class="button"></div>',
  'body{min-height:1000px}.spacer,.button{height:44px}.spacer{background:rgb(220,220,220)}' +
    `.button{background:rgb(${PLAIN_FILL.join(',')})}` +
    '@media (pointer: fine){.spacer,.button{height:20px}}' +
    `@media (hover: hover){.button:hover{background:rgb(${HOVER_FILL.join(',')})}}`,
);
const TALL_PAGE = fixture(
  '<div class="target"></div>',
  `body{min-height:1000px}.target{height:44px;background:rgb(${PLAIN_FILL.join(',')})}` +
    '@media (pointer: fine){.target{height:20px}}',
);
const STICKY_PAGE = fixture(
  '<div class="bar"></div><div class="body"></div><div class="last"></div>',
  `.bar{position:sticky;top:0;height:50px;background:rgb(${BAR_FILL.join(',')})}` +
    '.body{height:1910px;background:rgb(240,240,240)}' +
    `.last{height:40px;background:rgb(${PLAIN_FILL.join(',')})}`,
);
const LOCKED_PAGE = fixture(
  '<div style="height:2000px;background:rgb(240,240,240)"></div>',
  'html{overflow:hidden}',
);
const WIDE_PAGE = fixture(
  '<div style="width:600px;height:2000px;background:rgb(240,240,240)"></div>',
  '',
);
// The popup moves 20 ms after a resize or a scroll, as CDK `reposition` does.
const POPUP_PAGE = fixture(
  '<div class="trigger"></div><div class="popup"></div>' +
    '<script>' +
    "const trigger=document.querySelector('.trigger');" +
    "const popup=document.querySelector('.popup');" +
    'const place=()=>{popup.style.top=trigger.getBoundingClientRect().bottom+"px"};' +
    "for(const type of ['resize','scroll']){addEventListener(type,()=>{setTimeout(place,20)})}" +
    'place();' +
    '</script>',
  'body{height:2000px}' +
    '.trigger{position:absolute;top:900px;left:0;width:200px;height:40px;background:rgb(240,240,240)}' +
    `.popup{position:fixed;left:0;width:200px;height:60px;background:rgb(${POPUP_FILL.join(',')})}`,
);

test.describe('the screenshot helper on a touch page', () => {
  test.skip(
    ({ browserName, isMobile }) => browserName !== 'chromium' || !isMobile,
    'the helper changes only a Chromium touch capture',
  );

  async function decode(
    page: Page,
    png: Buffer,
    points: readonly { x: number; y: number }[],
    column: { x: number; colour: Rgb },
  ): Promise<Decoded> {
    const reader = await page.context().newPage();
    try {
      return await reader.evaluate(
        async ({ base64, probes, search }) => {
          const image = new Image();
          image.src = `data:image/png;base64,${base64}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext('2d', { willReadFrequently: true });
          if (!context) throw new Error('no 2d context');
          context.drawImage(image, 0, 0);
          const colourAt = (x: number, y: number): [number, number, number] => {
            const [r = -1, g = -1, b = -1] = context.getImageData(x, y, 1, 1).data;
            return [r, g, b];
          };
          const rows: number[] = [];
          for (let y = 0; y < canvas.height; y++) {
            const [r, g, b] = colourAt(search.x, y);
            if (r === search.colour[0] && g === search.colour[1] && b === search.colour[2]) {
              rows.push(y);
            }
          }
          return {
            width: canvas.width,
            height: canvas.height,
            pixels: probes.map((probe) => colourAt(probe.x, probe.y)),
            rows,
          };
        },
        { base64: png.toString('base64'), probes: points, search: column },
      );
    } finally {
      await reader.close();
    }
  }

  async function pageState(page: Page): Promise<unknown> {
    return {
      viewport: page.viewportSize(),
      ...(await page.evaluate(() => ({
        scrollX: window.scrollX,
        scrollY: window.scrollY,
        coarse: matchMedia('(pointer: coarse)').matches,
      }))),
    };
  }

  /** Captures through `screenshot()`, checks the page is as it was, and returns the file's PNG. */
  async function captured(
    page: Page,
    testInfo: Parameters<typeof screenshot>[1],
    name: string,
  ): Promise<Buffer> {
    const before = await pageState(page);
    await screenshot(page, testInfo, name);
    expect(await pageState(page)).toEqual(before);
    const width = page.viewportSize()?.width ?? 0;
    return readFile(screenshotFile(testInfo.config.rootDir, name, width, 'chromium'));
  }

  async function scrollTo(page: Page, x: number, y: number): Promise<void> {
    await page.evaluate(
      ([left, top]) => {
        window.scrollTo(left ?? 0, top ?? 0);
      },
      [x, y],
    );
    await expect.poll(() => page.evaluate(() => [scrollX, scrollY])).toEqual([x, y]);
  }

  test('a button with a hover fill under the last pointer position draws its plain fill', async ({
    page,
  }, testInfo) => {
    await page.setContent(HOVER_PAGE);
    await page.mouse.move(HOVER_POINTER.x, HOVER_POINTER.y);
    const png = await captured(page, testInfo, 'harness-hover');
    const { pixels } = await decode(page, png, [{ x: 10, y: 60 }], { x: 10, colour: PLAIN_FILL });
    expect(pixels).toEqual([PLAIN_FILL]);
  });

  test('an element that is 44px tall under a coarse pointer draws 44px tall', async ({
    page,
  }, testInfo) => {
    await page.setContent(TALL_PAGE);
    const png = await captured(page, testInfo, 'harness-coarse-height');
    const { rows } = await decode(page, png, [], { x: 10, colour: PLAIN_FILL });
    expect(rows).toHaveLength(44);
  });

  test('a scrolled page is as wide as the viewport and as tall as the document, with the sticky bar once at the top', async ({
    page,
  }, testInfo) => {
    await page.setContent(STICKY_PAGE);
    await scrollTo(page, 0, 1200);
    const documentHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(documentHeight).toBe(2000);
    const png = await captured(page, testInfo, 'harness-sticky');
    const decoded = await decode(
      page,
      png,
      [
        { x: 10, y: 10 },
        { x: 10, y: documentHeight - 10 },
      ],
      { x: 10, colour: BAR_FILL },
    );
    expect(decoded.width).toBe(360);
    expect(decoded.height).toBe(documentHeight);
    expect(decoded.rows[0]).toBe(0);
    expect(decoded.rows).toHaveLength(50);
    expect(decoded.pixels).toEqual([BAR_FILL, PLAIN_FILL]);
  });

  test('a page locked against scrolling is captured at the viewport size', async ({
    page,
  }, testInfo) => {
    await page.setContent(LOCKED_PAGE);
    const png = await captured(page, testInfo, 'harness-locked');
    const { width, height } = await decode(page, png, [], { x: 0, colour: PLAIN_FILL });
    expect([width, height]).toEqual([360, 800]);
  });

  test('a popup that moves 20 ms after a resize is drawn directly under its trigger', async ({
    page,
  }, testInfo) => {
    await page.setContent(POPUP_PAGE);
    await scrollTo(page, 0, 600);
    await expect
      .poll(() =>
        page.evaluate(() => document.querySelector('.popup')?.getBoundingClientRect().top),
      )
      .toBe(340);
    const png = await captured(page, testInfo, 'harness-popup');
    const { rows } = await decode(page, png, [], { x: 10, colour: POPUP_FILL });
    expect(rows[0]).toBe(940);
    expect(rows).toHaveLength(60);
    const popupTop = await page.evaluate(
      () => document.querySelector('.popup')?.getBoundingClientRect().top,
    );
    expect(popupTop).toBe(340);
  });

  test('the viewport, the scroll position, and the touch media are restored when the page scrolls both ways', async ({
    page,
  }, testInfo) => {
    await page.setContent(WIDE_PAGE);
    await scrollTo(page, 40, 600);
    const png = await captured(page, testInfo, 'harness-restore');
    const { height } = await decode(page, png, [], { x: 0, colour: PLAIN_FILL });
    expect(height).toBe(2000);
    expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([40, 600]);
  });

  test.describe('control: a full-page capture, the fault the helper avoids', () => {
    test('draws the hover fill', async ({ page }) => {
      await page.setContent(HOVER_PAGE);
      await page.mouse.move(HOVER_POINTER.x, HOVER_POINTER.y);
      const png = await page.screenshot({ fullPage: true });
      const { pixels } = await decode(page, png, [{ x: 10, y: 30 }], {
        x: 10,
        colour: HOVER_FILL,
      });
      expect(pixels).toEqual([HOVER_FILL]);
    });

    test('draws the 20px height', async ({ page }) => {
      await page.setContent(TALL_PAGE);
      const png = await page.screenshot({ fullPage: true });
      const { rows } = await decode(page, png, [], { x: 10, colour: PLAIN_FILL });
      expect(rows).toHaveLength(20);
    });
  });
});
