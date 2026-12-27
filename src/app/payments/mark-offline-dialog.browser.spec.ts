import type { Id } from '../../../convex/_generated/dataModel';
import {
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import { setBrowserOnline } from '../organizations/admin/testing/offline-view';
import type { MarkOfflineTarget } from './mark-offline-text';
import { openMarkOffline } from './testing/mark-offline-harness';
import { OFFLINE_QUOTE, offlineQuote, refusedQuote } from './testing/offline-quote';

const NAME = 'The Extraordinarily Long Named Beach Volleyball Team';
const TEAM: MarkOfflineTarget = { kind: 'team', teamId: 'team_1' as Id<'teams'>, name: NAME };
const QUOTE = offlineQuote({ name: NAME });

const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]')!;
const content = () => dialog().querySelector<HTMLElement>('[data-slot="alert-dialog-content"]')!;

const question = () => openMarkOffline(TEAM, QUOTE);

async function loadFailed() {
  const o = await openMarkOffline(TEAM);
  o.subscription(OFFLINE_QUOTE)!.fail(new Error('Server Error'));
  await o.flush();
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

  it('keeps its height when the fee loads', async () => {
    await setScreen(PHONE);
    const o = await openMarkOffline(TEAM);
    await settleLayout();
    const height = () => content().getBoundingClientRect().height;
    const loading = height();
    await o.answer(QUOTE);
    expect(height()).toBe(loading);
  });
});
