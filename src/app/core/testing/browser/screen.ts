import { onTestFinished, vi } from 'vitest';
import { cdp, page } from 'vitest/browser';

export const PHONE = { width: 360, height: 640 } as const;
export const DESKTOP = { width: 1280, height: 720 } as const;

interface Size {
  width: number;
  height: number;
}

interface DevTools {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>;
}

export async function setScreen({ width, height }: Size): Promise<void> {
  await page.viewport(width, height);
}

async function emulateTouch(enabled: boolean): Promise<void> {
  await (cdp() as DevTools).send('Emulation.setTouchEmulationEnabled', { enabled });
  // The command's answer does not promise that the page's media queries have changed yet.
  const pointer = enabled ? 'coarse' : 'fine';
  await vi.waitUntil(() => matchMedia(`(pointer: ${pointer})`).matches);
}

/** Makes `pointer: coarse` match, as on a phone, until the test ends. */
export async function useTouch(): Promise<void> {
  // Spec files share one browser page, so touch would stay on for the next file.
  onTestFinished(() => emulateTouch(false));
  await emulateTouch(true);
}

/**
 * Waits for the scroll and the finite animations to end: an error under the field just left renders
 * after the focus scroll, and a top bar link changes width after a resize.
 */
export async function settleLayout(): Promise<void> {
  let last = scrollY;
  for (let still = 0, frame = 0; still < 2 && frame < 60; frame++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    still = scrollY === last ? still + 1 : 0;
    last = scrollY;
  }
  const finite = document
    .getAnimations()
    .filter(
      ({ effect, playState, timeline }) =>
        playState === 'running' &&
        timeline === document.timeline &&
        effect?.getComputedTiming().endTime !== Infinity,
    );
  await Promise.all(finite.map(({ finished }) => finished.catch(() => undefined)));
}
