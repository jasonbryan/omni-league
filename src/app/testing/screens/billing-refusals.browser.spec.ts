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
import { provideFocusMainAfterNavigation } from '../../core/focus-main';
import { CONVEX_CLIENT } from '../../core/data/convex';
import type { FakeConvexClient } from '../../core/data/convex/testing/fake-convex-client';
import { overFeeLimitRefusal } from '../../organizations/admin/testing/over-fee-limit';
import {
  disconnectedRefusal,
  notActiveRefusal,
  pastDueRefusal,
} from '../../organizations/admin/testing/billing-pauses';
import type { NamedScreen } from './screen';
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
const NOT_ACTIVE = {
  over: 'a Stripe account that takes no payments',
  refusal: () => notActiveRefusal('/app/organizations/gulf-coast-sport-social/payments'),
  says: 'Go to Payments',
};
const NOT_ACTIVE_FOR_A_MANAGER = {
  over: 'a Stripe account an owner must set up',
  refusal: () => notActiveRefusal(null),
  says: 'Ask an owner.',
};
const PAST_DUE_FOR_AN_ADMIN = {
  over: 'a past-due bill an owner must pay',
  refusal: pastDueRefusal,
  says: 'Ask an owner to pay it.',
  role: 'admin',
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

/** The buttons that publish what a pause of billing keeps a draft. */
const PUBLISHING = [
  { screen: 'the league management page', press: [/^Publish/, /^Publish season$/] },
  { screen: 'the tournament management page', press: [/^Publish/, /^Publish tournament$/] },
];
const PUBLISHING_PLACES = [
  { screen: 'the camp management page', press: [/^Publish/, /^Publish camp$/] },
  { screen: 'the training management page', press: [/^Publish/, /^Publish training program$/] },
];
const PUBLISHING_ANYTHING = [...PUBLISHING, ...PUBLISHING_PLACES];

/** The buttons that add a billed fee. */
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
  ...PUBLISHING_ANYTHING.map((action) => ({ ...action, ...NOT_ACTIVE })),
  ...PUBLISHING.map((action) => ({ ...action, ...PAST_DUE_FOR_AN_ADMIN })),
];
const REFUSED_WITHOUT_LINK = [
  ...PUBLISHING.map((action) => ({ ...action, role: 'assigned' })),
  ...PUBLISHING_PLACES.map((action) => ({ ...action, role: 'manager' })),
].map((action) => ({ ...action, ...NOT_ACTIVE_FOR_A_MANAGER }));
type Refused = (typeof REFUSED)[number] & { role?: string };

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

/** The screen as someone with that role sees it. */
function screenAs(name: string, role: string): NamedScreen {
  const screen = screenNamed(name);
  const answers = Object.entries(screen.answers).map(([query, answer]) => [
    query,
    typeof answer === 'object' && answer !== null && 'role' in answer
      ? { ...answer, role }
      : answer,
  ]);
  return { ...screen, answers: Object.fromEntries(answers) as NamedScreen['answers'] };
}

async function refuse({ screen, press: names, refusal, says, role = 'owner' }: Refused) {
  const root = await openScreen(screenAs(screen, role));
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

const TITLE = '$press.0 on $screen, refused over $over';

describe.each([...REFUSED, ...REFUSED_WITHOUT_LINK])(TITLE, (refused) => {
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
});

describe.each(REFUSED)(TITLE, (refused) => {
  it('is one press from the Payments page, which takes focus and has no dialog over it', async () => {
    await setScreen(PHONE);
    TestBed.configureTestingModule({ providers: [provideFocusMainAfterNavigation()] });
    const { alert } = await refuse(refused);
    const link = alert.querySelector('a')!;
    const focused: string[] = [];
    const record = ({ target }: FocusEvent) => {
      if (target !== link) focused.push((target as HTMLElement).id);
    };
    document.addEventListener('focusin', record);
    onTestFinished(() => {
      document.removeEventListener('focusin', record);
    });
    await userEvent.click(link);
    await vi.waitFor(() => {
      expect(TestBed.inject(Router).url).toMatch(/\/payments$/);
      expect(dialog()).toBeNull();
      expect(document.querySelector('.cdk-overlay-backdrop')).toBeNull();
      expect(focused).toEqual(['main']);
    });
  });
});
