import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import { CAMP_SESSION_MESSAGES } from '../../../../convex/lib/campSessionInput';
import { ConvexOfflineError } from '../../core/data/convex';
import { OUTLINE_BUTTON } from './button-classes';
import { openAdmin, text } from './testing/admin-harness';
import { buttonNamed } from './testing/press';
import {
  CAMP,
  CAMP_ROUTES,
  CAMP_URL,
  GET_CAMP,
  LIST_SESSIONS,
  UPDATE_PLACES,
  session,
} from './testing/camp-harness';
import { goAhead } from './testing/question';

const tokens = (value: string) => value.split(' ').sort();

const FULL = session({ registeredCount: 20 });

describe('PlacesEditor in a camp session row', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  async function open(sessions: unknown[] = [FULL]) {
    o = await openAdmin(CAMP_ROUTES, CAMP_URL);
    page = o.page;
    o.acceptToken();
    await o.flush();
    o.subscription(GET_CAMP)!.emit(CAMP);
    await o.flush();
    o.subscription(LIST_SESSIONS)!.emit(sessions);
    await o.flush();
    await edit();
  }

  const editButton = (name = 'Week 1') => buttonNamed(page, `Edit ${name}`)!;
  async function edit(name = 'Week 1') {
    editButton(name).click();
    await o.flush();
  }
  async function closePanel() {
    document.querySelector<HTMLElement>('[aria-label="Close"]')!.click();
    await o.flush();
  }

  const panel = () => document.querySelector<HTMLElement>('#edit-session');
  const editor = () => panel()!.querySelector<HTMLElement>('app-places-editor')!;
  const input = () => editor().querySelector<HTMLInputElement>('input')!;
  const saveButton = () => editor().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const status = () => editor().querySelector<HTMLElement>('[data-slot="places-status"]')!;
  const error = () => text(editor().querySelector('[data-slot="field-error"]'));
  const notices = () => [
    ...page.querySelectorAll<HTMLElement>('#sessions-list > li [data-slot="save-status"]'),
  ];
  const notice = () => notices()[0];
  const undoButton = () => notice().querySelector<HTMLButtonElement>('button')!;

  async function type(value: string) {
    const element = input();
    element.value = value;
    element.dispatchEvent(new Event('input', { bubbles: true }));
    await o.harness.fixture.whenStable();
  }

  async function typePrice(value: string) {
    const element = panel()!.querySelector<HTMLInputElement>('app-session-price-editor input')!;
    element.value = value;
    element.dispatchEvent(new Event('input', { bubbles: true }));
    await o.harness.fixture.whenStable();
  }

  async function leave() {
    input().dispatchEvent(new Event('blur'));
    await o.harness.fixture.whenStable();
  }

  async function save(value: string) {
    await type(value);
    saveButton().focus();
    saveButton().click();
    await o.flush();
  }

  async function saved(value = '22') {
    await save(value);
    o.convex.calls[0].resolve({ previousPlaces: 20 });
    o.subscription(LIST_SESSIONS)!.emit([session({ registeredCount: 20, places: Number(value) })]);
    await o.flush();
  }

  describe('the field', () => {
    it('is a numeric text field labelled with the session, holding its places', async () => {
      await open();
      const label = editor().querySelector('label')!;
      expect(text(label)).toBe('Places for Week 1');
      expect(label.getAttribute('for')).toBe(input().id);
      expect(input().getAttribute('inputmode')).toBe('numeric');
      expect(input().value).toBe('20');
    });

    it('says the range, from the registered count up to 500', async () => {
      await open([FULL, session({ campSessionId: 'cs_week2', name: 'Week 2' })]);
      expect(text(editor().querySelector('[data-slot="field-description"]'))).toBe(
        'From 20 to 500.',
      );
      expect(input().getAttribute('aria-describedby')).toBe(
        editor().querySelector('[data-slot="field-description"]')!.id,
      );
      await closePanel();
      await edit('Week 2');
      expect(text(panel()!.querySelector('h2'))).toBe('Edit Week 2');
      expect(text(editor().querySelector('[data-slot="field-description"]'))).toBe(
        'From 1 to 500.',
      );
    });

    it('is in the side panel the row’s Edit opens, and the row shows its places as text', async () => {
      await open();
      expect(text(panel()!.querySelector('h2'))).toBe('Edit Week 1');
      expect(page.querySelector('#sessions-list input')).toBeNull();
      expect(text(page.querySelector('[data-slot="session-places"]'))).toBe('20 places');
    });

    it('has a Save places button for the session, as an outline button', async () => {
      await open();
      expect(text(saveButton())).toBe('Save places for Week 1');
      expect(saveButton().getAttribute('data-slot')).toBe('button');
      expect(tokens(saveButton().className)).toEqual(tokens(OUTLINE_BUTTON));
    });

    it('follows the places the server answers while the user has not typed', async () => {
      await open();
      o.subscription(LIST_SESSIONS)!.emit([session({ registeredCount: 20, places: 25 })]);
      await o.flush();
      expect(input().value).toBe('25');
    });

    it('keeps what the user typed when the places change underneath', async () => {
      await open();
      await type('30');
      o.subscription(LIST_SESSIONS)!.emit([session({ registeredCount: 20, places: 25 })]);
      await o.flush();
      expect(input().value).toBe('30');
    });
  });

  describe('checking on leaving the field', () => {
    it('shows places below the registered count under the field with the shared message, and keeps the text', async () => {
      await open();
      await type('19');
      expect(error()).toBeUndefined();
      await leave();
      expect(error()).toBe(CAMP_SESSION_MESSAGES.placesBelowRegistered(20));
      expect(input().getAttribute('aria-invalid')).toBe('true');
      expect(input().getAttribute('aria-describedby')).toContain(
        editor().querySelector('[data-slot="field-error"]')!.id,
      );
      expect(input().value).toBe('19');
    });

    it('clears the error as soon as the places are enough', async () => {
      await open();
      await type('19');
      await leave();
      await type('20');
      expect(error()).toBeUndefined();
      expect(input().getAttribute('aria-invalid')).toBeNull();
    });

    it('shows places outside the range, and words that are not a number', async () => {
      await open();
      for (const entry of ['501', '0', 'abc', '2.5', '']) {
        await type(entry);
        await leave();
        expect(error(), entry).toMatch(/^Enter /);
      }
    });

    it('shows no error for places the user has not changed', async () => {
      await open();
      await leave();
      expect(error()).toBeUndefined();
    });

    it('a Save with places below the registered count sends nothing, shows the error, and focuses the field', async () => {
      await open();
      await save('19');
      expect(o.convex.calls).toEqual([]);
      expect(error()).toBe(CAMP_SESSION_MESSAGES.placesBelowRegistered(20));
      expect(document.activeElement).toBe(input());
    });
  });

  describe('saving', () => {
    it('sends the session and the places, and shows Saving… with the button aria-disabled while it waits', async () => {
      await open();
      await save('22');
      expect(o.convex.calls.map((c) => [c.name, c.args])).toEqual([
        [UPDATE_PLACES, { campSessionId: 'cs_week1', places: 22 }],
      ]);
      expect(text(saveButton())).toBe('Saving…');
      expect(saveButton().getAttribute('aria-disabled')).toBe('true');
      saveButton().click();
      await o.flush();
      expect(o.convex.calls).toHaveLength(1);
    });

    it('trims the text, so " 22 " is 22', async () => {
      await open();
      await save(' 22 ');
      expect(o.convex.calls[0].args).toEqual({ campSessionId: 'cs_week1', places: 22 });
    });

    it('closes the panel, says "Places saved for Week 1." with Undo, and returns focus to Edit', async () => {
      await open();
      await saved();
      expect(panel()).toBeNull();
      expect(text(notice())).toBe('Places saved for Week 1.Undo');
      expect(document.activeElement).toBe(editButton());
      expect(text(page.querySelector('[data-slot="session-places"]'))).toBe('22 places');
      await edit();
      expect(input().value).toBe('22');
      expect(text(notice())).toBe('');
    });

    it('keeps the status in a region that is in the page before it has anything to say', async () => {
      await open();
      expect(notice().getAttribute('role')).toBe('status');
      expect(status().getAttribute('role')).toBe('status');
      expect(text(notice())).toBe('');
      expect(text(status())).toBe('');
    });

    it('keeps places typed while the save was on its way, with the panel still open', async () => {
      await open();
      await save('22');
      await type('25');
      o.subscription(LIST_SESSIONS)!.emit([session({ registeredCount: 20, places: 22 })]);
      await o.flush();
      o.convex.calls[0].resolve({ previousPlaces: 20 });
      await o.flush();
      expect(input().value).toBe('25');
      expect(text(status())).toBe('Places saved for Week 1.Undo');
      expect(text(notice())).toBe('');
      await type('23');
      expect(text(status())).toBe('');
    });

    it('keeps the panel open while the price holds typing, with the status in the panel', async () => {
      await open();
      await typePrice('150');
      await save('22');
      o.convex.calls[0].resolve({ previousPlaces: 20 });
      await o.flush();
      expect(text(status())).toBe('Places saved for Week 1.Undo');
      expect(text(saveButton())).toBe('Save places for Week 1');
      expect(document.activeElement).toBe(saveButton());
      expect(
        panel()!.querySelector<HTMLInputElement>('app-session-price-editor input')!.value,
      ).toBe('150');
    });
  });

  describe('Undo', () => {
    it('sends the places the server said it replaced, and says "Places restored for Week 1." with focus on the status', async () => {
      await open();
      await saved();
      undoButton().click();
      await o.flush();
      expect(o.convex.calls[1].args).toEqual({ campSessionId: 'cs_week1', places: 20 });
      expect(text(undoButton())).toBe('Undoing…');
      o.convex.calls[1].resolve({ previousPlaces: 22 });
      o.subscription(LIST_SESSIONS)!.emit([session({ registeredCount: 20, places: 20 })]);
      await o.flush();
      expect(text(notice())).toBe('Places restored for Week 1.');
      expect(notice().querySelector('[tabindex="-1"]')).toBe(document.activeElement);
      expect(text(page.querySelector('[data-slot="session-places"]'))).toBe('20 places');
    });

    it('a refusal because the added places are taken shows the server’s message under the status and keeps Undo', async () => {
      await open();
      await saved();
      undoButton().click();
      await o.flush();
      o.convex.calls[1].reject(
        new ConvexError({
          field: 'places',
          code: 'placesBelowRegistered',
          message: CAMP_SESSION_MESSAGES.placesBelowRegistered(21),
        }),
      );
      await o.flush();
      expect(text(notice())).toBe(
        `Places saved for Week 1.Undo ${CAMP_SESSION_MESSAGES.placesBelowRegistered(21)}`,
      );
      expect(undoButton()).not.toBeNull();
    });

    it('any other failure says the places could not be restored, never the error message', async () => {
      await open();
      await saved();
      undoButton().click();
      await o.flush();
      o.convex.calls[1].reject(new Error('Server Error: secret'));
      await o.flush();
      expect(text(notice())).toBe(
        'Places saved for Week 1.Undo Places could not be restored. Try again.',
      );
      expect(document.body.textContent).not.toContain('secret');
    });

    it('offline: a refusal from the adapter says nothing was undone', async () => {
      await open();
      await saved();
      undoButton().click();
      await o.flush();
      o.convex.calls[1].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(notice())).toBe(
        "Places saved for Week 1.Undo You're offline. Nothing was undone. Try again when you're connected.",
      );
    });

    it('works from the panel while the panel is held open', async () => {
      await open();
      await typePrice('150');
      await saved();
      status().querySelector<HTMLButtonElement>('button')!.click();
      await o.flush();
      o.convex.calls[1].resolve({ previousPlaces: 22 });
      o.subscription(LIST_SESSIONS)!.emit([session({ registeredCount: 20, places: 20 })]);
      await o.flush();
      expect(text(status())).toBe('Places restored for Week 1.');
      expect(status().querySelector('[tabindex="-1"]')).toBe(document.activeElement);
      expect(input().value).toBe('20');
    });
  });

  describe('what the row says', () => {
    const OTHER = session({ campSessionId: 'cs_week2', name: 'Week 2', registeredCount: 0 });

    it('says it in the row that was edited, and not in another', async () => {
      await open([FULL, OTHER]);
      await save('22');
      o.convex.calls[0].resolve({ previousPlaces: 20 });
      await o.flush();
      const said = [...page.querySelectorAll('#sessions-list > li')].map((row) =>
        [...row.querySelectorAll('[data-slot="save-status"]')].map((status) => text(status)),
      );
      expect(said).toEqual([
        ['Places saved for Week 1.Undo', ''],
        ['', ''],
      ]);
    });

    it('deleting another session clears it, unless its Undo runs', async () => {
      await open([FULL, OTHER]);
      const remove = async () => {
        buttonNamed(page, 'Delete Week 2')!.click();
        await o.flush();
        await goAhead(o);
      };
      await save('22');
      o.convex.calls[0].resolve({ previousPlaces: 20 });
      await o.flush();
      undoButton().click();
      await o.flush();
      await remove();
      expect(text(notice())).toContain('Undoing…');
      o.convex.calls[1].reject(new Error('Server Error'));
      o.convex.calls[2].reject(new Error('Server Error'));
      await o.flush();
      expect(text(notice())).toContain('Places could not be restored. Try again.');
      await remove();
      expect(text(notice())).toBe('');
    });

    async function savePriceToo() {
      await typePrice('150');
      panel()!
        .querySelector<HTMLButtonElement>('app-session-price-editor button[type="submit"]')!
        .click();
      await o.flush();
      o.convex.calls.at(-1)!.resolve(null);
      await o.flush();
    }

    it('says both when places and then the price were saved, each with its Undo', async () => {
      await open([session({ registeredCount: 0 })]);
      await typePrice('150');
      await save('22');
      o.convex.calls[0].resolve({ previousPlaces: 20 });
      await o.flush();
      await savePriceToo();
      expect(panel()).toBeNull();
      expect(notices().map((status) => text(status))).toEqual([
        'Places saved for Week 1.Undo',
        'Price saved for Week 1.Undo',
      ]);
    });

    it('leaves out a save that was undone in the panel', async () => {
      await open([session({ registeredCount: 0 })]);
      await typePrice('150');
      await save('22');
      o.convex.calls[0].resolve({ previousPlaces: 20 });
      await o.flush();
      status().querySelector<HTMLButtonElement>('button')!.click();
      await o.flush();
      o.convex.calls[1].resolve({ previousPlaces: 22 });
      await o.flush();
      await savePriceToo();
      expect(notices().map((status) => text(status))).toEqual(['', 'Price saved for Week 1.Undo']);
    });

    async function placesSavedThenUndoPressed() {
      await open([session({ registeredCount: 0 })]);
      await typePrice('150');
      await save('22');
      o.convex.calls[0].resolve({ previousPlaces: 20 });
      await o.flush();
      status().querySelector<HTMLButtonElement>('button')!.click();
      await o.flush();
    }

    it('keeps the panel open while an Undo in it runs, so its refusal is told there', async () => {
      await placesSavedThenUndoPressed();
      await savePriceToo();
      await closePanel();
      expect(panel()).not.toBeNull();
      o.convex.calls[1].reject(new Error('Server Error'));
      await o.flush();
      expect(text(status())).toContain('Places could not be restored. Try again.');
      await closePanel();
      expect(panel()).toBeNull();
    });

    it('says a save whose panel was closed by hand with a price still typed', async () => {
      await open([session({ registeredCount: 0 })]);
      await typePrice('150');
      await save('22');
      o.convex.calls[0].resolve({ previousPlaces: 20 });
      await o.flush();
      expect(notices().map((status) => text(status))).toEqual(['', '']);
      await closePanel();
      expect(notices().map((status) => text(status))).toEqual(['Places saved for Week 1.Undo', '']);
    });

    it('waits for a running Undo before a form opens, so its refusal is told', async () => {
      await open([FULL, OTHER]);
      await save('22');
      o.convex.calls[0].resolve({ previousPlaces: 20 });
      await o.flush();
      undoButton().click();
      await o.flush();
      await edit('Week 2');
      expect(panel()).toBeNull();
      o.convex.calls[1].reject(new Error('Server Error'));
      await o.flush();
      expect(text(notice())).toContain('Places could not be restored. Try again.');
    });

    it('closes after a places save when the price locked while it held typing', async () => {
      await open([session({ registeredCount: 0 })]);
      await typePrice('150');
      o.subscription(LIST_SESSIONS)!.emit([
        session({
          registeredCount: 1,
          priceLocked: true,
        }),
      ]);
      await o.flush();
      await save('22');
      o.convex.calls[0].resolve({ previousPlaces: 20 });
      await o.flush();
      expect(panel()).toBeNull();
    });
  });

  describe('a refusal from the server', () => {
    it('shows its message under the field, keeps the text, and focuses the field, with no alert', async () => {
      await open();
      await save('22');
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'places',
          code: 'placesBelowRegistered',
          message: CAMP_SESSION_MESSAGES.placesBelowRegistered(23),
        }),
      );
      await o.flush();
      expect(error()).toBe(CAMP_SESSION_MESSAGES.placesBelowRegistered(23));
      expect(input().value).toBe('22');
      expect(document.activeElement).toBe(input());
      expect(editor().querySelector('[data-slot="alert"]')).toBeNull();
      expect(text(saveButton())).toBe('Save places for Week 1');
      expect(panel()).not.toBeNull();
    });

    it('clears when the user changes the text', async () => {
      await open();
      await save('22');
      o.convex.calls[0].reject(
        new ConvexError({ field: 'places', code: 'placesBelowRegistered', message: 'Refused.' }),
      );
      await o.flush();
      await type('24');
      expect(error()).toBeUndefined();
    });
  });

  describe('a failure', () => {
    it('shows the alert with what to do, keeps the text, and focuses the alert, never showing the error message', async () => {
      await open();
      await save('22');
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      const alert = editor().querySelector<HTMLElement>('[data-slot="alert"]')!;
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        'The places could not be saved.',
      );
      expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(
        'Your change is still here. Check your connection and try again.',
      );
      expect(document.body.textContent).not.toContain('secret');
      expect(input().value).toBe('22');
      expect(document.activeElement).toBe(alert);
    });

    it('a refusal from the adapter at call time (offline) shows the offline alert and keeps the text', async () => {
      await open();
      await save('22');
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      const alert = editor().querySelector<HTMLElement>('[data-slot="alert"]')!;
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        "You're offline. Nothing was sent.",
      );
      expect(input().value).toBe('22');
      expect(document.activeElement).toBe(alert);
    });

    it('goes when the next save is pressed', async () => {
      await open();
      await save('22');
      o.convex.calls[0].reject(new Error('Server Error'));
      await o.flush();
      saveButton().click();
      await o.flush();
      expect(editor().querySelector('[data-slot="alert"]')).toBeNull();
    });
  });

  describe('offline', () => {
    afterEach(() => vi.restoreAllMocks());

    it('the button looks disabled but stays focusable, and a press shows the offline alert, sends nothing, and keeps the text', async () => {
      await open();
      await type('22');
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      await o.harness.fixture.whenStable();
      expect(saveButton().getAttribute('aria-disabled')).toBe('true');
      expect(saveButton().classList.contains('opacity-50')).toBe(true);
      expect(saveButton().hasAttribute('disabled')).toBe(false);
      saveButton().click();
      await o.flush();
      expect(o.convex.calls).toEqual([]);
      expect(text(editor().querySelector('[data-slot="alert"] [data-slot="alert-title"]'))).toBe(
        "You're offline. Nothing was sent.",
      );
      expect(input().value).toBe('22');
    });
  });
});
