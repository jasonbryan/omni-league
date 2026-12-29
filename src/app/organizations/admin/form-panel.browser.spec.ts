import { userEvent } from 'vitest/browser';
import { openScreen } from '../../core/testing/browser/open-screen';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../../core/testing/browser/screen';
import { screenNamed } from '../../testing/screens/screen-list';

describe('FormPanel in a browser', () => {
  async function open() {
    const root = await openScreen(screenNamed('the admin locations tab'));
    const button = [...root.querySelectorAll<HTMLElement>('main button')].find(
      (candidate) => candidate.textContent.trim() === 'Add a location',
    )!;
    await userEvent.click(button);
    await vi.waitFor(() => expect(document.querySelector('hlm-sheet-content')).not.toBeNull());
    await settleLayout();
    return document.querySelector('hlm-sheet-content')!;
  }

  it('covers the whole screen on a phone', async () => {
    await setScreen(PHONE);
    const { left, top, width, height } = (await open()).getBoundingClientRect();
    expect([left, top, width, height]).toEqual([0, 0, PHONE.width, PHONE.height]);
  });

  it('is a full-height column at the end side on a desktop', async () => {
    await setScreen(DESKTOP);
    const { top, right, width, height } = (await open()).getBoundingClientRect();
    expect([top, right, height]).toEqual([0, DESKTOP.width, DESKTOP.height]);
    expect(width).toBeLessThan(DESKTOP.width / 2);
  });

  it('stays open after a press outside, with what was typed', async () => {
    await setScreen(DESKTOP);
    const panel = await open();
    const name = panel.querySelector<HTMLInputElement>('#name')!;
    await userEvent.fill(name, 'Mustang Courts');
    document.querySelector<HTMLElement>('.cdk-overlay-backdrop')!.click();
    await settleLayout();
    expect(panel.isConnected).toBe(true);
    expect(name.value).toBe('Mustang Courts');
  });
});
