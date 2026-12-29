import { userEvent } from 'vitest/browser';
import { openScreen } from '../../core/testing/browser/open-screen';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../../core/testing/browser/screen';
import { screenNamed } from '../../testing/screens/screen-list';

async function openCreate(screenName: string, button: string) {
  const root = await openScreen(screenNamed(screenName));
  const create = [...root.querySelectorAll<HTMLElement>('main button')].find(
    (candidate) => candidate.textContent.trim() === button,
  )!;
  await userEvent.click(create);
  await vi.waitFor(() =>
    expect(
      document.querySelector('app-league-create-form, app-tournament-create-form'),
    ).not.toBeNull(),
  );
  await settleLayout();
  return document.querySelector<HTMLElement>('hlm-sheet-content')!;
}

describe('a create form in its panel, in a browser', () => {
  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])('keeps the panel open when Escape closes a select inside it, on %s', async (_, screen) => {
    await setScreen(screen);
    const panel = await openCreate('the admin leagues tab', 'Create a league');
    await userEvent.click(
      panel.querySelector<HTMLElement>('#sport-beachVolleyball')!.closest('label')!,
    );
    await settleLayout();
    const trigger = panel.querySelector<HTMLElement>('#age-group')!;
    await userEvent.click(trigger);
    await vi.waitFor(() => expect(document.querySelector('[role="option"]')).not.toBeNull());
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(document.querySelector('[role="option"]')).toBeNull());
    await settleLayout();
    expect(panel.isConnected).toBe(true);
  });

  it('keeps a focused field and its error above the sticky footer on a phone', async () => {
    await setScreen(PHONE);
    const panel = await openCreate('the admin tournaments tab', 'Create a tournament');
    const body = panel.querySelector('[data-slot="form-panel-body"]')!;
    const footer = panel.querySelector('[data-slot="form-footer"]')!;
    const field = panel.querySelector<HTMLInputElement>('#maximum-teams')!;
    const under = () => footer.getBoundingClientRect().top;
    // Leaves the input just under the footer's top edge, where the browser counts it as in view.
    body.scrollTop += field.getBoundingClientRect().top - under() - 8;
    field.focus({ preventScroll: true });
    await userEvent.keyboard('1');
    field.blur();
    field.focus({ preventScroll: true });
    await vi.waitFor(() => {
      const error = panel.querySelector('#maximum-teams-error')!;
      expect(error.getBoundingClientRect().bottom).toBeLessThanOrEqual(under());
    });
  });

  it('leaves no error behind when "Go to Locations" closes the panel', async () => {
    await setScreen(DESKTOP);
    const errors = vi.spyOn(console, 'error');
    const root = await openScreen({
      ...screenNamed('the admin leagues tab'),
      answers: { ...screenNamed('the admin leagues tab').answers, 'locations:listForAdmin': [] },
    });
    await userEvent.click(
      [...root.querySelectorAll<HTMLElement>('main button')].find(
        (candidate) => candidate.textContent.trim() === 'Create a league',
      )!,
    );
    const link = await vi.waitFor(() => {
      const found = document.querySelector<HTMLElement>('hlm-sheet-content a[href]');
      expect(found).not.toBeNull();
      return found!;
    });
    await userEvent.click(link);
    await vi.waitFor(() => {
      expect(document.querySelector('hlm-sheet-content')).toBeNull();
      expect(root.ownerDocument.querySelector('main h1')?.textContent.trim()).toBe('Locations');
    });
    expect(errors).not.toHaveBeenCalled();
  });
});
