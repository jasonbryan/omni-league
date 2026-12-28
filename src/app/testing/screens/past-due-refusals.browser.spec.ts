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
import { pastDueRefusal } from '../../organizations/admin/testing/past-due-bill';
import { screenNamed } from './screen-list';

/** Each action an org admin can press that a past-due platform bill refuses, as the buttons to press. */
const ACTIONS = [
  { screen: 'the league management page', press: [/^Publish/, /^Publish season$/] },
  { screen: 'the tournament management page', press: [/^Publish/, /^Publish tournament$/] },
  { screen: 'the season management page', press: [/^Place on team/, /^Place on team$/] },
  {
    screen: 'the management page of a tournament with no confirmed team',
    press: [/^Promote/],
  },
  { screen: 'the camp management page', press: [/^0 of \d+ registered/, /^Promote/] },
];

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

async function refuse(screen: string, names: RegExp[]) {
  const root = await openScreen(screenNamed(screen));
  for (const name of names) {
    const team = dialog()?.querySelector<HTMLElement>('input[type="radio"]:not(:disabled)');
    if (team) await userEvent.click(team);
    await press(dialog() ?? root, name);
  }
  const convex = TestBed.inject(CONVEX_CLIENT) as unknown as FakeConvexClient;
  expect(convex.calls).toHaveLength(1);
  convex.calls[0].reject(pastDueRefusal());
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('alert'));
  await settleLayout();
  const alert = document.activeElement as HTMLElement;
  expect(nameOf(alert)).toContain('Pay it on the Payments page to continue.');
  return { alert, around: dialog() ?? root };
}

describe.each(ACTIONS)(
  '$press.0 on $screen, refused over a past-due bill',
  ({ screen, press: names }) => {
    it('passes axe, 44px targets, and reflow on a phone, with the alert in view', async () => {
      await setScreen(PHONE);
      await useTouch();
      const { alert, around } = await refuse(screen, names);
      const { top, bottom } = alert.getBoundingClientRect();
      expect(top).toBeGreaterThanOrEqual(0);
      expect(bottom).toBeLessThanOrEqual(innerHeight);
      await expectNoAxeViolations(around);
      expectTouchTargets(around);
      await expectReflow();
    });

    it('passes axe on a desktop', async () => {
      await setScreen(DESKTOP);
      const { around } = await refuse(screen, names);
      await expectNoAxeViolations(around);
    });

    it('is one press from the Payments page, and leaves no dialog over it', async () => {
      await setScreen(PHONE);
      const { alert } = await refuse(screen, names);
      await userEvent.click(alert.querySelector('a')!);
      await vi.waitFor(() => {
        expect(TestBed.inject(Router).url).toMatch(/\/payments$/);
        expect(dialog()).toBeNull();
        expect(document.querySelector('.cdk-overlay-backdrop')).toBeNull();
      });
    });
  },
);
