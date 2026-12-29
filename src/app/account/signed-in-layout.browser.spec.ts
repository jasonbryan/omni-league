import { openScreen } from '../core/testing/browser/open-screen';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import { screenNamed } from '../testing/screens/screen-list';

const box = (element: Element | null | undefined) => element!.getBoundingClientRect();
const middle = (element: Element | null | undefined) => {
  const { top, bottom } = box(element);
  return (top + bottom) / 2;
};

describe('The signed-in pages in a browser', () => {
  async function open(name: string) {
    const root = await openScreen(screenNamed(name));
    await settleLayout();
    return root;
  }

  describe.each([
    ['a phone', PHONE, true],
    ['a desktop', DESKTOP, false],
  ])('on %s', (_, screen, touch) => {
    async function openOnScreen(name: string) {
      if (touch) await useTouch();
      await setScreen(screen);
      return open(name);
    }

    it('a team card has its role on the line of its name', async () => {
      const root = await openOnScreen(
        'the home with a team, a free agent, a camp, and a training series',
      );
      const card = root.querySelector('section[aria-labelledby="teams-heading"] li')!;
      expect(
        Math.abs(
          middle(card.querySelector('h3 a')) - middle(card.querySelector('[data-slot="badge"]')),
        ),
      ).toBeLessThanOrEqual(1);
    });

    it('the notifications card is as wide as the team list', async () => {
      const root = await openOnScreen(
        'the home with a team, a free agent, a camp, and a training series',
      );
      const notifications = root.querySelector(
        'section[aria-labelledby="app-notifications-heading"]',
      );
      expect(box(notifications).width).toBe(
        box(root.querySelector('section[aria-labelledby="teams-heading"]')).width,
      );
    });

    it('an outline button has an edge and stands out from the page', async () => {
      const root = await openOnScreen(
        'the home with a team, a free agent, a camp, and a training series',
      );
      const button = root.querySelector('a[data-slot="button"][href="/app/notifications"]')!;
      const bare = document.body.appendChild(document.createElement('i'));
      bare.style.color = 'transparent';
      const transparent = getComputedStyle(bare).color;
      bare.remove();
      const { borderTopColor, borderTopWidth, backgroundColor } = getComputedStyle(button);
      expect(borderTopWidth).toBe('1px');
      expect(borderTopColor).not.toBe(transparent);
      expect(backgroundColor).not.toBe(getComputedStyle(document.body).backgroundColor);
    });
  });
});
