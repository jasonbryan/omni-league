import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ConvexError } from 'convex/values';
import { MINOR_MESSAGES } from '../../../convex/lib/minorName';
import { AuthService } from '../core/auth/auth.service';
import { FakeAuthClient, provideFakeAuthClient } from '../core/auth/testing/fake-auth-client';
import { CONVEX_CLIENT } from '../core/data/convex';
import { FakeConvexClient, type FakeCall } from '../core/data/convex/testing/fake-convex-client';
import { text } from '../organizations/admin/testing/admin-harness';
import { setBrowserOnline } from '../organizations/admin/testing/offline-view';
import { buttonNamed } from '../organizations/admin/testing/press';
import { expectQuestion, goAhead } from '../organizations/admin/testing/question';
import { BAR_TITLE_PROVIDER } from '../shell/testing/bar-title';
import { AccountSettingsPage } from './account-settings-page';

const LIST = 'minors:listMine';
const LEO = { minorId: 'minor_leo', name: 'Leo Rivera' };
const MAYA = { minorId: 'minor_maya', name: 'Maya Rivera' };

const refusal = (code: string, message: string) =>
  new ConvexError({ field: 'minorName', code, message });

describe('the Minors section of Account settings', () => {
  let convex: FakeConvexClient;
  let page: HTMLElement;
  let flush: () => Promise<void>;

  afterEach(() => {
    setBrowserOnline(true);
    vi.restoreAllMocks();
  });

  async function open(minors?: readonly (typeof LEO)[], { accepted = true } = {}) {
    const auth = new FakeAuthClient();
    convex = new FakeConvexClient();
    convex.answerEvery('users:me', { name: 'Ana Rivera', email: 'ana@example.test' });
    if (minors) convex.answerEvery(LIST, minors);
    TestBed.configureTestingModule({
      providers: [
        provideFakeAuthClient(auth),
        { provide: CONVEX_CLIENT, useValue: convex },
        BAR_TITLE_PROVIDER,
        provideRouter([{ path: 'app/account', component: AccountSettingsPage }]),
      ],
    });
    auth.emitSession({ id: 's1' });
    const harness = await RouterTestingHarness.create('/app/account');
    flush = async () => {
      TestBed.tick();
      await harness.fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      await harness.fixture.whenStable();
    };
    if (accepted) TestBed.inject(AuthService).onChange(true);
    page = harness.routeNativeElement!;
    await flush();
  }

  const section = () =>
    page.querySelector<HTMLElement>('section[aria-labelledby="minors-heading"]')!;
  const names = () => [...section().querySelectorAll('[data-slot="minor-name"]')].map(text);
  const button = (name: string) => buttonNamed(section(), name)!;
  const statuses = () =>
    [...section().querySelectorAll('[data-slot="save-status"]')].map(text).filter(Boolean);
  const alert = () => section().querySelector<HTMLElement>('[role="alert"]');
  const panel = () => document.querySelector<HTMLElement>('#saved-minor');
  const panelAlert = () => panel()!.querySelector<HTMLElement>('[role="alert"]');
  const input = () => document.querySelector<HTMLInputElement>('#saved-minor-name')!;
  const nameError = () => text(document.querySelector('#saved-minor-name-error')) ?? '';
  const calls = () => convex.calls.map(({ name, args }) => [name, args]);

  async function press(name: string) {
    button(name).click();
    await flush();
  }

  async function enter(name: string) {
    input().value = name;
    input().dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
  }

  async function submit() {
    input()
      .closest('form')!
      .dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await flush();
  }

  async function answerCall(settle: (call: FakeCall) => void) {
    settle(convex.calls.at(-1)!);
    await flush();
  }

  async function list(minors: readonly (typeof LEO)[]) {
    convex.answerEvery(LIST, minors);
    await flush();
  }

  describe('the list', () => {
    it('names each saved minor, with Edit and Remove, under Add a minor', async () => {
      await open([LEO, MAYA]);
      expect(text(section().querySelector('h2'))).toBe('Minors');
      expect(names()).toEqual(['Leo Rivera', 'Maya Rivera']);
      expect([...section().querySelectorAll('button')].map(text)).toEqual([
        'Add a minor',
        'Edit Leo Rivera',
        'Remove Leo Rivera',
        'Edit Maya Rivera',
        'Remove Maya Rivera',
      ]);
      expect(panel()).toBeNull();
      expect(document.querySelector('#saved-minor-name')).toBeNull();
    });

    it('says that none are saved and offers Add a minor', async () => {
      await open([]);
      expect(text(section())).toContain('No minors saved yet');
      expect([...section().querySelectorAll('button')].map(text)).toEqual(['Add a minor']);
      expect(section().querySelector('ul')).toBeNull();
    });

    it('shows a skeleton with a status until the minors answer', async () => {
      await open();
      expect(text(section().querySelector('.sr-only[role="status"]'))).toBe('Loading your minors.');
      expect(section().querySelectorAll('[data-slot="skeleton"]')).toHaveLength(2);
      expect(text(section())).not.toContain('No minors saved yet');

      await list([MAYA]);
      expect(section().querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(names()).toEqual(['Maya Rivera']);
    });

    it('asks for the minors only once Convex has accepted the token', async () => {
      await open(undefined, { accepted: false });
      expect(convex.subscriptions.map(({ name }) => name)).not.toContain(LIST);
      expect(section().querySelector('[data-slot="skeleton"]')).not.toBeNull();
    });

    it('says when the minors could not be loaded, with Try again, and keeps the details', async () => {
      await open();
      convex.activeSubscriptions.find(({ name }) => name === LIST)!.fail(new Error('down'));
      await flush();
      expect(text(alert())).toContain('Your minors could not be loaded.');
      expect(alert()!.querySelector('a')?.getAttribute('href')).toBe('/app/account');
      expect(text(page)).toContain('ana@example.test');
    });

    it('shows one line offline with no answer, and the minors once it has them', async () => {
      await open();
      setBrowserOnline(false);
      await flush();
      expect(text(section().querySelector('[data-slot="offline-line"]'))).toBe(
        "Your minors show when you're connected.",
      );
      expect(section().querySelector('[data-slot="skeleton"]')).toBeNull();

      setBrowserOnline(true);
      await list([MAYA]);
      setBrowserOnline(false);
      await flush();
      expect(names()).toEqual(['Maya Rivera']);
      expect(section().querySelector('[data-slot="offline-line"]')).toBeNull();
    });
  });

  describe('Add a minor', () => {
    it('opens a panel with one name field, saves, closes, and says who was added', async () => {
      await open([]);
      await press('Add a minor');
      expect(text(panel()!.querySelector('h2'))).toBe('Add a minor');
      expect(panel()!.querySelectorAll('input')).toHaveLength(1);
      expect(text(panel()!.querySelector('label'))).toBe('Minor’s name');
      expect(input().value).toBe('');
      expect(document.activeElement).toBe(input());

      await enter(' Maya   Rivera ');
      await submit();
      expect(calls()).toEqual([['minors:add', { name: 'Maya Rivera' }]]);
      expect(text(panel()!.querySelector('button[type="submit"]'))).toBe('Adding…');

      await list([MAYA]);
      await answerCall((call) => call.resolve(MAYA));
      expect(panel()).toBeNull();
      expect(names()).toEqual(['Maya Rivera']);
      expect(statuses()).toEqual(['Maya Rivera added.']);
      expect(document.activeElement).toBe(button('Add a minor'));
    });

    it.each([
      ['empty', '  ', MINOR_MESSAGES.minorNameEmpty],
      ['61 characters long', 'M'.repeat(61), MINOR_MESSAGES.minorNameTooLong(61)],
      ['with a hidden character', 'Maya\u200BRivera', MINOR_MESSAGES.minorNameInvisible],
    ])('refuses a name that is %s under the field and sends nothing', async (_, name, message) => {
      await open([]);
      await press('Add a minor');
      await enter(name);
      await submit();
      expect(nameError()).toBe(message);
      expect(input().getAttribute('aria-invalid')).toBe('true');
      expect(input().getAttribute('aria-describedby')).toContain('saved-minor-name-error');
      expect(document.activeElement).toBe(input());
      expect(calls()).toEqual([]);
    });

    it('checks the name when the field is left, not while it is first typed', async () => {
      await open([]);
      await press('Add a minor');
      await enter('M'.repeat(61));
      expect(nameError()).toBe('');
      input().dispatchEvent(new Event('blur'));
      await flush();
      expect(nameError()).toBe(MINOR_MESSAGES.minorNameTooLong(61));
    });

    it.each([
      ['a name already saved', 'minorSaved', 'You’ve already saved Maya Rivera.'],
      [
        'one over the limit',
        'savedMinorLimit',
        'You’ve saved 20 minors, which is the most one account can have. Remove one to add another.',
      ],
    ])('shows the refusal of %s under the field and keeps the name', async (_, code, message) => {
      await open([MAYA]);
      await press('Add a minor');
      await enter('maya rivera');
      await submit();
      await answerCall((call) => call.reject(refusal(code, message)));
      expect(nameError()).toBe(message);
      expect(input().value).toBe('maya rivera');
      expect(document.activeElement).toBe(input());
      expect(statuses()).toEqual([]);

      await enter('maya okafor');
      expect(nameError()).toBe('');
    });

    it('keeps the panel and the name when the save fails', async () => {
      await open([]);
      await press('Add a minor');
      await enter('Maya Rivera');
      await submit();
      await answerCall((call) => call.reject(new Error('down')));
      expect(text(panelAlert())).toContain('The minor could not be added.');
      expect(panelAlert()).toBe(document.activeElement);
      expect(input().value).toBe('Maya Rivera');
    });

    it('sends nothing offline and keeps the name', async () => {
      await open([]);
      await press('Add a minor');
      await enter('Maya Rivera');
      setBrowserOnline(false);
      await flush();
      expect(panel()!.querySelector('button[type="submit"]')?.getAttribute('aria-disabled')).toBe(
        'true',
      );
      await submit();
      expect(text(panelAlert())).toContain("You're offline. Nothing was sent.");
      expect(input().value).toBe('Maya Rivera');
      expect(calls()).toEqual([]);
    });
  });

  describe('Edit', () => {
    it('starts from the name, saves the new one, and says so in its row', async () => {
      await open([LEO, MAYA]);
      await press('Edit Maya Rivera');
      expect(text(panel()!.querySelector('h2'))).toBe('Edit minor');
      expect(panel()!.querySelectorAll('input')).toHaveLength(1);
      expect(input().value).toBe('Maya Rivera');

      await enter('Maya Okafor');
      await submit();
      expect(calls()).toEqual([['minors:rename', { minorId: 'minor_maya', name: 'Maya Okafor' }]]);
      const renamed = { ...MAYA, name: 'Maya Okafor' };
      await list([LEO, renamed]);
      await answerCall((call) => call.resolve(renamed));
      expect(panel()).toBeNull();
      expect(statuses()).toEqual(['Name saved.']);
      expect(text(button('Edit Maya Okafor').closest('li'))).toContain('Name saved.');
      expect(document.activeElement).toBe(button('Edit Maya Okafor'));
    });

    it('Cancel moves focus to the heading when the minor was removed elsewhere meanwhile', async () => {
      await open([LEO, MAYA]);
      await press('Edit Maya Rivera');
      convex.answerEvery(LIST, [LEO]);
      await flush();

      buttonNamed(panel()!, 'Cancel')!.click();
      await flush();

      expect(document.activeElement?.id).toBe('minors-heading');
    });

    it('Cancel sends nothing, and the next panel starts from its own name', async () => {
      await open([LEO, MAYA]);
      await press('Edit Maya Rivera');
      await enter('Someone else');
      buttonNamed(panel()!, 'Cancel')!.click();
      await flush();
      expect(calls()).toEqual([]);
      expect(document.activeElement).toBe(button('Edit Maya Rivera'));
      await press('Edit Leo Rivera');
      expect(input().value).toBe('Leo Rivera');
      buttonNamed(panel()!, 'Cancel')!.click();
      await flush();
      await press('Add a minor');
      expect(input().value).toBe('');
    });

    it('shows a refusal under the field', async () => {
      await open([LEO, MAYA]);
      await press('Edit Maya Rivera');
      await enter('leo rivera');
      await submit();
      const message = 'You’ve already saved Leo Rivera.';
      await answerCall((call) => call.reject(refusal('minorSaved', message)));
      expect(nameError()).toBe(message);
      expect(document.activeElement).toBe(input());
    });
  });

  describe('Remove', () => {
    it('names the minor and asks first, and a dismissal changes nothing', async () => {
      await open([LEO, MAYA]);
      await expectQuestion(
        { flush, convex },
        () => press('Remove Maya Rivera'),
        () => button('Remove Maya Rivera'),
        {
          heading: 'Remove Maya Rivera?',
          body: 'They leave your account. The teams, camps, and training they are in don’t change.',
          action: 'Remove minor',
        },
      );
      expect(names()).toEqual(['Leo Rivera', 'Maya Rivera']);
    });

    it('takes the minor off the list once confirmed, and the status takes focus', async () => {
      await open([LEO, MAYA]);
      await press('Remove Maya Rivera');
      await goAhead({ flush });
      expect(calls()).toEqual([['minors:remove', { minorId: 'minor_maya' }]]);
      expect(button('Removing…').getAttribute('aria-disabled')).toBe('true');

      await list([LEO]);
      await answerCall((call) => call.resolve(null));
      expect(names()).toEqual(['Leo Rivera']);
      expect(statuses()).toEqual(['Maya Rivera removed.']);
      expect(document.activeElement?.closest('[data-slot="save-status"]')).not.toBeNull();
    });

    it('leaves focus in a panel that was opened while the removal ran', async () => {
      await open([LEO, MAYA]);
      await press('Remove Maya Rivera');
      await goAhead({ flush });
      await press('Add a minor');
      await answerCall((call) => call.resolve(null));
      expect(statuses()).toEqual(['Maya Rivera removed.']);
      expect(document.activeElement).toBe(input());
    });

    it.each([
      ['the connection', new Error('down'), 'Check your connection and try again.'],
      [
        'the server’s reason',
        refusal('minorGone', 'This minor is no longer on your account.'),
        'This minor is no longer on your account.',
      ],
    ])('says that it failed, with %s', async (_, failure, description) => {
      await open([MAYA]);
      await press('Remove Maya Rivera');
      await goAhead({ flush });
      await answerCall((call) => call.reject(failure));
      expect(text(alert())).toBe(`Maya Rivera could not be removed. ${description}`);
      expect(alert()).toBe(document.activeElement);
      expect(names()).toEqual(['Maya Rivera']);
    });

    it('sends nothing offline and says so', async () => {
      await open([MAYA]);
      setBrowserOnline(false);
      await flush();
      await press('Remove Maya Rivera');
      expect(text(alert())).toBe(
        "You're offline. Nothing was removed. Try again when you're connected.",
      );
      expect(calls()).toEqual([]);
    });
  });
});
