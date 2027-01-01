import { ConvexError } from 'convex/values';
import { userEvent } from 'vitest/browser';
import {
  expectEveryControlInTabOrder,
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import { savedMinor } from '../minors/testing/saved-minors';
import {
  ACCEPT,
  COVERED,
  FEE_SHOWN,
  FREE,
  LEO_SAVED,
  openJoin,
  PRICED,
  TEAM_PAYING,
  UNAVAILABLE,
} from './testing/join-pay-harness';

type Opened = Awaited<ReturnType<typeof openJoin>>;

const LONG_SAVED = savedMinor('Bartholomewmontgomeryfitzgeraldwashington Okafor');

async function choosingBoth(invite: Parameters<typeof openJoin>[0]): Promise<Opened> {
  const o = await openJoin(invite, { saved: [LONG_SAVED, LEO_SAVED] });
  await o.choose({ minor: LONG_SAVED });
  return o;
}

async function addingMinor(): Promise<Opened> {
  const o = await openJoin(FREE, { saved: [] });
  await o.choose({ minor: null });
  return o;
}

async function opening(): Promise<Opened> {
  const o = await openJoin(FEE_SHOWN);
  await userEvent.click(o.submitButton()!);
  await o.flush();
  await o.joins();
  expect(o.submitButton()!.textContent).toContain('Opening checkout…');
  return o;
}

async function onePlaceForTwo(): Promise<Opened> {
  const o = await choosingBoth(COVERED);
  await userEvent.click(o.submitButton()!);
  await o.flush();
  expect(o.page.querySelector('#choices-error')).not.toBeNull();
  return o;
}

async function refusedWhileCovered(): Promise<Opened> {
  const o = await openJoin(COVERED);
  await userEvent.click(o.submitButton()!);
  await o.flush();
  o.callsOf(ACCEPT)[0].reject(new ConvexError({ code: 'payments_unavailable' }));
  await o.flush();
  expect(o.page.querySelector('form [role="alert"]')).toBe(document.activeElement);
  return o;
}

async function paused(): Promise<Opened> {
  const o = await choosingBoth(FREE);
  await userEvent.click(o.submitButton()!);
  await o.flush();
  o.callsOf(ACCEPT)[0].reject(new ConvexError({ code: 'platform_bill_past_due' }));
  await o.flush();
  expect(o.page.querySelector('form [role="alert"]')).toBe(document.activeElement);
  return o;
}

const STATES = [
  { state: 'pay', open: () => openJoin(PRICED), stops: 3 },
  { state: 'pay, simulated', open: () => openJoin(FEE_SHOWN, { simulated: true }), stops: 3 },
  { state: 'pay with a minor', open: () => choosingBoth(FEE_SHOWN), stops: 4 },
  { state: 'with a new minor', open: addingMinor, stops: 5 },
  { state: 'opening Checkout', open: opening, stops: 3 },
  { state: 'team payment in progress', open: () => openJoin(TEAM_PAYING), stops: 3 },
  { state: 'covered', open: () => openJoin(COVERED), stops: 3 },
  { state: 'one place for two', open: onePlaceForTwo, stops: 4 },
  { state: 'refused while covered', open: refusedWhileCovered, stops: 3 },
  { state: 'paused', open: paused, stops: 4 },
  { state: 'unavailable', open: () => openJoin(UNAVAILABLE), stops: 1 },
];

describe('JoinTeamPage in a browser, in a season with a player price', () => {
  describe.each(STATES)('$state', ({ open, stops }) => {
    it('passes axe, the Tab order, 44px targets, and reflow on a phone', async () => {
      await setScreen(PHONE);
      await useTouch();
      const { page } = await open();
      await settleLayout();
      await expectNoAxeViolations(page);
      expectTouchTargets(page);
      await expectEveryControlInTabOrder(page, stops);
      await expectReflow();
    });

    it('passes axe and the Tab order on a desktop', async () => {
      await setScreen(DESKTOP);
      const { page } = await open();
      await settleLayout();
      await expectNoAxeViolations(page);
      await expectEveryControlInTabOrder(page, stops);
    });
  });

  it('keeps the button in place, with focus on it, from the press until Checkout opens', async () => {
    await setScreen(PHONE);
    await useTouch();
    const o = await openJoin(FEE_SHOWN);
    const top = () => o.submitButton()!.getBoundingClientRect().top + scrollY;
    const before = top();
    await userEvent.click(o.submitButton()!);
    await o.flush();
    await o.joins();
    expect(top()).toBe(before);
    expect(document.activeElement).toBe(o.submitButton());
  });
});
