import { TestBed } from '@angular/core/testing';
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
import { screenNamed } from '../../testing/screens/screen-list';

const TEAM_NAMES = [
  'Alpha',
  'Bravo',
  'Charlie',
  'Delta',
  'Echo',
  'Foxtrot',
  'Golf',
  'The Extraordinarily Long Named Sandcastle Wreckers',
];

const LOCATIONS = [
  { locationId: 'loc_redfish', name: 'Redfish Flats Fields' },
  { locationId: 'loc_tern', name: 'Tern Point Softball Complex' },
];

/** The season page of a season with eight teams, two locations, and no games. */
async function openForm(): Promise<HTMLElement> {
  const screen = screenNamed('the season management page');
  const root = await openScreen(screen);
  const convex = TestBed.inject(CONVEX_CLIENT) as unknown as FakeConvexClient;
  const season = screen.answers['seasons:getOrganizerView'] as { teams: object[] };
  const league = screen.answers['leagues:getOrganizerContext'] as object;
  convex.answerEvery('leagues:getOrganizerContext', { ...league, locations: LOCATIONS });
  convex.answerEvery('seasons:getOrganizerView', {
    ...season,
    teams: TEAM_NAMES.map((name, index) => ({
      ...season.teams[0],
      teamId: `tm_${index}`,
      name,
      confirmed: index !== 7,
    })),
    teamCount: TEAM_NAMES.length,
  });
  convex.answerEvery('leagueGames:listForOrganizer', []);
  await vi.waitFor(() => expect(root.querySelector('#generate-games')).not.toBeNull());
  await settleLayout();
  return root;
}

const formIn = (root: HTMLElement) => root.querySelector<HTMLElement>('#generate-games')!;
const inputIn = (root: HTMLElement, id: string) =>
  formIn(root).querySelector<HTMLInputElement>(`#generate-${id}`)!;
const submitIn = (root: HTMLElement) =>
  formIn(root).querySelector<HTMLButtonElement>('button[type="submit"]')!;

const pressed = async (root: HTMLElement, label: string) => {
  const button = [...formIn(root).querySelectorAll('button')].find(
    (each) => each.textContent.trim() === label,
  )!;
  await userEvent.click(button);
  await settleLayout();
};

describe('the Generate games form in a browser', () => {
  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])('has no accessibility violation with every field in error on %s', async (_, screen) => {
    await setScreen(screen);
    const root = await openForm();
    const form = formIn(root);
    await userEvent.click(form.querySelector('summary')!);
    await userEvent.fill(inputIn(root, 'games-at-once'), '40');
    await userEvent.fill(inputIn(root, 'first-date'), '2020-01-01');
    await userEvent.fill(inputIn(root, 'last-date'), '2030-01-01');
    for (const box of form.querySelectorAll<HTMLElement>(
      '#generate-weekdays [aria-checked="true"], #generate-locations [aria-checked="true"], #generate-teams [aria-checked="true"]',
    )) {
      await userEvent.click(box);
    }
    await userEvent.click(submitIn(root));
    await vi.waitFor(() =>
      expect(form.querySelectorAll('[data-slot="field-error"], [hlmfielderror]')).toHaveLength(7),
    );
    await settleLayout();

    await expectNoAxeViolations(root);
    await expectReflow();
  });

  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])('has no accessibility violation with all 28 games shown on %s', async (_, screen) => {
    await setScreen(screen);
    const root = await openForm();
    await userEvent.fill(inputIn(root, 'time-0'), '18:00');
    await pressed(root, 'Add a time');
    await userEvent.fill(inputIn(root, 'games-at-once'), '2');
    await pressed(root, 'Show all 28 games');
    expect(formIn(root).querySelectorAll('[data-slot="generate-games-list"] li')).toHaveLength(28);

    await expectNoAxeViolations(root);
    await expectReflow();
  });

  it('gives every control a touch target on a phone', async () => {
    await useTouch();
    await setScreen(PHONE);
    const root = await openForm();
    formIn(root).querySelector('summary')!.click();
    await userEvent.fill(inputIn(root, 'time-0'), '18:00');
    await pressed(root, 'Add a time');
    await pressed(root, 'Show all 28 games');

    expectTouchTargets(formIn(root));
  });

  it('keeps the submit button in view down the whole preview on a phone', async () => {
    await setScreen(PHONE);
    const root = await openForm();
    await userEvent.fill(inputIn(root, 'time-0'), '18:00');
    await pressed(root, 'Add a time');
    await userEvent.fill(inputIn(root, 'games-at-once'), '2');
    await pressed(root, 'Show all 28 games');

    const days = formIn(root).querySelectorAll('[data-slot="generate-day"]');
    for (const target of [inputIn(root, 'time-0'), days[0], days[3]]) {
      target.scrollIntoView({ block: 'center' });
      await settleLayout();
      const box = submitIn(root).getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(innerHeight);
    }
  });
});
