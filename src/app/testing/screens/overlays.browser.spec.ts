import { userEvent } from 'vitest/browser';
import { expectNoAxeViolations, expectTouchTargets } from '../../core/testing/browser/accessible';
import { openScreen } from '../../core/testing/browser/open-screen';
import {
  DESKTOP,
  PHONE,
  setScreen,
  settleLayout,
  useTouch,
} from '../../core/testing/browser/screen';
import { screenNamed } from './screen-list';

const DIALOG = '[role="dialog"], [role="alertdialog"]';

const PHONE_ONLY = [
  { screen: 'the admin overview', button: /^Open navigation$/ },
  { screen: 'an organization page with filters', button: /^Filters/ },
];
const DESKTOP_ONLY = [{ screen: 'an organization page with filters', button: /^Gender/ }];
const EVERY_SIZE = [
  { screen: 'the admin leagues tab', button: /^Publish/ },
  { screen: 'the admin leagues tab', button: /^Create a league$/ },
  { screen: 'the admin tournaments tab', button: /^Create a tournament$/ },
  { screen: 'the admin camps tab', button: /^Create a camp$/ },
  { screen: 'the admin training tab', button: /^Create a training program$/ },
  { screen: 'the admin locations tab', button: /^Add a location$/ },
  { screen: 'the admin locations tab', button: /^Edit / },
  { screen: 'the admin staff tab', button: /^Invite staff$/ },
  { screen: 'the admin staff tab as an admin sees it', button: /^Invite staff$/ },
  { screen: 'the admin staff tab', button: /Priya Natarajan/ },
  { screen: 'the admin staff tab', button: /Maya Okafor/ },
  { screen: 'the admin staff tab', button: /dana\.whitlock/ },
  { screen: 'the admin staff tab as an admin sees it', button: /Priya Natarajan/ },
  { screen: 'the league management page', button: /^Publish/ },
  { screen: 'the league management page', button: /^Archive$/ },
  { screen: 'the league management page', button: /^Create a season$/ },
  { screen: 'the league management page', button: /^Edit details$/ },
  { screen: 'the season management page', button: /^Place on team/ },
  { screen: 'the season management page', button: /^Mark paid offline for Bravo/ },
  { screen: 'the season management page', button: /^Mark paid offline for Lena Ortiz/ },
  { screen: 'the season management page', button: /^Publish schedule/ },
  { screen: 'the season management page', button: /^Delete Alpha v Bravo, Sun, Jun 6/ },
  { screen: 'the season management page', button: /^Add a game$/ },
  { screen: 'the season management page', button: /^Generate games$/ },
  { screen: 'the season management page', button: /^Edit Alpha v Bravo, Sun, Jun 6/ },
  { screen: 'the season management page', button: /^Edit maximum teams$/ },
  {
    screen: 'the season management page',
    button: /^Edit prices$/,
    unlocked: 'seasons:getOrganizerView',
  },
  { screen: 'the team page of an organizer', button: /^Mark paid offline/ },
  { screen: 'the tournament management page', button: /^Publish/ },
  { screen: 'the tournament management page', button: /^Archive$/ },
  {
    screen: 'the tournament management page',
    button: /^Edit prices$/,
    unlocked: 'tournaments:getForManagement',
  },
  { screen: 'the tournament management page', button: /^Mark paid offline/ },
  { screen: 'the tournament management page', button: /^Edit details$/ },
  { screen: 'the management page of a tournament with a bracket', button: /^Recreate bracket$/ },
  { screen: 'the management page of a tournament with pools', button: /^Recreate pool games$/ },
  {
    screen: 'the management page of a tournament with pools and a bracket',
    button: /^Recreate bracket$/,
  },
  { screen: 'the admin details tab', button: /^Remove logo$/ },
  { screen: 'the camp management page', button: /^Publish/ },
  { screen: 'the camp management page', button: /^Archive$/ },
  { screen: 'the camp management page', button: /^Mark paid offline/ },
  { screen: 'the camp management page', button: /^Add a session$/ },
  { screen: 'the camp management page', button: /^Edit / },
  { screen: 'the camp management page', button: /^Add a coach$/ },
  { screen: 'the camp management page', button: /^Rename / },
  { screen: 'the camp management page', button: /^Give access to / },
  { screen: 'the camp management page', button: /^Remove Dana Ruiz/ },
  { screen: 'the camp management page', button: /^Remove Priya Nair/ },
  { screen: 'the training management page', button: /^Publish/ },
  { screen: 'the training management page', button: /^Archive$/ },
  {
    screen: 'the training management page',
    button: /^Edit prices$/,
    unlocked: 'trainings:getForManagement',
  },
  { screen: 'the training management page', button: /^Mark paid offline/ },
  { screen: 'the training management page', button: /^Edit / },
  { screen: 'the training management page', button: /^Change places for every class$/ },
  { screen: 'the management page of a training program with no classes', button: /^Schedule/ },
  { screen: 'the team page of a captain', button: /^Remove/ },
  { screen: 'the team page of a captain', button: /^Invite players$/ },
  { screen: 'the team page of a captain', button: /^Add a minor$/ },
  { screen: 'the team page of a captain', button: /^Rename/ },
  { screen: 'the account settings page', button: /^Add a minor$/ },
  { screen: 'the account settings page', button: /^Edit Maya Rivera/ },
  { screen: 'the account settings page', button: /^Remove Maya Rivera/ },
];

interface Overlay {
  screen: string;
  button: RegExp;
  /** A query of the screen's whose prices are locked, answered with them open. */
  unlocked?: string;
}

/** `$screen` in a title would be cut short, and two dialogs would share a title. */
const titled = (overlays: Overlay[]) =>
  overlays.map((overlay) => [`opens ${overlay.button} on ${overlay.screen}`, overlay] as const);

const nameOf = (button: HTMLElement) =>
  (button.getAttribute('aria-label') ?? button.textContent ?? '').replace(/\s+/g, ' ').trim();

const dialog = () => document.querySelector<HTMLElement>(DIALOG);

async function open({ screen, button: name, unlocked }: Overlay): Promise<HTMLElement> {
  const named = screenNamed(screen);
  const answers = unlocked
    ? {
        ...named.answers,
        [unlocked]: { ...(named.answers[unlocked] as object), pricesLocked: false },
      }
    : named.answers;
  const root = await openScreen({ ...named, answers });
  // A panel also opens from a link that stays a link for a new tab.
  const button = [...root.querySelectorAll<HTMLElement>('button, a[data-slot="button"]')].find(
    (candidate) => candidate.checkVisibility() && name.test(nameOf(candidate)),
  );
  expect(button, `a button named ${name}`).toBeDefined();
  await userEvent.click(button!);
  await vi.waitFor(() => expect(dialog()).not.toBeNull());
  await settleLayout();
  return button!;
}

function expectInView(element: HTMLElement) {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  expect(Math.min(left, top), 'the left and top edges').toBeGreaterThanOrEqual(0);
  expect(right, 'the right edge').toBeLessThanOrEqual(innerWidth);
  expect(bottom, 'the bottom edge').toBeLessThanOrEqual(innerHeight);
}

async function expectFocusStaysInside() {
  const stops = dialog()!.querySelectorAll('a[href], button, input').length;
  for (let press = 0; press <= stops; press++) {
    expect(dialog()!.contains(document.activeElement), `focus after ${press} Tabs`).toBe(true);
    await userEvent.tab();
  }
}

async function expectEscapeReturnsFocusTo(button: HTMLElement) {
  await userEvent.keyboard('{Escape}');
  await vi.waitFor(() => {
    expect(dialog()).toBeNull();
    expect(document.activeElement === button, 'focus is back on the button').toBe(true);
  });
}

describe('overlays', () => {
  it.each(titled([...PHONE_ONLY, ...EVERY_SIZE]))(
    '%s on a phone: in view, axe, 44px targets, and focus',
    async (_title, overlay) => {
      await setScreen(PHONE);
      await useTouch();
      const button = await open(overlay);
      expectInView(dialog()!);
      await expectNoAxeViolations(dialog()!);
      expectTouchTargets(dialog()!);
      await expectFocusStaysInside();
      await expectEscapeReturnsFocusTo(button);
    },
  );

  it.each(titled([...DESKTOP_ONLY, ...EVERY_SIZE]))(
    '%s on a desktop: in view, axe, and focus',
    async (_title, overlay) => {
      await setScreen(DESKTOP);
      const button = await open(overlay);
      expectInView(dialog()!);
      await expectNoAxeViolations(dialog()!);
      await expectFocusStaysInside();
      await expectEscapeReturnsFocusTo(button);
    },
  );

  it('opens a select list in view with 44px options on a phone', async () => {
    await setScreen(PHONE);
    await useTouch();
    await open({ screen: 'the league management page', button: /^Edit details$/ });
    const trigger = document.querySelector<HTMLElement>('#details-age-group')!;
    await userEvent.click(trigger);
    await vi.waitFor(() => expect(document.querySelector('[role="option"]')).not.toBeNull());
    await settleLayout();
    const list = document.querySelector<HTMLElement>('[role="listbox"]')!;
    expectInView(list);
    await expectNoAxeViolations(list);
    for (const option of list.querySelectorAll('[role="option"]')) {
      expect(
        option.getBoundingClientRect().height,
        nameOf(option as HTMLElement),
      ).toBeGreaterThanOrEqual(44);
    }
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(trigger.getAttribute('aria-expanded')).toBe('false'));
  });
});
