import { userEvent } from 'vitest/browser';
import { expectNoAxeViolations, expectReflow } from '../../core/testing/browser/accessible';
import { openScreen } from '../../core/testing/browser/open-screen';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../../core/testing/browser/screen';
import { screenNamed } from '../../testing/screens/screen-list';

const CELLS = ['date', 'time', 'teams', 'location', 'status-badges'].map(
  (cell) => `[data-slot="game-${cell}"]`,
);

const open = () => openScreen(screenNamed('the season management page'));

const cellBoxes = (root: HTMLElement) => {
  const row = root.querySelector('[data-slot="game"]')!;
  return CELLS.map((cell) => row.querySelector(cell)!.getBoundingClientRect());
};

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
    await userEvent.click(root.querySelector('[data-edit-game-id]')!);
    await settleLayout();
    const footer = root.querySelector('#add-game [data-slot="form-footer"]')!;
    const [save, cancel] = [...footer.querySelectorAll('button')].map((button) =>
      button.getBoundingClientRect(),
    );
    expect(cancel.top).toBe(save.top);
    expect(cancel.left).toBeGreaterThanOrEqual(save.right);
    expect(cancel.right).toBeLessThanOrEqual(innerWidth);
    expect(cancel.bottom).toBeLessThanOrEqual(innerHeight);
  });

  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])('has no accessibility violation with every field in error on %s', async (_, screen) => {
    await setScreen(screen);
    const root = await open();
    const form = root.querySelector<HTMLElement>('#add-game')!;
    await userEvent.click(form.querySelector('button[type="submit"]')!);
    await vi.waitFor(() =>
      expect(form.querySelectorAll('[data-slot="field-error"]').length).toBeGreaterThan(1),
    );
    await settleLayout();
    await expectNoAxeViolations(root);
  });
});
