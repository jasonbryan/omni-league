import { page } from 'vitest/browser';
import {
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../core/testing/browser/accessible';
import { openScreen, type Screen } from '../core/testing/browser/open-screen';
import { DESKTOP, PHONE, setScreen, useTouch } from '../core/testing/browser/screen';
import { screenNamed } from '../testing/screens/screen-list';
import { SEASONS } from './league/testing/league-harness';

const FINISHED = {
  ...SEASONS[1],
  seasonId: 'se_fall26',
  name: 'Fall 2026 Sunset League with a long season name',
  slug: 'fall-2026',
  startDate: '2026-09-09',
  endDate: '2026-11-11',
  registrationDeadline: '2026-08-26',
};

function managementPage(seasons: unknown[]): Screen {
  const screen = screenNamed('the league management page');
  return { ...screen, answers: { ...screen.answers, 'seasons:listForOrganizer': seasons } };
}

const seasonHeadings = (root: HTMLElement) =>
  [...root.querySelectorAll('h2, h3')].map(
    (heading) => `${heading.tagName} ${heading.textContent?.trim()}`,
  );

describe.each([
  ['the management page', managementPage([...SEASONS, FINISHED]), ['Fall 2027', 'Summer 2027']],
  ['the public page', screenNamed('the league page'), ['Summer 2027', 'Spring 2027']],
])('%s with past seasons', (_name, screen, current) => {
  it('puts Past seasons in the heading order, passes axe, and keeps its rows in a phone’s width', async () => {
    await setScreen(PHONE);
    await useTouch();
    const root = await openScreen(screen);
    const headings = seasonHeadings(root);
    const from = headings.indexOf('H2 Seasons');

    expect(headings.slice(from, from + current.length + 2)).toEqual([
      'H2 Seasons',
      ...current.map((name) => `H3 ${name}`),
      'H2 Past seasons',
    ]);
    await expectNoAxeViolations(root);
    expectTouchTargets(root);
    await expectReflow();
  });
});

describe('the management page whose seasons are all past', () => {
  it('passes axe and keeps in a phone’s width with no current season', async () => {
    await setScreen(PHONE);
    await useTouch();
    const root = await openScreen(managementPage([FINISHED]));

    await expect.element(page.getByText('No current season')).toBeVisible();
    await expectNoAxeViolations(root);
    await expectReflow();
    await setScreen(DESKTOP);
    await expectNoAxeViolations(root);
  });
});
