import { TestBed } from '@angular/core/testing';
import { userEvent } from 'vitest/browser';
import { SCORE_MESSAGES } from '../../../../convex/lib/sports';
import { CONVEX_CLIENT } from '../../core/data/convex';
import type { FakeConvexClient } from '../../core/data/convex/testing/fake-convex-client';
import {
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
  isUncovered,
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
import {
  FOR_GAME,
  GONE,
  LENA,
  MARCO,
  UNPAID,
  answerOf,
  editorOf,
  line,
  sandTeam,
  shoreTeam,
} from './testing/stat-lines';

const PLACES = [
  ['the Games panel', 'the team page of a captain'],
  ['the Schedule row', 'the season management page'],
] as const;
const SCREENS = [
  ['a phone', PHONE],
  ['a desktop', DESKTOP],
] as const;
const CASES = PLACES.flatMap(([place, page]) =>
  SCREENS.map(([name, screen]) => ({ place, page, name, screen })),
);

const LONG_NAME = { rosterEntryId: 're_long', name: 'Maximiliana Featherstonehaugh-Montgomery' };
const ANSWER = answerOf(
  shoreTeam({
    enteredAt: 10,
    lines: [
      line('re_lena', LENA.name, { aces: 1, kills: 4 }),
      line('re_long', LONG_NAME.name, { digs: 12 }),
      GONE,
    ],
    editor: editorOf(LENA, MARCO, { ...LONG_NAME, active: true }, UNPAID),
  }),
  sandTeam(),
);

async function openLines(page: string): Promise<{ root: HTMLElement; lines: HTMLElement }> {
  const root = await openScreen(screenNamed(page));
  const convex = TestBed.inject(CONVEX_CLIENT) as unknown as FakeConvexClient;
  convex.answerEvery(FOR_GAME, ANSWER);
  const lines = root.querySelector<HTMLElement>('app-game-stat-lines')!;
  await userEvent.click(lines.querySelector('button')!);
  await vi.waitFor(() => expect(lines.querySelector('table')).not.toBeNull());
  await settleLayout();
  return { root, lines };
}

async function openForm(page: string) {
  const { root, lines } = await openLines(page);
  const edit = [...lines.querySelectorAll('button')].find((each) =>
    each.textContent.includes('Edit stat'),
  )!;
  await userEvent.click(edit);
  await vi.waitFor(() => expect(lines.querySelector('form')).not.toBeNull());
  await settleLayout();
  return { root, form: lines.querySelector('form')! };
}

describe('the stat lines in a browser', () => {
  it.each(CASES)('passes axe and reflow with the table in $place on $name', async (each) => {
    await setScreen(each.screen);
    const { root } = await openLines(each.page);
    await expectNoAxeViolations(root);
    await expectReflow();
  });

  it.each(CASES)(
    'passes axe and reflow with an inactive player, a kept line, and an error in $place on $name',
    async (each) => {
      await setScreen(each.screen);
      const { root, form } = await openForm(each.page);
      expect(form.querySelector('[role="checkbox"]:disabled')).not.toBeNull();
      expect(form.querySelector('[data-slot="kept-lines"]')).not.toBeNull();
      const [aces, kills] = form.querySelectorAll('input');
      await userEvent.fill(aces, '100');
      await userEvent.click(kills);
      await vi.waitFor(() => expect(form.textContent).toContain(SCORE_MESSAGES.wholeNumber));
      await settleLayout();
      await expectNoAxeViolations(root);
      await expectReflow();
    },
  );

  it.each(PLACES)('keeps Save in view in %s on a phone', async (_place, page) => {
    await setScreen(PHONE);
    await useTouch();
    const { root, form } = await openForm(page);
    expect(form.getBoundingClientRect().height).toBeGreaterThan(innerHeight);
    const save = form.querySelector<HTMLElement>('button[type="submit"]')!;
    expect(form.getBoundingClientRect().bottom).toBeGreaterThan(innerHeight);
    expect(isUncovered(save)).toBe(true);
    expectTouchTargets(root);
  });

  it('lays the stats out by the room the form has', async () => {
    await setScreen(DESKTOP);
    const columns = (form: HTMLElement) =>
      getComputedStyle(form.querySelector('[data-slot="stat-fields"]')!).gridTemplateColumns.split(
        ' ',
      ).length;
    const { form } = await openForm('the team page of a captain');
    expect(columns(form)).toBe(4);
    await setScreen(PHONE);
    await settleLayout();
    expect(columns(form)).toBe(2);
  });
});
