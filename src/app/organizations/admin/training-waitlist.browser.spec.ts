import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import { userEvent } from 'vitest/browser';
import { TRAINING_WAITLIST_MESSAGES } from '../../../../convex/lib/trainingWaitlist';
import { CONVEX_CLIENT } from '../../core/data/convex';
import type { FakeConvexClient } from '../../core/data/convex/testing/fake-convex-client';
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
import { screenNamed } from '../../testing/screens/screen-list';
import { SUPPORT_CONTACT } from '../../verify-email/support-contact';
import {
  CLASSES,
  GET_TRAINING,
  LIST_CLASSES,
  PUBLISHED_TRAINING,
} from './testing/training-harness';

const SCREEN = screenNamed('the training management page');
const WAITING = {
  trainingWaitlistEntryId: 'tw_maya',
  name: 'Maya R.',
  guardian: { name: 'Demo Guardian', email: 'guardian@example.test' },
  requestedAt: Date.UTC(2027, 0, 1, 18),
  canPromote: true,
  hasPlace: true,
};

/** Promote refused because a class payment can only be settled by support. */
async function refusedOverUnconfirmedPayment() {
  TestBed.configureTestingModule({
    providers: [{ provide: SUPPORT_CONTACT, useValue: 'help@example.com' }],
  });
  const root = await openScreen({
    ...SCREEN,
    answers: {
      ...SCREEN.answers,
      [GET_TRAINING]: { ...PUBLISHED_TRAINING, waitlistCount: 1 },
      [LIST_CLASSES]: CLASSES,
      'trainingWaitlist:listForTraining': [WAITING],
    },
  });
  const waitlist = root.querySelector<HTMLElement>('app-training-waitlist')!;
  await userEvent.click(waitlist.querySelector('tbody button')!);
  const convex = TestBed.inject(CONVEX_CLIENT) as unknown as FakeConvexClient;
  convex.calls[0].reject(
    new ConvexError({
      code: 'classPaymentOpen',
      unconfirmed: true,
      message: TRAINING_WAITLIST_MESSAGES.classPaymentUnconfirmed(WAITING.name),
    }),
  );
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('alert'));
  await settleLayout();
  const contact = waitlist.querySelector<HTMLElement>('[data-testid="support-contact"]');
  expect(contact, 'the support address').not.toBeNull();
  return { waitlist, alert: document.activeElement!, contact: contact! };
}

describe('the waitlist of a training program, refused over a payment support must settle', () => {
  it('shows the alert and the support address under it in view on a phone, with axe, 44px targets, and reflow', async () => {
    await setScreen(PHONE);
    await useTouch();
    const { waitlist, alert, contact } = await refusedOverUnconfirmedPayment();
    const [above, below] = [alert, contact].map((element) => element.getBoundingClientRect());
    expect(above.top).toBeGreaterThanOrEqual(0);
    expect(below.top).toBeGreaterThanOrEqual(above.bottom);
    expect(below.bottom).toBeLessThanOrEqual(innerHeight);
    await expectNoAxeViolations(waitlist);
    expectTouchTargets(waitlist);
    await expectReflow();
  });

  it('reaches the support address with the next Tab on a desktop, and passes axe', async () => {
    await setScreen(DESKTOP);
    const { waitlist, contact } = await refusedOverUnconfirmedPayment();
    await userEvent.tab();
    expect(document.activeElement).toBe(contact.querySelector('a'));
    await expectNoAxeViolations(waitlist);
  });
});
