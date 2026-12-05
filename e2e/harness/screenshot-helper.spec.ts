import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import { nextFrames, screenshot, screenshotFile } from '../support/screenshot';

type Rgb = readonly [number, number, number];

interface Decoded {
  width: number;
  height: number;
  pixels: Rgb[];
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

// These fixtures are taller than the 800px viewport, so the helper takes its resize path.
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

const FOOT_FILL: Rgb = [0, 120, 120];
const sidebarPage = (main: string, style: string): string =>
  fixture(
    `<div class="sidebar"><div class="foot"></div></div><div class="main">${main}</div>`,
    'body{display:flex;align-items:flex-start}' +
      '.sidebar{position:sticky;top:0;width:200px;height:100dvh;display:flex;flex-direction:column;' +
      `justify-content:flex-end;background:rgb(${BAR_FILL.join(',')})}` +
      `.foot{height:40px;background:rgb(${FOOT_FILL.join(',')})}` +
      '.main{position:relative;flex:1;height:2000px}' +
      style,
  );
const HOVER_BUTTONS =
  '<button id="a" type="button"></button><button id="b" type="button"></button>';
const HOVER_BUTTONS_STYLE =
  '.main button{position:absolute;left:50px;width:200px;height:40px;border:0;padding:0;' +
  `background:rgb(${PLAIN_FILL.join(',')})}#a{top:300px}#b{top:900px}` +
  `@media (hover: hover){.main button:hover{background:rgb(${HOVER_FILL.join(',')})}}`;
const HOVER_BUTTONS_PAGE = sidebarPage(HOVER_BUTTONS, HOVER_BUTTONS_STYLE);
const TRANSITION_BUTTONS_PAGE = sidebarPage(
  HOVER_BUTTONS,
  `${HOVER_BUTTONS_STYLE}.main button{transition:background-color 60s linear}`,
);
const GROUP_HOVER_PAGE = sidebarPage(
  '<div class="group"><div class="child"></div></div>',
  '.group{position:absolute;top:900px;left:50px;width:200px;height:80px;background:rgb(240,240,240)}' +
    `.child{height:40px;background:rgb(${PLAIN_FILL.join(',')})}` +
    `.group:hover .child{background:rgb(${HOVER_FILL.join(',')})}`,
);
const OVERLAY_PAGE = sidebarPage(
  '<div class="cdk-overlay-container"><div class="cdk-overlay-connected-position-bounding-box">' +
    '<div class="cdk-overlay-pane">Options</div></div></div>',
  '.cdk-overlay-container{position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none}' +
    '.cdk-overlay-connected-position-bounding-box{position:absolute;top:300px;left:300px}',
);
const WIDE_BOX_PAGE = fixture(
  '<div style="width:2000px;height:2000px;background:rgb(240,240,240)"></div>',
  '',
);

const TOP_FILL = BAR_FILL;
const LAST_FILL = PLAIN_FILL;
const WEBKIT_LIMIT_PX = 32767;
const tallPage = (height: number, style = ''): string =>
  fixture(
    '<div class="top"></div><div class="middle"></div><div class="last"></div>',
    `.top,.last{height:100px}.top{background:rgb(${TOP_FILL.join(',')})}` +
      `.middle{height:${String(height - 200)}px;background:rgb(240,240,240)}` +
      `.last{background:rgb(${LAST_FILL.join(',')})}${style}`,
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

async function scrollTo(page: Page, x: number, y: number): Promise<void> {
  await page.evaluate(
    ([left, top]) => {
      window.scrollTo(left ?? 0, top ?? 0);
    },
    [x, y],
  );
  await expect.poll(() => page.evaluate(() => [scrollX, scrollY])).toEqual([x, y]);
}

test.describe('the screenshot helper on a touch page', () => {
  test.skip(
    ({ browserName, isMobile }) => browserName !== 'chromium' || !isMobile,
    'the helper changes only a Chromium touch capture',
  );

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
    test('draws the sticky bar at the scroll position', async ({ page }) => {
      await page.setContent(STICKY_PAGE);
      await scrollTo(page, 0, 1200);
      const png = await page.screenshot({ fullPage: true });
      const { rows } = await decode(page, png, [], { x: 10, colour: BAR_FILL });
      expect(rows[0]).toBe(1200);
    });

    test('draws a page locked against scrolling at the document height', async ({ page }) => {
      await page.setContent(LOCKED_PAGE);
      const png = await page.screenshot({ fullPage: true });
      const { height } = await decode(page, png, [], { x: 0, colour: PLAIN_FILL });
      expect(height).toBe(2000);
    });
  });
});

test.describe('the screenshot helper on a scrolled pointer-fine page', () => {
  test.skip(
    ({ browserName, isMobile }) => browserName !== 'chromium' || isMobile,
    'the helper changes only a Chromium pointer-fine capture',
  );

  const POINT_A = { x: 300, y: 320 };
  const POINT_B = { x: 300, y: 920 };

  async function capture(
    page: Page,
    testInfo: Parameters<typeof screenshot>[1],
    name: string,
  ): Promise<Buffer> {
    await screenshot(page, testInfo, name);
    const width = page.viewportSize()?.width ?? 0;
    return readFile(screenshotFile(testInfo.config.rootDir, name, width, 'chromium'));
  }

  /** The setup's own `scroll` events fire at the next frame, so the count starts after it. */
  async function countScrollEvents(page: Page): Promise<() => Promise<number>> {
    await page.evaluate(nextFrames);
    await page.evaluate(() => {
      const counter = { count: 0 };
      Object.assign(window, { scrollEventCounter: counter });
      addEventListener('scroll', () => {
        counter.count++;
      });
    });
    return async () => {
      await page.evaluate(nextFrames);
      return page.evaluate(
        () =>
          (window as unknown as { scrollEventCounter: { count: number } }).scrollEventCounter.count,
      );
    };
  }

  const hovered = (page: Page, selector: string): Promise<boolean | undefined> =>
    page.evaluate((target) => document.querySelector(target)?.matches(':hover'), selector);

  async function hoverB(page: Page, content = HOVER_BUTTONS_PAGE): Promise<void> {
    await page.setContent(content);
    await scrollTo(page, 0, 600);
    await page.locator('#b').hover();
    await expect.poll(() => hovered(page, '#b')).toBe(true);
  }

  test('a scrolled page draws the sidebar from the top at the viewport height', async ({
    page,
  }, testInfo) => {
    await hoverB(page);
    const png = await capture(page, testInfo, 'harness-desktop-sidebar');
    const sidebar = await decode(page, png, [], { x: 10, colour: BAR_FILL });
    const foot = await decode(page, png, [], { x: 10, colour: FOOT_FILL });
    expect([sidebar.width, sidebar.height]).toEqual([1280, 2000]);
    expect(sidebar.rows[0]).toBe(0);
    expect(foot.rows[0]).toBe(680);
    expect(foot.rows).toHaveLength(40);
  });

  test('the hovered button keeps its hover fill and the button under the pointer at the top is drawn plain', async ({
    page,
  }, testInfo) => {
    await hoverB(page);
    const png = await capture(page, testInfo, 'harness-desktop-hover');
    const { pixels } = await decode(page, png, [POINT_A, POINT_B], { x: 0, colour: PLAIN_FILL });
    expect(pixels).toEqual([PLAIN_FILL, HOVER_FILL]);
  });

  test('a child styled by its hovered group keeps the group-hover fill', async ({
    page,
  }, testInfo) => {
    await page.setContent(GROUP_HOVER_PAGE);
    await scrollTo(page, 0, 600);
    await page.locator('.group').hover({ position: { x: 100, y: 60 } });
    await expect.poll(() => hovered(page, '.group')).toBe(true);
    const png = await capture(page, testInfo, 'harness-desktop-group-hover');
    const { pixels } = await decode(page, png, [POINT_B], { x: 0, colour: PLAIN_FILL });
    expect(pixels).toEqual([HOVER_FILL]);
  });

  test('a page with an overlay pane attached is captured where it is scrolled', async ({
    page,
  }, testInfo) => {
    await page.setContent(OVERLAY_PAGE);
    await scrollTo(page, 0, 600);
    const scrolls = await countScrollEvents(page);
    const png = await capture(page, testInfo, 'harness-desktop-overlay');
    expect(await scrolls()).toBe(0);
    const { rows } = await decode(page, png, [], { x: 10, colour: BAR_FILL });
    expect(rows[0]).toBe(600);
  });

  test('a page locked against scrolling is captured without scrolling', async ({
    page,
  }, testInfo) => {
    await page.setContent(LOCKED_PAGE);
    await scrollTo(page, 0, 600);
    const scrolls = await countScrollEvents(page);
    await capture(page, testInfo, 'harness-desktop-locked');
    expect(await scrolls()).toBe(0);
    expect(await page.evaluate(() => scrollY)).toBe(600);
  });

  test('a page scrolled sideways is scrolled for the capture and back to its offset', async ({
    page,
  }, testInfo) => {
    await page.setContent(WIDE_BOX_PAGE);
    await scrollTo(page, 40, 0);
    const scrolls = await countScrollEvents(page);
    await capture(page, testInfo, 'harness-desktop-sideways');
    expect(await scrolls()).toBeGreaterThan(0);
    expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([40, 0]);
  });

  test('the scroll position, the hover, and the document are restored after the capture', async ({
    page,
  }, testInfo) => {
    await hoverB(page);
    const html = await page.evaluate(() => document.documentElement.outerHTML);
    await capture(page, testInfo, 'harness-desktop-restore');
    expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 600]);
    expect([await hovered(page, '#b'), await hovered(page, '#a')]).toEqual([true, false]);
    expect(await page.evaluate(() => document.documentElement.outerHTML)).toBe(html);
  });

  test('a hovered button with a colour transition starts no transition during the capture', async ({
    page,
  }, testInfo) => {
    await hoverB(page, TRANSITION_BUTTONS_PAGE);
    const transitions = await page.evaluate(() => {
      for (const animation of document.getAnimations()) animation.finish();
      const started: string[] = [];
      addEventListener('transitionrun', (event) => {
        started.push((event.target as Element).id);
      });
      Object.assign(window, { transitionsStarted: started });
      return started.length;
    });
    expect(transitions).toBe(0);
    await capture(page, testInfo, 'harness-desktop-transition');
    await page.evaluate(nextFrames);
    expect(
      await page.evaluate(
        () => (window as unknown as { transitionsStarted: string[] }).transitionsStarted,
      ),
    ).toEqual([]);
  });

  test('an offline page stays offline through the capture', async ({ page, context }, testInfo) => {
    await hoverB(page);
    await page.evaluate(() => {
      const events: string[] = [];
      for (const type of ['online', 'offline']) {
        addEventListener(type, () => events.push(type));
      }
      Object.assign(window, { connectionEvents: events });
    });
    await context.setOffline(true);
    await capture(page, testInfo, 'harness-desktop-offline');
    await capture(page, testInfo, 'harness-desktop-offline');
    await page.evaluate(nextFrames);
    expect(
      await page.evaluate(() => ({
        onLine: navigator.onLine,
        events: (window as unknown as { connectionEvents: string[] }).connectionEvents,
      })),
    ).toEqual({ onLine: false, events: ['offline'] });
  });

  test('a page at the top is captured without scrolling', async ({ page }, testInfo) => {
    await page.setContent(HOVER_BUTTONS_PAGE);
    const scrolls = await countScrollEvents(page);
    await capture(page, testInfo, 'harness-desktop-top');
    expect(await scrolls()).toBe(0);
  });

  test('control: a full-page capture draws the sidebar at the scroll position', async ({
    page,
  }) => {
    await hoverB(page);
    const png = await page.screenshot({ fullPage: true });
    const { rows } = await decode(page, png, [], { x: 10, colour: BAR_FILL });
    expect(rows[0]).toBe(600);
  });
});

test.describe('the screenshot helper on a WebKit page past the capture limit', () => {
  test.skip(
    ({ browserName }) => browserName === 'chromium',
    'the helper clips only a capture that is not Chromium',
  );

  async function captured(
    page: Page,
    testInfo: Parameters<typeof screenshot>[1],
    name: string,
    content: string,
  ): Promise<Buffer> {
    await page.setContent(content);
    await screenshot(page, testInfo, name);
    const width = page.viewportSize()?.width ?? 0;
    return readFile(screenshotFile(testInfo.config.rootDir, name, width, 'webkit'));
  }

  test('a page 40000px tall is captured as its top 32767px', async ({ page }, testInfo) => {
    const png = await captured(page, testInfo, 'harness-webkit-tall', tallPage(40000));
    const decoded = await decode(page, png, [{ x: 10, y: 0 }], { x: 10, colour: LAST_FILL });
    expect([decoded.width, decoded.height]).toEqual([360, WEBKIT_LIMIT_PX]);
    expect(decoded.pixels).toEqual([TOP_FILL]);
    expect(decoded.rows).toEqual([]);
  });

  test('a page 30000px tall is captured whole', async ({ page }, testInfo) => {
    const png = await captured(page, testInfo, 'harness-webkit-short', tallPage(30000));
    const decoded = await decode(page, png, [{ x: 10, y: 29999 }], { x: 10, colour: LAST_FILL });
    expect([decoded.width, decoded.height]).toEqual([360, 30000]);
    expect(decoded.pixels).toEqual([LAST_FILL]);
  });

  test('a page locked against scrolling with a 40000px body is captured at most 32767px tall', async ({
    page,
  }, testInfo) => {
    const png = await captured(
      page,
      testInfo,
      'harness-webkit-locked',
      tallPage(40000, 'html{overflow:hidden}'),
    );
    const { height } = await decode(page, png, [], { x: 10, colour: LAST_FILL });
    expect(height).toBeLessThanOrEqual(WEBKIT_LIMIT_PX);
  });
});
