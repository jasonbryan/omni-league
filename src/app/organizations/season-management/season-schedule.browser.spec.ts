import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import { userEvent } from 'vitest/browser';
import { LEAGUE_GAME_MESSAGES } from '../../../../convex/lib/leagueGameInput';
import {
  expectNoAxeViolations,
  expectReflow,
  isUncovered,
} from '../../core/testing/browser/accessible';
import { openScreen } from '../../core/testing/browser/open-screen';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../../core/testing/browser/screen';
import { CONVEX_CLIENT } from '../../core/data/convex';
import type { FakeConvexClient } from '../../core/data/convex/testing/fake-convex-client';
import { screenNamed } from '../../testing/screens/screen-list';

const CELLS = ['date', 'time', 'teams', 'location', 'status-badges'].map(
  (cell) => `[data-slot="game-${cell}"]`,
);

const open = () => openScreen(screenNamed('the season management page'));

const cellBoxes = (root: HTMLElement) => {
  const row = root.querySelector('[data-slot="game"]')!;
  return CELLS.map((cell) => row.querySelector(cell)!.getBoundingClientRect());
};

async function goAhead() {
  const confirm = () =>
    [...document.querySelectorAll('[role="alertdialog"] button')].find((button) =>
      button.textContent.trim().startsWith('Delete'),
    );
  await vi.waitFor(() => expect(confirm()).toBeDefined());
  await settleLayout();
  await expectReflow();
  await userEvent.click(confirm()!);
}

const panel = () => document.querySelector<HTMLElement>('#game-form');

async function openPanelBy(opener: Element) {
  await userEvent.click(opener);
  await vi.waitFor(() => expect(panel()).not.toBeNull());
  await settleLayout();
}

describe('the Schedule section in a browser', () => {
  it('stacks each game on a phone, under its date', async () => {
    await setScreen(PHONE);
    const boxes = cellBoxes(await open());
    for (const [index, box] of boxes.slice(1).entries()) {
      expect(box.top, CELLS[index + 1]).toBeGreaterThanOrEqual(boxes[index].bottom);
    }
    await expectReflow();
  });

  it('sets the games out in columns on a desktop', async () => {
    await setScreen(DESKTOP);
    const root = await open();
    const boxes = cellBoxes(root);
    for (const [index, box] of boxes.slice(1).entries()) {
      expect(box.left, CELLS[index + 1]).toBeGreaterThanOrEqual(boxes[index].right);
      expect(box.top, CELLS[index + 1]).toBe(boxes[0].top);
    }
    const headers = [...root.querySelectorAll('[role="columnheader"]')];
    expect(headers.map((header) => header.textContent.trim())).toEqual([
      'Date',
      'Time',
      'Teams',
      'Location',
      'Status',
      'Actions',
    ]);
  });

  it('keeps Save game and Cancel in view beside each other on a phone', async () => {
    await setScreen(PHONE);
    const root = await open();
    await openPanelBy(root.querySelector('[data-edit-game-id]')!);
    const footer = panel()!.querySelector('[data-slot="form-footer"]')!;
    const [save, cancel] = [...footer.querySelectorAll('button')].map((button) =>
      button.getBoundingClientRect(),
    );
    expect(cancel.top).toBe(save.top);
    expect(cancel.left).toBeGreaterThanOrEqual(save.right);
    expect(cancel.right).toBeLessThanOrEqual(innerWidth);
    expect(cancel.bottom).toBeLessThanOrEqual(innerHeight);
  });

  it('shows the message and Undo on a phone after a late game’s edit is saved', async () => {
    await setScreen(PHONE);
    const root = await open();
    const convex = TestBed.inject(CONVEX_CLIENT) as unknown as FakeConvexClient;
    const answers = screenNamed('the season management page').answers;
    const listed = answers['leagueGames:listForOrganizer'] as object[];
    convex.answerEvery(
      'leagueGames:listForOrganizer',
      Array.from({ length: 12 }, (_, index) => ({
        ...listed[listed.length - 2],
        gameId: `game_late_${index}`,
        date: `2027-07-${String(index + 1).padStart(2, '0')}`,
      })),
    );
    await vi.waitFor(() => expect(root.querySelectorAll('[data-slot="game"]')).toHaveLength(12));
    const edit = root.querySelector<HTMLElement>('[data-edit-game-id="game_late_11"]')!;
    edit.scrollIntoView({ block: 'center' });
    await settleLayout();
    await openPanelBy(edit);
    await userEvent.click(panel()!.querySelector('button[type="submit"]')!);
    convex.calls[0].resolve({ earlier: {}, written: { status: 'draft' } });
    await vi.waitFor(() => expect(panel()).toBeNull());
    const status = root.querySelector('[data-slot="schedule-status"]')!;
    await vi.waitFor(() => expect(status.textContent).toContain('Game changed.'));
    await settleLayout();
    const box = status.querySelector<HTMLElement>('[tabindex="-1"]')!;
    expect(document.activeElement).toBe(box);
    expect(isUncovered(box)).toBe(true);
    expect(isUncovered(box.querySelector('button')!)).toBe(true);
    await expectNoAxeViolations(root);
  });

  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])('shows the refused delete of a changed game in its row on %s', async (_, screen) => {
    await setScreen(screen);
    const root = await open();
    const convex = TestBed.inject(CONVEX_CLIENT) as unknown as FakeConvexClient;
    const row = [...root.querySelectorAll('[data-slot="game"]')].find((each) =>
      each.textContent.includes('Draft'),
    )!;
    await userEvent.click(row.querySelector('[data-delete-game-id]')!);
    await goAhead();
    await vi.waitFor(() => expect(convex.calls).toHaveLength(1));
    const code = 'changedBeforeDelete';
    convex.calls[0].reject(new ConvexError({ code, message: LEAGUE_GAME_MESSAGES[code] }));
    await vi.waitFor(() => expect(row.querySelector('[role="alert"]')).not.toBeNull());
    await settleLayout();
    const note = row.querySelector('[role="alert"]')!.getBoundingClientRect();
    expect(document.activeElement).toBe(row.querySelector('[role="alert"]'));
    expect(note.left).toBeGreaterThanOrEqual(0);
    expect(note.right).toBeLessThanOrEqual(innerWidth);
    await expectNoAxeViolations(root);
    await expectReflow();
  });

  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])('fits and names both schedule buttons and the deleted status on %s', async (_, screen) => {
    await setScreen(screen);
    const root = await open();
    const bulk = [...root.querySelectorAll('button')].find(
      (button) => button.textContent.trim() === 'Delete draft games (2)',
    )!;
    await expectNoAxeViolations(root);
    await expectReflow();

    await setScreen(screen);
    await userEvent.click(bulk);
    await goAhead();
    const convex = TestBed.inject(CONVEX_CLIENT) as unknown as FakeConvexClient;
    await vi.waitFor(() => expect(convex.calls).toHaveLength(1));
    convex.calls[0].resolve({ removed: [{}, {}] });
    const status = root.querySelector('[data-slot="schedule-status"]')!;
    await vi.waitFor(() => expect(status.textContent).toContain('2 draft games deleted.'));
    await settleLayout();
    await expectNoAxeViolations(root);
    await expectReflow();
  });

  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])('has no accessibility violation with every field in error on %s', async (_, screen) => {
    await setScreen(screen);
    const root = await open();
    await openPanelBy(root.querySelector('a[data-add-link]')!);
    const form = panel()!;
    await userEvent.click(form.querySelector('button[type="submit"]')!);
    await vi.waitFor(() =>
      expect(form.querySelectorAll('[data-slot="field-error"]').length).toBeGreaterThan(1),
    );
    await settleLayout();
    await expectNoAxeViolations(form);
    await expectReflow();
  });
});
