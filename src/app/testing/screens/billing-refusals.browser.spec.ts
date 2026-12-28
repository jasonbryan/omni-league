import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { userEvent } from 'vitest/browser';
import {
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../../core/testing/browser/accessible';
import { openScreen } from '../../core/testing/browser/open-screen';
import {
  DESKTOP,
  PHONE,
  setScreen,
  settleLayout,
  useTouch,
} from '../../core/testing/browser/screen';
import { CONVEX_CLIENT } from '../../core/data/convex';
import type { FakeConvexClient } from '../../core/data/convex/testing/fake-convex-client';
import { overFeeLimitRefusal } from '../../organizations/admin/testing/over-fee-limit';
import {
  disconnectedRefusal,
  pastDueRefusal,
} from '../../organizations/admin/testing/billing-pauses';
import { screenNamed } from './screen-list';

const PAST_DUE = {
  over: 'a past-due bill',
  refusal: pastDueRefusal,
  says: 'Pay it on the Payments page to continue.',
};
const DISCONNECTED = {
  over: 'a disconnected Stripe account',
  refusal: disconnectedRefusal,
  says: 'Connect it on the Payments page to continue.',
};
const FEE_CAP = {
  over: 'the billed fee cap',
  refusal: () => overFeeLimitRefusal({ by: 'pay_bill' }),
  says: 'Pay it on the Payments page to continue.',
};
const FEE_CAP_WITHOUT_STRIPE = {
  over: 'the billed fee cap with no Stripe account',
  refusal: () => overFeeLimitRefusal({ by: 'set_up_stripe' }),
  says: 'Finish it on the Payments page.',
};

/** The buttons an org admin presses to publish, which only a pause of billing refuses. */
const PUBLISHING = [
  { screen: 'the league management page', press: [/^Publish/, /^Publish season$/] },
  { screen: 'the tournament management page', press: [/^Publish/, /^Publish tournament$/] },
];

/** The buttons an org admin presses to add a billed fee. */
const BILLING = [
  { screen: 'the season management page', press: [/^Place on team/, /^Place on team$/] },
  {
    screen: 'the management page of a tournament with no confirmed team',
    press: [/^Promote/],
  },
  { screen: 'the camp management page', press: [/^0 of \d+ registered/, /^Promote/] },
];

const REFUSED = [
  ...[...PUBLISHING, ...BILLING].flatMap((action) =>
    [PAST_DUE, DISCONNECTED].map((refused) => ({ ...action, ...refused })),
  ),
  ...BILLING.flatMap((action) =>
    [FEE_CAP, FEE_CAP_WITHOUT_STRIPE].map((refused) => ({ ...action, ...refused })),
  ),
];
type Refused = (typeof REFUSED)[number];

const nameOf = (element: HTMLElement) => (element.textContent ?? '').replace(/\s+/g, ' ').trim();
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');

async function press(root: HTMLElement, name: RegExp) {
  const button = [...root.querySelectorAll<HTMLElement>('button')].find(
    (candidate) => candidate.checkVisibility() && name.test(nameOf(candidate)),
  );
  expect(button, `a button named ${name}`).toBeDefined();
  await userEvent.click(button!);
  await settleLayout();
}

async function refuse({ screen, press: names, refusal, says }: Refused) {
  const root = await openScreen(screenNamed(screen));
  for (const name of names) {
    const team = dialog()?.querySelector<HTMLElement>('input[type="radio"]:not(:disabled)');
    if (team) await userEvent.click(team);
    await press(dialog() ?? root, name);
  }
  const convex = TestBed.inject(CONVEX_CLIENT) as unknown as FakeConvexClient;
  expect(convex.calls).toHaveLength(1);
  convex.calls[0].reject(refusal());
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('alert'));
  await settleLayout();
  const alert = document.activeElement as HTMLElement;
  expect(nameOf(alert)).toContain(says);
  return { alert, around: dialog() ?? root };
}

describe.each(REFUSED)('$press.0 on $screen, refused over $over', (refused) => {
  it('passes axe, 44px targets, and reflow on a phone, with the alert in view', async () => {
    await setScreen(PHONE);
    await useTouch();
    const { alert, around } = await refuse(refused);
    const { top, bottom } = alert.getBoundingClientRect();
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(innerHeight);
    await expectNoAxeViolations(around);
    expectTouchTargets(around);
    await expectReflow();
  });

  it('passes axe on a desktop', async () => {
    await setScreen(DESKTOP);
    const { around } = await refuse(refused);
    await expectNoAxeViolations(around);
  });

  it('is one press from the Payments page, and leaves no dialog over it', async () => {
    await setScreen(PHONE);
    const { alert } = await refuse(refused);
    await userEvent.click(alert.querySelector('a')!);
    await vi.waitFor(() => {
      expect(TestBed.inject(Router).url).toMatch(/\/payments$/);
      expect(dialog()).toBeNull();
      expect(document.querySelector('.cdk-overlay-backdrop')).toBeNull();
    });
  });
});
