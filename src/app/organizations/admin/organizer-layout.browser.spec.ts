import { userEvent } from 'vitest/browser';
import { openScreen } from '../../core/testing/browser/open-screen';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../../core/testing/browser/screen';
import { screenNamed } from '../../testing/screens/screen-list';
import { openAdmin } from './testing/admin-harness';
import { buttonNamed } from './testing/press';
import {
  CAMP,
  CAMP_ROUTES,
  CAMP_URL,
  GET_CAMP,
  LIST_SESSIONS,
  SESSIONS,
} from './testing/camp-harness';

const box = (element: Element | null | undefined) => element!.getBoundingClientRect();

describe('The organizer pages in a browser', () => {
  async function open(name: string) {
    const root = await openScreen(screenNamed(name));
    await settleLayout();
    return root;
  }

  describe.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])('on %s', (_, screen) => {
    beforeEach(async () => {
      await setScreen(screen);
    });

    async function leagueCreatePanel(): Promise<ParentNode> {
      const root = await open('the admin leagues tab');
      await userEvent.click(
        [...root.querySelectorAll<HTMLElement>('main button')].find(
          (button) => button.textContent.trim() === 'Create a league',
        )!,
      );
      await vi.waitFor(() => expect(document.querySelector('#slug-availability')).not.toBeNull());
      await settleLayout();
      return document;
    }

    async function seasonCreatePanel(): Promise<ParentNode> {
      const root = await open('the league management page');
      await userEvent.click(buttonNamed(root, 'Create a season')!);
      await vi.waitFor(() => expect(document.querySelector('#slug-availability')).not.toBeNull());
      await settleLayout();
      return document;
    }

    it.each([
      ['the create league panel', leagueCreatePanel],
      ['the create season panel', seasonCreatePanel],
    ])(
      'the web address status on %s sits on the label line and leaves no gap under the input',
      async (_name, show) => {
        const root = await show();
        const status = root.querySelector('#slug-availability')!;
        const field = status.closest('[data-slot="field"]')!;
        const label = field.querySelector('[data-slot="field-label"]');
        const description = field.querySelector('[data-slot="field-description"]');
        const height = box(field).height;
        const gapUnderInput = box(description).top - box(field.querySelector('input')).bottom;
        status.textContent = 'Available';
        expect(box(status).right).toBeCloseTo(box(field).right, 0);
        expect(box(status).top).toBeLessThan(box(label).bottom);
        expect(box(status).left).toBeGreaterThanOrEqual(box(label).left);
        expect(box(field).height).toBe(height);
        expect(gapUnderInput).toBeLessThan(16);
      },
    );

    it('the staff actions sit on their own line, in line with the name', async () => {
      const root = await open('the admin staff tab');
      const member = [...root.querySelectorAll('li')].find((item) =>
        item.textContent.includes('Priya Natarajan'),
      )!;
      const name = [...member.querySelectorAll('p, span, h3')].find(
        (element) => element.textContent.trim() === 'Priya Natarajan',
      );
      const email = [...member.querySelectorAll('p, span')].find(
        (element) => element.textContent.trim() === 'priya.natarajan@example.com',
      );
      const button = member.querySelector('button');
      expect(box(button).top).toBeGreaterThanOrEqual(box(email).bottom);
      expect(box(button).left).toBeCloseTo(box(name).left, 0);
    });
  });

  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])('a camp session is about as high as its placeholder on %s', async (_, screen) => {
    await setScreen(screen);
    const o = await openAdmin(CAMP_ROUTES, CAMP_URL);
    o.acceptToken();
    o.subscription(GET_CAMP)!.emit({ ...CAMP, sessionCount: 1 });
    await o.flush();
    await settleLayout();
    const root = o.page;
    const placeholders = root.querySelectorAll('[data-slot="session-placeholder"]');
    expect(placeholders).toHaveLength(1);
    const loading = box(placeholders[0].parentElement).height;
    o.subscription(LIST_SESSIONS)!.emit([SESSIONS[0]]);
    await o.flush();
    await settleLayout();
    const loaded = box(root.querySelector('#sessions-list')).height;
    expect(Math.abs(loaded - loading)).toBeLessThanOrEqual(4);
  });

  it('the league seasons and details take the full width, one under the other, on a desktop', async () => {
    await setScreen(DESKTOP);
    const root = await open('the league management page');
    const cards = [...root.querySelectorAll('main [data-slot="card"]')];
    const [seasons, details] = cards.map(box);
    expect(seasons.width).toBeCloseTo(box(cards[0].parentElement).width, 0);
    expect(details.left).toBe(seasons.left);
    expect(details.width).toBe(seasons.width);
    expect(details.top - seasons.bottom).toBeLessThan(40);
  });

  it('the places editor of a class is on one line in its panel on a desktop', async () => {
    await setScreen(DESKTOP);
    const root = await open('the training management page');
    buttonNamed(root, 'Change places for every class')!.click();
    await settleLayout();
    const input = box(document.querySelector('app-row-editor input'));
    const editor = document.querySelector('app-row-editor')!;
    for (const part of ['label', 'button[type="submit"]', '[data-slot="field-description"]']) {
      const { top, bottom } = box(editor.querySelector(part));
      expect(top, part).toBeLessThan(input.bottom);
      expect(bottom, part).toBeGreaterThan(input.top);
    }
  });
});
