import { TestBed } from '@angular/core/testing';
import { userEvent } from 'vitest/browser';
import { CONVEX_CLIENT } from '../core/data/convex';
import type { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import {
  expectEveryControlInTabOrder,
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../core/testing/browser/accessible';
import { openScreen } from '../core/testing/browser/open-screen';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import { screenNamed } from '../testing/screens/screen-list';
import { LONGEST_NAME, overLimit, pastDueOf, pastDueOfCreator } from './testing/limit-refusals';

/** The back link, the three fields, and the button. */
const FORM_STOPS = 5;

const REFUSALS = [
  { refusal: 'the limit', failure: overLimit('organization_limit'), links: 0 },
  { refusal: 'a past-due bill they can pay', failure: pastDueOf(), links: 1 },
  { refusal: 'the bill of the longest name', failure: pastDueOf(LONGEST_NAME), links: 1 },
  { refusal: 'an organization they only created', failure: pastDueOfCreator(), links: 0 },
];

async function refuse(failure: Error) {
  const root = await openScreen(screenNamed('the create organization page'));
  await userEvent.type(root.querySelector('#name')!, 'Coastal Bend Rec Club');
  await userEvent.click(root.querySelector('button[type="submit"]')!);
  const convex = TestBed.inject(CONVEX_CLIENT) as unknown as FakeConvexClient;
  await vi.waitFor(() => expect(convex.calls).toHaveLength(1));
  convex.calls[0].reject(failure);
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('alert'));
  await settleLayout();
  return { root, alert: document.activeElement as HTMLElement };
}

describe.each(REFUSALS)('Create organization refused over $refusal', ({ failure, links }) => {
  it('passes axe, the Tab order, 44px targets, and reflow on a phone, with the alert in view', async () => {
    await setScreen(PHONE);
    await useTouch();
    const { root, alert } = await refuse(failure);
    const { top, bottom } = alert.getBoundingClientRect();
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(innerHeight);
    expect(alert.scrollWidth, 'nothing is cut off').toBeLessThanOrEqual(alert.clientWidth);
    await expectNoAxeViolations(root);
    expectTouchTargets(root);
    await expectEveryControlInTabOrder(root, FORM_STOPS + links);
    await expectReflow();
  });

  it('passes axe and the Tab order on a desktop', async () => {
    await setScreen(DESKTOP);
    const { root } = await refuse(failure);
    await expectNoAxeViolations(root);
    await expectEveryControlInTabOrder(root, FORM_STOPS + links);
  });
});
