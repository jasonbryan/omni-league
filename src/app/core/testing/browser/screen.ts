import { onTestFinished } from 'vitest';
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

const emulateTouch = (enabled: boolean) =>
  (cdp() as DevTools).send('Emulation.setTouchEmulationEnabled', { enabled });

export async function useTouch(): Promise<void> {
  onTestFinished(async () => {
    await emulateTouch(false);
  });
  await emulateTouch(true);
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

export async function settleLayout(): Promise<void> {
  let last = scrollY;
  for (let still = 0, frame = 0; still < 2 && frame < 60; frame++) {
    await nextFrame();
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
  while (finite.some(({ playState }) => playState === 'running')) await nextFrame();
}
