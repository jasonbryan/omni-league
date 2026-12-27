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

/** Makes `pointer: coarse` match, as on a phone. */
export async function setTouch(enabled: boolean): Promise<void> {
  await (cdp() as DevTools).send('Emulation.setTouchEmulationEnabled', { enabled });
}

/** An error under the field just left renders after the focus scroll, so a check waits for it. */
export async function settleLayout(): Promise<void> {
  let last = scrollY;
  for (let still = 0, frame = 0; still < 3 && frame < 60; frame++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    still = scrollY === last ? still + 1 : 0;
    last = scrollY;
  }
}
