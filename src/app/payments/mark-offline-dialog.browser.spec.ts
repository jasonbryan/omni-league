import type { Id } from '../../../convex/_generated/dataModel';
import { forbidden } from '../../../convex/lib/forbidden';
import {
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import { feeLimit, overFeeLimitRefusal } from '../organizations/admin/testing/over-fee-limit';
import { pastDueRefusal } from '../organizations/admin/testing/billing-pauses';
import { setBrowserOnline } from '../organizations/admin/testing/offline-view';
import type { MarkOfflineTarget } from './mark-offline-text';
import { openMarkOffline } from './testing/mark-offline-harness';
import { OFFLINE_QUOTE, offlineQuote, refusedQuote } from './testing/offline-quote';

const NAME = 'The Extraordinarily Long Named Beach Volleyball Team';
const TEAM: MarkOfflineTarget = { kind: 'team', teamId: 'team_1' as Id<'teams'>, name: NAME };
const QUOTE = offlineQuote({ name: NAME });
const SERIES: MarkOfflineTarget = {
  ...{ kind: 'registration', place: 'series', name: 'Maya R.' },
  registration: { trainingRegistrationId: 'tr_1' as Id<'trainingRegistrations'> },
};

const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]')!;
const content = () => dialog().querySelector<HTMLElement>('[data-slot="alert-dialog-content"]')!;

const question = () => openMarkOffline(TEAM, QUOTE);

async function loadFailed() {
  const o = await openMarkOffline(TEAM);
  o.subscription(OFFLINE_QUOTE)!.fail(new Error('Server Error'));
  await o.flush();
}

async function changed() {
  const o = await question();
  o.subscription(OFFLINE_QUOTE)!.fail(forbidden());
  await o.flush();
  expect(dialog().querySelectorAll('button')).toHaveLength(1);
}

async function offline() {
  const o = await question();
  setBrowserOnline(false);
  await o.flush();
}

async function marking() {
  const o = await question();
  dialog().querySelectorAll('button')[1].click();
  await o.flush();
  return o;
}

async function failed() {
  const o = await marking();
  o.convex.calls[0].reject(new Error('Server Error'));
  await o.flush();
}

const refusedPastDue = () => refusedMark(pastDueRefusal());
const refusedOverFeeLimit = () => refusedMark(overFeeLimitRefusal({ by: 'pay_bill' }));

async function refusedMark(refusal: Error) {
  const o = await openMarkOffline(TEAM, { ...QUOTE, viewerIsOrgAdmin: true });
  dialog().querySelectorAll('button')[1].click();
  await o.flush();
  o.convex.calls[0].reject(refusal);
  await o.flush();
  expect(dialog().querySelector('[role="alert"] a')).not.toBeNull();
}

const STATES = [
  { state: 'the question', open: question },
  { state: 'loading', open: () => openMarkOffline(TEAM) },
  { state: 'load error', open: loadFailed },
  {
    state: 'refused, with a link',
    open: () =>
      openMarkOffline(TEAM, {
        ...refusedQuote(NAME, { code: 'billing_unavailable' }),
        viewerIsOrgAdmin: true,
      }),
  },
  {
    state: 'past due, with a link',
    open: () =>
      openMarkOffline(TEAM, {
        ...refusedQuote(NAME, { code: 'platform_bill_past_due' }),
        viewerIsOrgAdmin: true,
      }),
  },
  {
    state: 'past due, without a link',
    open: () => openMarkOffline(TEAM, refusedQuote(NAME, { code: 'platform_bill_past_due' })),
  },
  { state: 'refused over a past-due bill', open: refusedPastDue },
  {
    state: 'over the billed fee cap, with a link',
    open: () =>
      openMarkOffline(TEAM, {
        ...refusedQuote(NAME, {
          code: 'billed_fee_cap',
          feeLimit: feeLimit({ by: 'pay_bill' }),
        }),
        viewerIsOrgAdmin: true,
      }),
  },
  {
    state: 'over the billed fee cap, with nothing that lifts it yet',
    open: () =>
      openMarkOffline(TEAM, {
        ...refusedQuote(NAME, { code: 'billed_fee_cap', feeLimit: feeLimit() }),
        viewerIsOrgAdmin: true,
      }),
  },
  {
    state: 'over the billed fee cap, for a league organizer',
    open: () => openMarkOffline(TEAM, refusedQuote(NAME, { code: 'billed_fee_cap' })),
  },
  { state: 'refused over the billed fee cap', open: refusedOverFeeLimit },
  { state: 'changed since it opened', open: changed },
  { state: 'marking', open: marking },
  { state: 'failed', open: failed },
  { state: 'offline', open: offline },
];

describe('MarkOfflineDialog in a browser', () => {
  afterEach(() => vi.restoreAllMocks());

  describe.each(STATES)('$state', ({ open }) => {
    it('passes axe, 44px targets, and reflow on a phone, within the screen', async () => {
      await setScreen(PHONE);
      await useTouch();
      await open();
      await settleLayout();
      await expectNoAxeViolations(dialog());
      expectTouchTargets(dialog());
      expect(content().getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
      await expectReflow();
    });

    it('passes axe on a desktop', async () => {
      await setScreen(DESKTOP);
      await open();
      await settleLayout();
      await expectNoAxeViolations(dialog());
    });
  });

  it.each([
    { target: TEAM, quote: QUOTE },
    { target: SERIES, quote: offlineQuote({ name: 'Maya R.', priceCents: 10_000, feeCents: 500 }) },
  ])('keeps its height when the fee of a $target.kind loads', async ({ target, quote }) => {
    await setScreen(PHONE);
    const o = await openMarkOffline(target);
    await settleLayout();
    const height = () => content().getBoundingClientRect().height;
    const loading = height();
    await o.answer(quote);
    expect(height()).toBe(loading);
  });
});
