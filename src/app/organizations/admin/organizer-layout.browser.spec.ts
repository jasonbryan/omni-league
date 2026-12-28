import { expectReflow } from '../../core/testing/browser/accessible';
import { openScreen } from '../../core/testing/browser/open-screen';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../../core/testing/browser/screen';
import { screenNamed } from '../../testing/screens/screen-list';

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

    it.each([
      'the admin leagues tab',
      'the admin tournaments tab',
      'the admin camps tab',
      'the admin training tab',
      'the admin staff tab',
      'the admin details tab',
      'the league management page',
      'the tournament management page',
      'the camp management page',
      'the training management page',
    ])('%s fits its width', async (name) => {
      await open(name);
      await expectReflow();
    });

    it.each(['the admin leagues tab', 'the league management page'])(
      'the web address status on %s sits on the label line and leaves no gap under the input',
      async (name) => {
        const root = await open(name);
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

  it('the league details sit under the seasons, beside the create season form, on a desktop', async () => {
    await setScreen(DESKTOP);
    const root = await open('the league management page');
    const [seasons, create, details] = [...root.querySelectorAll('main [data-slot="card"]')].map(
      box,
    );
    expect(create.top).toBeCloseTo(seasons.top, 0);
    expect(create.left).toBeGreaterThanOrEqual(seasons.right);
    expect(details.left).toBe(seasons.left);
    expect(details.width).toBe(seasons.width);
    expect(details.top - seasons.bottom).toBeLessThan(40);
  });

  it('the places editor of a class is on one line on a desktop', async () => {
    await setScreen(DESKTOP);
    const root = await open('the training management page');
    const field = root.querySelector('app-row-editor input')!;
    const save = field.closest('form')!.querySelector('button[type="submit"]');
    expect(box(save).top).toBeLessThan(box(field).bottom);
    expect(box(save).left).toBeGreaterThanOrEqual(box(field).right);
  });
});
