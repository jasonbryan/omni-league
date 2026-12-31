import { expect } from 'vitest';
import { text } from './admin-harness';

interface Opened {
  flush: () => Promise<void>;
  convex: { calls: readonly unknown[] };
}

export const question = () => document.querySelector<HTMLElement>('[role="alertdialog"]');

const buttons = () => [...question()!.querySelectorAll('button')];

export async function goAhead({ flush }: Pick<Opened, 'flush'>): Promise<void> {
  buttons().at(-1)!.click();
  await flush();
}

/** The question that `press` opens names what goes, sends nothing, and gives focus back when it is dismissed. */
export async function expectQuestion(
  { flush, convex }: Opened,
  press: () => Promise<unknown>,
  opener: () => Element | null | undefined,
  {
    heading,
    body,
    keep = 'Cancel',
    action,
  }: { heading: string; body: string; keep?: string; action: string },
): Promise<void> {
  const sent = convex.calls.length;
  const dismissals = [
    () => buttons()[0].click(),
    () =>
      buttons()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  ];
  for (const dismiss of dismissals) {
    await press();
    expect(text(question()!.querySelector('h2'))).toBe(heading);
    expect(text(question()!.querySelector('p'))).toBe(body);
    expect(buttons().map((button) => text(button))).toEqual([keep, action]);
    expect(document.activeElement).toBe(buttons()[0]);
    dismiss();
    await flush();
    expect(question()).toBeNull();
    expect(document.activeElement).toBe(opener());
  }
  expect(convex.calls).toHaveLength(sent);
}
