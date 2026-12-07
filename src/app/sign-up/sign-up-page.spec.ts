import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { MockInstance } from 'vitest';
import { AuthService, SESSION_CHECK_LIMIT_MS } from '../core/auth/auth.service';
import { redirectSignedIn } from '../core/auth/guards';
import { FakeAuthClient, provideFakeAuthClient } from '../core/auth/testing/fake-auth-client';
import { AUTH_BASE_URL } from '../core/auth/auth-client';
import { AUTH_FETCH } from '../core/auth/email-verification-requests';
import { CONVEX_CLIENT } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { buttonVariants } from '../ui/button/hlm-button';
import { expectAlertClasses, expectAlertSlots } from '../ui/testing/alert';
import { expectBareCard } from '../ui/testing/card';
import { fieldShape, formShapes, inputShape, shapeOf } from '../ui/testing/form-shapes';
import { HomeShape } from '../account/home-shape';
import { CHECK_EMAIL_STATE_KEY, MESSAGES, SignUpPage } from './sign-up-page';
import { dispatchClick } from '../core/testing/dispatch-event';
import { expectPendingSpinner } from '../ui/testing/spinner';

@Component({ template: 'elsewhere' })
class Elsewhere {}

const NAME = 'Maya Okafor';
const EMAIL = 'maya.okafor@example.com';
const PASSWORD = 'sandbar sunset spike 2026';

type NavigateSpy = MockInstance<Router['navigateByUrl']>;

const ROUTES: Routes = [
  { path: 'sign-up', component: SignUpPage, canActivate: [redirectSignedIn] },
  { path: 'sign-in', component: Elsewhere },
  { path: 'app', component: Elsewhere },
  { path: 'app/account', component: Elsewhere },
  { path: 'leagues/x/register', component: Elsewhere },
  { path: '', component: Elsewhere },
];

describe('SignUpPage', () => {
  let client: FakeAuthClient;
  let convex: FakeConvexClient;
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let fetches: { url: string; init: RequestInit | undefined }[];

  async function open(url = '/sign-up', state?: Record<string, unknown>) {
    client = new FakeAuthClient();
    client.storedCookie = '';
    convex = new FakeConvexClient();
    fetches = [];
    TestBed.configureTestingModule({
      providers: [
        provideFakeAuthClient(client),
        { provide: CONVEX_CLIENT, useValue: convex },
        { provide: AUTH_BASE_URL, useValue: 'https://example.convex.site' },
        {
          provide: AUTH_FETCH,
          useValue: (input: string, init?: RequestInit) => {
            fetches.push({ url: input, init });
            return Promise.resolve(new Response('{"status":true}'));
          },
        },
        provideRouter(ROUTES),
      ],
    });
    harness = await RouterTestingHarness.create();
    if (state) {
      await TestBed.inject(Router).navigateByUrl(url, { state });
      harness.detectChanges();
      await harness.fixture.whenStable();
    } else {
      await harness.navigateByUrl(url);
    }
    client.emitSession(null);
    page = harness.routeNativeElement!;
  }

  /** The stored token stays after a 503, so the page shows its form with the session still confirmable. */
  async function openRefused(from: string) {
    client = new FakeAuthClient();
    TestBed.configureTestingModule({
      providers: [
        provideFakeAuthClient(client),
        { provide: CONVEX_CLIENT, useValue: new FakeConvexClient() },
        provideRouter(ROUTES),
      ],
    });
    const auth = TestBed.inject(AuthService);
    await expect(auth.isSignedIn()).resolves.toBe(true);
    client.emitError({ status: 503, statusText: 'Service Unavailable' });
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(from);
    page = harness.routeNativeElement!;
    expect(url().startsWith('/sign-up')).toBe(true);
    expect(input('name')).not.toBeNull();
    return { auth, navigate: vi.spyOn(TestBed.inject(Router), 'navigateByUrl') };
  }

  async function settle() {
    await harness.fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await harness.fixture.whenStable();
  }

  function confirmByCheck() {
    client.emitChecking();
    client.emitSession({ id: 's1' });
  }

  const input = (id: string) => page.querySelector<HTMLInputElement>(`#${id}`)!;
  const checkbox = () => page.querySelector<HTMLButtonElement>('#adult')!;
  const submitButton = () => page.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const showButton = () =>
    page.querySelector<HTMLButtonElement>('button[aria-controls="password"]')!;
  const error = (id: string) => page.querySelector(`#${id}-error`)?.textContent?.trim() ?? null;
  const alert = () => page.querySelector<HTMLElement>('#form-error');
  const url = () => TestBed.inject(Router).url;

  async function type(id: string, value: string) {
    const element = input(id);
    element.value = value;
    element.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
  }

  async function fill({
    name = NAME,
    email = EMAIL,
    password = PASSWORD,
    adult = true,
  }: { name?: string; email?: string; password?: string; adult?: boolean } = {}) {
    await type('name', name);
    await type('email', email);
    await type('password', password);
    if (adult !== (checkbox().getAttribute('aria-checked') === 'true')) checkbox().click();
    await harness.fixture.whenStable();
  }

  async function submit() {
    submitButton().click();
    await harness.fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await harness.fixture.whenStable();
  }

  it('draws its form in a bare helm card', async () => {
    await open();
    const cards = page.querySelectorAll('[data-slot="card"]');
    expect(cards).toHaveLength(1);
    expectBareCard(cards[0], 'mx-auto w-full max-w-md overflow-hidden');
  });

  it('renders in the public layout: top bar and footer, no sidebar', async () => {
    await open();
    expect(page.firstElementChild?.tagName).toBe('APP-PUBLIC-LAYOUT');
    expect(page.querySelectorAll('header')).toHaveLength(1);
    expect(page.querySelectorAll('footer')).toHaveLength(1);
    expect(page.querySelector('main#main')).not.toBeNull();
    expect(page.querySelector('button[aria-label="Open navigation"]')).toBeNull();
  });

  it('carries the directive that keeps a mouse press from losing the click', async () => {
    await open();
    expect(submitButton().hasAttribute('appMousePressKeepsFocus')).toBe(true);
  });

  describe('fields (mockup "Sign-up field attributes")', () => {
    beforeEach(() => open());

    it('has the heading, the required note, and no reset, verification, or Google UI', () => {
      expect(page.querySelector('h1')?.textContent?.trim()).toBe('Create your account');
      expect(page.querySelector('main form')?.getAttribute('aria-labelledby')).toBe(
        'sign-up-heading',
      );
      expect(page.querySelector('main form')?.hasAttribute('novalidate')).toBe(true);
      expect(page.textContent).toContain('All fields are required.');
      for (const absent of ['Forgot password', 'verify', 'Google']) {
        expect(page.textContent).not.toContain(absent);
      }
    });

    it('has the panel footer "Already have an account? Sign in", linking to /sign-in', () => {
      const footer = page.querySelector('main form ~ p');
      expect(footer?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        'Already have an account? Sign in',
      );
      expect(footer?.querySelector('a')?.getAttribute('href')).toBe('/sign-in?returnTo=%2Fapp');
    });

    it('labels each field and sets its type, autocomplete, and description', () => {
      const expectations: [string, string, string, Record<string, string | null>][] = [
        ['name', 'Name', 'text', { autocomplete: 'name', autocapitalize: 'words' }],
        [
          'email',
          'Email',
          'email',
          { autocomplete: 'email', spellcheck: 'false', autocapitalize: 'none' },
        ],
        [
          'password',
          'Password',
          'password',
          { autocomplete: 'new-password', spellcheck: 'false', autocapitalize: 'none' },
        ],
      ];
      for (const [id, label, typeName, attributes] of expectations) {
        const element = input(id);
        expect(page.querySelector(`label[for="${id}"]`)?.textContent?.trim()).toBe(label);
        expect(element.type).toBe(typeName);
        expect(element.required).toBe(true);
        expect(element.hasAttribute('aria-invalid')).toBe(false);
        for (const [name, value] of Object.entries(attributes)) {
          expect(element.getAttribute(name), `${id} ${name}`).toBe(value);
        }
      }
      expect(input('name').getAttribute('aria-describedby')).toBe('name-description');
      expect(page.querySelector('#name-description')?.textContent?.trim()).toBe(
        'Shown to your teammates and organizers.',
      );
      expect(input('email').hasAttribute('aria-describedby')).toBe(false);
      expect(input('password').getAttribute('aria-describedby')).toBe('password-description');
      expect(page.querySelector('#password-description')?.textContent?.trim()).toBe(
        'At least 15 characters; a phrase of several words works.',
      );
      expect(input('password').hasAttribute('maxlength')).toBe(false);
      expect(input('password').hasAttribute('minlength')).toBe(false);
    });

    it('has the 18+ checkbox as a button with role checkbox, labelled and described', () => {
      const box = checkbox();
      expect(box.tagName).toBe('BUTTON');
      expect(box.getAttribute('type')).toBe('button');
      expect(box.getAttribute('role')).toBe('checkbox');
      expect(box.getAttribute('aria-checked')).toBe('false');
      expect(box.getAttribute('aria-required')).toBe('true');
      expect(box.getAttribute('aria-describedby')).toBe('adult-description');
      expect(page.querySelector('label[for="adult"]')?.textContent?.trim()).toBe(
        'I am 18 or older',
      );
      box.click();
      harness.fixture.detectChanges();
      expect(box.getAttribute('aria-checked')).toBe('true');
      expect(box.getAttribute('data-state')).toBe('checked');
      expect(box.querySelector('ng-icon')).not.toBeNull();
    });

    it("draws the buttons with the mockup's unmerged class strings (outline: no visible edge)", () => {
      const classes = (element: Element) => [...element.classList].sort();
      const expected = (value: string) => value.split(' ').sort();
      expect(classes(showButton())).toEqual(
        expected(buttonVariants({ variant: 'outline', size: 'md' })),
      );
      expect(classes(showButton())).toEqual(
        expect.arrayContaining(['border-transparent', 'border-border']),
      );
      expect(classes(submitButton())).toEqual(
        expected(`${buttonVariants({ size: 'md' })} mt-6 w-full`),
      );
      expect(submitButton().getAttribute('data-slot')).toBe('button');
    });

    it('Show password reveals the password, says so politely, and Hide covers it again', async () => {
      const button = showButton();
      expect(button.getAttribute('type')).toBe('button');
      expect(button.textContent?.replace(/\s+/g, ' ').trim()).toBe('Show password');
      button.click();
      await harness.fixture.whenStable();
      expect(input('password').type).toBe('text');
      expect(button.textContent?.replace(/\s+/g, ' ').trim()).toBe('Hide password');
      const status = input('password')
        .closest('[data-slot="field"]')
        ?.querySelector('[role="status"]');
      expect(status?.textContent?.trim()).toBe('Your password is shown.');
      button.click();
      await harness.fixture.whenStable();
      expect(input('password').type).toBe('password');
    });
  });

  describe('the links to sign-in keep a valid returnTo', () => {
    it.each([
      [
        '/sign-up?returnTo=%2Fleagues%2Fx%2Fregister',
        '/sign-in?returnTo=%2Fleagues%2Fx%2Fregister',
      ],
      ['/sign-up?returnTo=%2F%2Fevil.example%2Fx', '/sign-in?returnTo=%2Fapp'],
      ['/sign-up?returnTo=https%3A%2F%2Fevil.example', '/sign-in?returnTo=%2Fapp'],
    ])('from %s the footer link goes to %s', async (from, href) => {
      await open(from);
      expect(page.querySelector('main form ~ p a')?.getAttribute('href')).toBe(href);
    });

    async function expectBackReturnsToThePageBeforeTheFlow(link: HTMLAnchorElement) {
      dispatchClick(link);
      await harness.fixture.whenStable();
      expect(url()).toBe('/sign-in?returnTo=%2Fapp');
      TestBed.inject(Location).back();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(url()).toBe('/leagues/x/register');
    }

    async function openAfter(earlier: string) {
      await open(earlier);
      await harness.navigateByUrl('/sign-up');
      page = harness.routeNativeElement!;
      TestBed.inject(Router).initialNavigation();
    }

    it('replaces the history entry for the form link, so Back returns to the page before the flow', async () => {
      await openAfter('/leagues/x/register');
      await expectBackReturnsToThePageBeforeTheFlow(
        page.querySelector<HTMLAnchorElement>('main form ~ p a')!,
      );
    });

    it('replaces the history entry for Sign in instead, so Back returns to the page before the flow', async () => {
      await openAfter('/leagues/x/register');
      await fill();
      client.nextSignUpError = { status: 422, code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' };
      await submit();
      await expectBackReturnsToThePageBeforeTheFlow(
        page.querySelector<HTMLAnchorElement>('#email-error a')!,
      );
    });
  });

  describe('client-side errors', () => {
    beforeEach(() => open());

    it('submitted empty: every field error, aria-invalid and aria-describedby, focus on Name', async () => {
      await submit();
      expect(error('name')).toBe(MESSAGES.nameEmpty);
      expect(error('email')).toBe(MESSAGES.emailEmpty);
      expect(error('password')).toBe(MESSAGES.passwordEmpty);
      expect(error('adult')).toBe(MESSAGES.adult);
      for (const id of ['name', 'email', 'password']) {
        expect(input(id).getAttribute('aria-invalid'), id).toBe('true');
        expect(input(id).getAttribute('aria-describedby'), id).toContain(`${id}-error`);
        expect(page.querySelector(`#${id}-error`)?.getAttribute('role')).toBe('alert');
      }
      expect(input('name').getAttribute('aria-describedby')).toBe('name-description name-error');
      expect(input('email').getAttribute('aria-describedby')).toBe('email-error');
      expect(checkbox().getAttribute('aria-invalid')).toBe('true');
      expect(checkbox().getAttribute('aria-describedby')).toBe('adult-description adult-error');
      expect(document.activeElement).toBe(input('name'));
      expect(client.signUps).toEqual([]);
    });

    it('invalid email and short password: the rule and the count, focus on Email', async () => {
      await fill({ email: 'maya.okafor.example.com', password: 'tenletters' });
      await submit();
      expect(error('name')).toBeNull();
      expect(error('email')).toBe(MESSAGES.emailMalformed);
      expect(error('password')).toBe('Use at least 15 characters. This password has 10.');
      expect(document.activeElement).toBe(input('email'));
      expect(client.signUps).toEqual([]);
    });

    it('a password over 128 characters gets its own message', async () => {
      await fill({ password: 'x'.repeat(131) });
      await submit();
      expect(error('password')).toBe('Use 128 characters or fewer. This password has 131.');
      expect(document.activeElement).toBe(input('password'));
    });

    it('a name over 100 characters: its own message on Name, which takes focus; nothing is sent', async () => {
      await fill({ name: 'x'.repeat(101) });
      await submit();
      expect(error('name')).toBe('Use 100 characters or fewer.');
      expect(input('name').getAttribute('aria-invalid')).toBe('true');
      expect(input('name').getAttribute('aria-describedby')).toBe('name-description name-error');
      expect(error('email')).toBeNull();
      expect(error('password')).toBeNull();
      expect(document.activeElement).toBe(input('name'));
      expect(client.signUps).toEqual([]);
    });

    it.each([
      ['100 characters', 'x'.repeat(100)],
      ['100 characters plus surrounding spaces', `  ${'x'.repeat(100)}   `],
    ])('a name of %s shows no Name error and signs up', async (_, name) => {
      await fill({ name });
      await submit();
      expect(error('name')).toBeNull();
      expect(client.signUps).toEqual([
        {
          name: 'x'.repeat(100),
          email: EMAIL,
          password: PASSWORD,
          adultConfirmed: true,
          callbackURL: '/app',
        },
      ]);
    });

    it.each([
      ['50 emoji (100 UTF-16 units)', '\u{1F3D0}'.repeat(50)],
      ['100 accented letters', '\u00e9'.repeat(100)],
      ['100 CJK characters', '海'.repeat(100)],
      ['99 letters and an emoji at the edge, trimmed', `\u3000${'x'.repeat(98)}\u{1F3D0}\t`],
    ])(
      'a name of %s, counted as String.length after trimming, is accepted and sent trimmed',
      async (_, name) => {
        await fill({ name });
        await submit();
        expect(error('name')).toBeNull();
        expect(client.signUps.map((s) => s['name'])).toEqual([name.trim()]);
      },
    );

    it.each([
      ['51 emoji (102 UTF-16 units)', '\u{1F3D0}'.repeat(51)],
      ['100 letters and one emoji', `${'x'.repeat(100)}\u{1F3D0}`],
      ['101 accented letters', '\u00e9'.repeat(101)],
      ['101 letters between no-break and ideographic spaces', `\u00a0${'x'.repeat(101)}\u3000`],
    ])(
      'a name of %s, counted as String.length after trimming, is refused and nothing is sent',
      async (_, name) => {
        await fill({ name });
        await submit();
        expect(error('name')).toBe(MESSAGES.nameLong);
        expect(document.activeElement).toBe(input('name'));
        expect(client.signUps).toEqual([]);
      },
    );

    it('the over-long name error clears once the name is 100 characters or fewer', async () => {
      await fill({ name: 'x'.repeat(101) });
      await submit();
      expect(error('name')).toBe('Use 100 characters or fewer.');
      await type('name', 'x'.repeat(100));
      expect(error('name')).toBeNull();
      expect(input('name').hasAttribute('aria-invalid')).toBe(false);
    });

    it('without the 18+ confirmation: the error is on the checkbox, which takes focus', async () => {
      await fill({ adult: false });
      await submit();
      expect(error('adult')).toBe(MESSAGES.adult);
      expect(document.activeElement).toBe(checkbox());
      expect(client.signUps).toEqual([]);
    });

    it('an error clears once its field is valid, and is not shown again while typing', async () => {
      await submit();
      await type('name', NAME);
      expect(error('name')).toBeNull();
      expect(input('name').hasAttribute('aria-invalid')).toBe(false);
      await type('name', '');
      expect(error('name')).toBeNull();
      expect(error('email')).toBe(MESSAGES.emailEmpty);
    });
  });

  describe('checking a field when the user leaves it', () => {
    beforeEach(() => open());

    async function leave(id: string) {
      // A browser fires both; Password and its Show button are checked on `focusout`.
      input(id).dispatchEvent(new Event('blur'));
      input(id).dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      await harness.fixture.whenStable();
    }

    it('shows the error with aria-invalid and aria-describedby once a changed field is left', async () => {
      await type('email', 'maya.okafor.example.com');
      await leave('email');
      expect(error('email')).toBe(MESSAGES.emailMalformed);
      expect(input('email').getAttribute('aria-invalid')).toBe('true');
      expect(input('email').getAttribute('aria-describedby')).toBe('email-error');
    });

    it('shows nothing while the user types an invalid partial value', async () => {
      await type('email', 'maya');
      expect(error('email')).toBeNull();
      expect(input('email').hasAttribute('aria-invalid')).toBe(false);
    });

    it('shows nothing when focus passes through a field that was never changed; a submit still shows it', async () => {
      await leave('name');
      await leave('email');
      expect(error('name')).toBeNull();
      expect(error('email')).toBeNull();
      await submit();
      expect(error('name')).toBe(MESSAGES.nameEmpty);
      expect(error('email')).toBe(MESSAGES.emailEmpty);
    });

    it('shows the over-long name message once a name over 100 characters is left, not while typing', async () => {
      await type('name', 'x'.repeat(101));
      expect(error('name')).toBeNull();
      await leave('name');
      expect(error('name')).toBe(MESSAGES.nameLong);
      expect(input('name').getAttribute('aria-invalid')).toBe('true');
    });

    it('clears the error on the keystroke that makes the value valid', async () => {
      await type('email', 'maya');
      await leave('email');
      expect(error('email')).toBe(MESSAGES.emailMalformed);
      await type('email', EMAIL);
      expect(error('email')).toBeNull();
      expect(input('email').hasAttribute('aria-invalid')).toBe(false);
    });

    it('checks the name, the password, and the 18+ confirmation the same way', async () => {
      await type('name', 'Maya');
      await type('name', '  ');
      await leave('name');
      expect(error('name')).toBe(MESSAGES.nameEmpty);

      await type('password', 'tenletters');
      await leave('password');
      expect(error('password')).toBe('Use at least 15 characters. This password has 10.');

      checkbox().click();
      checkbox().click();
      checkbox().dispatchEvent(new Event('blur'));
      await harness.fixture.whenStable();
      expect(error('adult')).toBe(MESSAGES.adult);
      expect(checkbox().getAttribute('aria-invalid')).toBe('true');
      expect(checkbox().getAttribute('aria-describedby')).toBe('adult-description adult-error');
    });

    it('does not check the password while focus moves to Show password, and does once it leaves Show', async () => {
      await type('password', 'tenletters');
      input('password').dispatchEvent(
        new FocusEvent('focusout', { bubbles: true, relatedTarget: showButton() }),
      );
      await harness.fixture.whenStable();
      expect(error('password')).toBeNull();
      // Tabbing past Show to the 18+ checkbox leaves the Password field and its Show button.
      showButton().dispatchEvent(
        new FocusEvent('focusout', { bubbles: true, relatedTarget: checkbox() }),
      );
      await harness.fixture.whenStable();
      expect(error('password')).toBe('Use at least 15 characters. This password has 10.');
    });

    it('keeps focus in Password on a mouse press of Show, which Safari would otherwise blur', () => {
      showButton().dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }),
      );
      const mousedown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      showButton().dispatchEvent(mousedown);
      expect(mousedown.defaultPrevented).toBe(true);
    });

    it('keeps focus in Password on a touch press of Show, and the click focuses Show', () => {
      input('password').focus();
      showButton().dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }),
      );
      const mousedown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      showButton().dispatchEvent(mousedown);
      expect(mousedown.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(input('password'));
      showButton().dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }),
      );
      expect(document.activeElement).toBe(showButton());
    });

    it('checks the password when focus moves from it to another field', async () => {
      await type('password', 'tenletters');
      input('password').dispatchEvent(
        new FocusEvent('focusout', { bubbles: true, relatedTarget: checkbox() }),
      );
      await harness.fixture.whenStable();
      expect(error('password')).toBe('Use at least 15 characters. This password has 10.');
    });

    it('a server refusal about a field shows under it until the field changes', async () => {
      await fill();
      client.nextSignUpError = { status: 422, code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' };
      await submit();
      expect(error('email')).toContain('already exists');
      await leave('email');
      expect(error('email')).toContain('already exists');
      await type('email', 'maya.other@example.com');
      expect(error('email')).toBeNull();
    });
  });

  describe('submitting', () => {
    it('sends the trimmed values with the 18+ confirmation and goes to /app', async () => {
      await open();
      await fill({ name: `  ${NAME} `, email: ` ${EMAIL} ` });
      await submit();
      expect(client.signUps).toEqual([
        {
          name: NAME,
          email: EMAIL,
          password: PASSWORD,
          adultConfirmed: true,
          callbackURL: '/app',
        },
      ]);
      expect(url()).toBe('/app');
    });

    it('replaces /sign-up in the history, so Back skips the finished form', async () => {
      await open();
      await fill();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
      await submit();
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/app', { replaceUrl: true });
    });

    it.each([
      ['/sign-up?returnTo=%2Fleagues%2Fx%2Fregister', '/leagues/x/register'],
      ['/sign-up?returnTo=%2F%2Fevil.example%2Fx', '/app'],
      ['/sign-up?returnTo=https%3A%2F%2Fevil.example', '/app'],
      ['/sign-up?returnTo=%2F', '/app'],
    ])('from %s goes to %s', async (from, to) => {
      await open(from);
      await fill();
      await submit();
      expect(url()).toBe(to);
    });

    describe('the home shape it leaves for the next visit', () => {
      const remembered = () => TestBed.inject(HomeShape).current();

      // Better Auth's store checks the new session before it answers, so the fake does not answer "no session" meanwhile.
      async function openChecking(url = '/sign-up') {
        await open(url);
        client.emitPending();
      }

      it('is new when the sign-up goes on to /app', async () => {
        await openChecking();
        await fill();
        await submit();
        expect(url()).toBe('/app');
        expect(remembered()).toBe('new');
      });

      it.each(['/sign-up?returnTo=%2F', '/sign-up?returnTo=https%3A%2F%2Fevil.example'])(
        'is new when %s falls back to /app',
        async (from) => {
          await openChecking(from);
          await fill();
          await submit();
          expect(url()).toBe('/app');
          expect(remembered()).toBe('new');
        },
      );

      it('is none when the sign-up goes on to a returnTo page', async () => {
        await openChecking('/sign-up?returnTo=%2Fleagues%2Fx%2Fregister');
        await fill();
        await submit();
        expect(url()).toBe('/leagues/x/register');
        expect(remembered()).toBeNull();
      });

      it('is none when the sign-up fails', async () => {
        await openChecking();
        client.nextSignUpError = { status: 422, code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' };
        await fill();
        await submit();
        expect(url()).toBe('/sign-up');
        expect(remembered()).toBeNull();
      });
    });

    it('shows "Creating account…", is aria-disabled, ignores a second press, and hides the password', async () => {
      await open();
      await fill();
      showButton().click();
      await harness.fixture.whenStable();
      client.holdSignUp = true;
      await submit();
      expect(input('password').type).toBe('password');
      expect(submitButton().textContent?.trim()).toBe('Creating account…');
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
      expect(submitButton().disabled).toBe(false);
      expectPendingSpinner(submitButton());
      expect(page.querySelector('form > p[role="status"]')?.textContent?.trim()).toBe(
        'Creating your account.',
      );
      await submit();
      expect(client.signUps).toHaveLength(1);
      client.releaseSignUp();
      await submit();
      expect(url()).toBe('/app');
    });
  });

  describe('server answers', () => {
    beforeEach(() => open());

    it('422 already exists: on the Email field, which takes focus; cleared by editing it', async () => {
      await fill();
      client.nextSignUpError = { status: 422, code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' };
      await submit();
      expect(error('email')).toBe('An account with this email already exists. Sign in instead.');
      expect(input('email').getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(input('email'));
      expect(url()).toBe('/sign-up');
      const link = page.querySelector<HTMLAnchorElement>('#email-error a');
      expect(link?.textContent?.trim()).toBe('Sign in instead');
      expect(link?.getAttribute('href')).toBe('/sign-in?returnTo=%2Fapp');
      expect(input('name').value).toBe(NAME);
      expect(input('password').value).toBe(PASSWORD);
      await type('email', 'other@example.com');
      expect(error('email')).toBeNull();
    });

    it('400 breached: the approved message on Password, which takes focus', async () => {
      await fill({ password: 'passwordpassword' });
      client.nextSignUpError = { status: 400, code: 'PASSWORD_COMPROMISED' };
      await submit();
      expect(error('password')).toBe(MESSAGES.breached);
      expect(document.activeElement).toBe(input('password'));
    });

    it('breached check unavailable: the exact text in the form alert, which takes focus', async () => {
      await fill();
      client.nextSignUpError = {
        status: 500,
        message: 'Failed to check password. Please try again later.',
      };
      await submit();
      const box = alert();
      expect(box?.getAttribute('role')).toBe('alert');
      expect(box?.getAttribute('tabindex')).toBe('-1');
      expect(box?.querySelector('[data-slot="alert-title"]')?.textContent?.trim()).toBe(
        'Failed to check password. Please try again later.',
      );
      expect(box?.querySelector('[data-slot="alert-description"]')).toBeNull();
      expectAlertSlots(box, false);
      expectAlertClasses(box, 'destructive', 'mb-5');
      expect(document.activeElement).toBe(box);
      expect(input('email').value).toBe(EMAIL);

      client.nextSignUpError = null;
      await submit();
      expect(url()).toBe('/app');
    });

    it('400 NAME_INVALID: the over-long message on Name, which takes focus; no alert; cleared by editing it', async () => {
      await fill();
      client.nextSignUpError = { status: 400, code: 'NAME_INVALID' };
      await submit();
      expect(error('name')).toBe('Use 100 characters or fewer.');
      expect(input('name').getAttribute('aria-invalid')).toBe('true');
      expect(input('name').getAttribute('aria-describedby')).toBe('name-description name-error');
      expect(alert()).toBeNull();
      expect(document.activeElement).toBe(input('name'));
      expect(url()).toBe('/sign-up');
      await type('name', 'Maya');
      expect(error('name')).toBeNull();
    });

    it.each([
      ['an unknown code', { status: 400, code: 'SOMETHING_ELSE' }],
      ['AUTH_NOT_CONFIGURED', { status: 503, code: 'AUTH_NOT_CONFIGURED' }],
    ])('%s: the generic alert, not a field error', async (_, failure) => {
      await fill();
      client.nextSignUpError = failure;
      await submit();
      expect(alert()?.querySelector('[data-slot="alert-description"]')?.textContent?.trim()).toBe(
        'Check your connection and try again.',
      );
      expect(error('name')).toBeNull();
    });

    describe('429 from the per-IP limit', () => {
      const LIMITED = { status: 429, message: 'Too many requests. Please try again later.' };
      const alertText = (slot: string) =>
        alert()?.querySelector(`[data-slot="alert-${slot}"]`)?.textContent?.trim() ?? null;

      it('shows the network alert, which takes focus, and keeps the form as it was', async () => {
        await fill();
        client.nextSignUpError = LIMITED;
        await submit();
        expect(alert()?.getAttribute('role')).toBe('alert');
        expect(alertText('title')).toBe('Too many attempts. Try again in 10 seconds.');
        expect(alertText('description')).toBe(
          'Several sign-ups came from this network in a short time. No account was created.',
        );
        expectAlertSlots(alert());
        expectAlertClasses(alert(), 'destructive', 'mb-5');
        expect(document.activeElement).toBe(alert());
        expect(input('name').value).toBe(NAME);
        expect(input('email').value).toBe(EMAIL);
        expect(input('password').value).toBe(PASSWORD);
        expect(checkbox().getAttribute('aria-checked')).toBe('true');
        for (const id of ['name', 'email', 'password']) {
          expect(input(id).hasAttribute('aria-invalid'), id).toBe(false);
          expect(error(id), id).toBeNull();
        }
        expect(checkbox().hasAttribute('aria-invalid')).toBe(false);
        expect(error('adult')).toBeNull();
        expect(submitButton().textContent?.trim()).toBe('Create account');
        expect(submitButton().getAttribute('aria-disabled')).toBeNull();
        await new Promise((resolve) => setTimeout(resolve, 50));
        await harness.fixture.whenStable();
        expect(client.signUps).toHaveLength(1);
      });

      it('a new press clears the alert, shows "Creating account…", and sends one request', async () => {
        await fill();
        client.nextSignUpError = LIMITED;
        await submit();
        expect(alert()).not.toBeNull();
        client.nextSignUpError = null;
        client.holdSignUp = true;
        await submit();
        expect(alert()).toBeNull();
        expect(submitButton().textContent?.trim()).toBe('Creating account…');
        expect(client.signUps).toHaveLength(2);
        client.releaseSignUp();
        await submit();
        expect(client.signUps).toHaveLength(2);
        expect(url()).toBe('/app');
      });
    });

    it('any other failure: the generic alert', async () => {
      await fill();
      client.signUpThrows = new TypeError('Failed to fetch');
      await submit();
      expect(alert()?.querySelector('[data-slot="alert-title"]')?.textContent?.trim()).toBe(
        'Sign-up could not be completed.',
      );
      expect(alert()?.querySelector('[data-slot="alert-description"]')?.textContent?.trim()).toBe(
        'Check your connection and try again.',
      );
      expect(document.activeElement).toBe(alert());
    });
  });

  describe('with sending on', () => {
    const ON = { enabled: true, paused: false, resumesAt: null };
    const OFF = { enabled: false, paused: false, resumesAt: null };
    const sendingStatus = async (value: unknown) => {
      convex.activeSubscriptions.find((s) => s.name === 'authEmail:sendingStatus')?.emit(value);
      await harness.fixture.whenStable();
      TestBed.tick();
    };
    const heading = () => page.querySelector('h1')?.textContent?.trim();

    async function signUpWithoutSession(url = '/sign-up') {
      await open(url);
      await sendingStatus(ON);
      client.signUpWithoutSession = true;
      await fill();
      await submit();
    }

    it('an answer with no session gives way to Check your email, whose heading takes focus', async () => {
      await signUpWithoutSession();
      expect(url()).toBe('/sign-up');
      expect(heading()).toBe('Check your email');
      expect(document.activeElement).toBe(page.querySelector('h1'));
      expect(page.querySelector('#name')).toBeNull();
      expect(page.textContent).toContain(
        `We sent a link to ${EMAIL}. Open it within 1 hour and enter your password to finish creating your account. It can take a minute; check spam. Verify within 7 days of signing up, or the account is removed and you can sign up again.`,
      );
      expect(TestBed.inject(AuthService).signedIn()).toBe(false);
    });

    it('keeps the address in history state, not the URL', async () => {
      await signUpWithoutSession('/sign-up?returnTo=%2Finvites%2Faccept');
      expect(url()).toBe('/sign-up?returnTo=%2Finvites%2Faccept');
      expect(url()).not.toContain('maya');
      const state = TestBed.inject(Location).getState() as Record<string, unknown>;
      const saved = state[CHECK_EMAIL_STATE_KEY] as { email: string; sentAt: unknown };
      expect(saved.email).toBe(EMAIL);
      expect(typeof saved.sentAt).toBe('number');
    });

    it('opened again with that history state, as after a reload, shows the same screen', async () => {
      await open('/sign-up', { [CHECK_EMAIL_STATE_KEY]: { email: EMAIL, sentAt: Date.now() } });
      expect(heading()).toBe('Check your email');
      expect(page.textContent).toContain(`We sent a link to ${EMAIL}.`);
    });

    it('waits 60 s before Resend email, which sends without the session and the page’s callbackURL', async () => {
      await open('/sign-up?returnTo=%2Fteams%2Fjoin', {
        [CHECK_EMAIL_STATE_KEY]: { email: EMAIL, sentAt: Date.now() - 60_000 },
      });
      const resend = [...page.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Resend email',
      );
      expect(resend?.getAttribute('aria-disabled')).toBeNull();
      resend!.click();
      await harness.fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(fetches).toHaveLength(1);
      expect(fetches[0]?.init?.credentials).toBe('omit');
      expect(JSON.parse(fetches[0]?.init?.body as string)).toEqual({
        email: EMAIL,
        callbackURL: '/teams/join',
      });
    });

    it('a resend just after the sign-up waits', async () => {
      await signUpWithoutSession();
      const resend = [...page.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Resend email',
      );
      expect(resend?.getAttribute('aria-disabled')).toBe('true');
    });

    it.each([
      ['/sign-up', '/app'],
      ['/sign-up?returnTo=%2Finvites%2Faccept', '/invites/accept'],
      ['/sign-up?returnTo=%2F%2Fevil.example', '/app'],
    ])('from %s sends callbackURL %s', async (from, callbackURL) => {
      await open(from);
      await fill();
      await submit();
      expect(client.signUps[0]?.['callbackURL']).toBe(callbackURL);
    });

    it.each(['/app?x=\\y', '/app/a%2Fb'])(
      'sends no callbackURL for a returnTo Better Auth would refuse (%s), and still signs up',
      async (returnTo) => {
        await open(`/sign-up?returnTo=${encodeURIComponent(returnTo)}`);
        await fill();
        await submit();
        expect(client.signUps).toHaveLength(1);
        expect(client.signUps[0]).not.toHaveProperty('callbackURL');
      },
    );

    it('the sign-in link keeps returnTo and carries the email in navigation state', async () => {
      await signUpWithoutSession('/sign-up?returnTo=%2Finvites%2Faccept');
      const link = page.querySelector<HTMLAnchorElement>(
        'app-check-your-email a[href^="/sign-in"]',
      )!;
      expect(link.getAttribute('href')).toBe('/sign-in?returnTo=%2Finvites%2Faccept');
      link.click();
      await harness.fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(url()).toBe('/sign-in?returnTo=%2Finvites%2Faccept');
      expect(TestBed.inject(Router).lastSuccessfulNavigation()?.extras.state).toEqual({
        email: EMAIL,
      });
    });

    it('the sign-in link adopts a session another tab stored and goes to returnTo signed in', async () => {
      await signUpWithoutSession('/sign-up?returnTo=%2Fleagues%2Fx%2Fregister');
      client.storedCookie = 'better-auth.session_token=from-another-tab';
      const link = page.querySelector<HTMLAnchorElement>(
        'app-check-your-email a[href^="/sign-in"]',
      )!;
      link.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      client.emitSession({ id: 's2' });
      await harness.fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(url()).toBe('/leagues/x/register');
      expect(TestBed.inject(AuthService).signedIn()).toBe(true);
    });

    it('shows the support contact only when the build sets one', async () => {
      await signUpWithoutSession();
      expect(page.querySelector('[data-testid="support-contact"]')).toBeNull();
    });

    it('a 429 from the hourly rule says so and that no account was created', async () => {
      await open();
      await sendingStatus(ON);
      await fill();
      client.nextSignUpError = { status: 429 };
      await submit();
      expect(alert()?.querySelector('[data-slot="alert-title"]')?.textContent?.trim()).toBe(
        'Too many sign-ups from this network. Try again in an hour.',
      );
      expect(alert()?.querySelector('[data-slot="alert-description"]')?.textContent?.trim()).toBe(
        'No account was created.',
      );
    });

    it('with sending off, a 429 keeps the 10-second text, and a sign-up goes on to returnTo', async () => {
      await open('/sign-up?returnTo=%2Fleagues%2Fx%2Fregister');
      await sendingStatus(OFF);
      await fill();
      client.nextSignUpError = { status: 429 };
      await submit();
      expect(alert()?.querySelector('[data-slot="alert-title"]')?.textContent?.trim()).toBe(
        'Too many attempts. Try again in 10 seconds.',
      );
      client.nextSignUpError = null;
      await submit();
      expect(url()).toBe('/leagues/x/register');
    });
  });

  describe('offline', () => {
    beforeEach(() => open());
    afterEach(() => vi.restoreAllMocks());

    const goOffline = async () => {
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      await harness.fixture.whenStable();
    };

    it('while offline the submit button looks disabled but stays focusable', async () => {
      expect(submitButton().hasAttribute('aria-disabled')).toBe(false);
      expect(submitButton().classList.contains('opacity-50')).toBe(false);
      await goOffline();
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
      expect(submitButton().classList.contains('opacity-50')).toBe(true);
      expect(submitButton().hasAttribute('disabled')).toBe(false);
      expect(submitButton().textContent?.trim()).toBe('Create account');
      submitButton().focus();
      expect(document.activeElement).toBe(submitButton());
    });

    it('pressing it shows the offline alert with focus, sends nothing, and keeps the values', async () => {
      await fill();
      await goOffline();
      await submit();
      expect(client.signUps).toEqual([]);
      const box = alert();
      expect(box?.querySelector('[data-slot="alert-title"]')?.textContent?.trim()).toBe(
        "You're offline. Nothing was sent.",
      );
      expect(box?.querySelector('[data-slot="alert-description"]')?.textContent?.trim()).toBe(
        "Your details are still here. Try again when you're connected.",
      );
      expect(document.activeElement).toBe(box);
      expect(input('name').value).toBe(NAME);
      expect(input('email').value).toBe(EMAIL);
      expect(input('password').value).toBe(PASSWORD);
      expect(checkbox().getAttribute('aria-checked')).toBe('true');
      expect(page.querySelector('[aria-invalid="true"]')).toBeNull();
    });

    it('back online, the next press sends the form', async () => {
      await fill();
      await goOffline();
      await submit();
      vi.restoreAllMocks();
      window.dispatchEvent(new Event('online'));
      TestBed.tick();
      await harness.fixture.whenStable();
      expect(submitButton().hasAttribute('aria-disabled')).toBe(false);
      await submit();
      expect(client.signUps).toHaveLength(1);
    });

    it('validation comes first: an empty form offline shows the field errors, not the alert', async () => {
      await goOffline();
      await submit();
      expect(error('email')).not.toBeNull();
      expect(alert()).toBeNull();
    });
  });

  describe('a stored session that a later check confirms', () => {
    afterEach(() => vi.useRealTimers());

    it.each([
      ['/sign-up?returnTo=%2Fapp%2Faccount', '/app/account'],
      ['/sign-up?returnTo=%2Fleagues%2Fx%2Fregister', '/leagues/x/register'],
      ['/sign-up?returnTo=%2F%2Fevil.example', '/app'],
      ['/sign-up', '/app'],
    ])('from %s, goes to %s with no press, replacing the entry', async (from, to) => {
      const { navigate } = await openRefused(from);
      confirmByCheck();
      await settle();
      expect(url()).toBe(to);
      expect(navigate).toHaveBeenCalledExactlyOnceWith(to, { replaceUrl: true });
      expect(client.signUps).toEqual([]);
    });

    it('on field wifi, the online signal with no browser online event re-checks once and goes to returnTo', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const { auth, navigate } = await openRefused('/sign-up?returnTo=%2Fapp%2Faccount');
      vi.setSystemTime(Date.now() + SESSION_CHECK_LIMIT_MS);
      auth.onOnline();
      auth.onOnline();
      expect(client.refetches).toBe(1);
      client.emitSession({ id: 's1' });
      await settle();
      expect(url()).toBe('/app/account');
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/app/account', { replaceUrl: true });
    });

    it.each([
      ['a 503', { status: 503, statusText: 'Service Unavailable' }],
      ['a 401', { status: 401, statusText: 'Unauthorized' }],
    ])(
      'a re-check that answers %s keeps the page on the form, with what the user typed',
      async (_, refusal) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { auth, navigate } = await openRefused('/sign-up?returnTo=%2Fapp%2Faccount');
        await fill();
        vi.setSystemTime(Date.now() + SESSION_CHECK_LIMIT_MS);
        auth.onOnline();
        expect(client.refetches).toBe(1);
        client.emitChecking();
        client.emitError(refusal);
        await settle();
        expect(auth.signedIn()).toBe(false);
        expect(url()).toBe('/sign-up?returnTo=%2Fapp%2Faccount');
        expect(navigate).not.toHaveBeenCalled();
        expect(input('name').value).toBe(NAME);
        expect(input('email').value).toBe(EMAIL);
        expect(input('password').value).toBe(PASSWORD);
      },
    );

    it('a check that confirms while the user has typed but not submitted goes to returnTo with no press', async () => {
      const { navigate } = await openRefused('/sign-up?returnTo=%2Fapp%2Faccount');
      await fill();
      confirmByCheck();
      await settle();
      expect(url()).toBe('/app/account');
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/app/account', { replaceUrl: true });
      expect(client.signUps).toEqual([]);
    });

    it("the form's own sign-up still navigates once", async () => {
      const { navigate } = await openRefused('/sign-up?returnTo=%2Fapp%2Faccount');
      await fill();
      await submit();
      client.emitSession({ id: 's1' });
      await settle();
      expect(client.signUps).toHaveLength(1);
      expect(url()).toBe('/app/account');
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/app/account', { replaceUrl: true });
    });

    it.each([
      ['succeeds', null],
      ['is refused', { status: 422, code: 'USER_ALREADY_EXISTS' }],
    ])(
      'a check that confirms while the submit is pending navigates once, and a submit that then %s does not navigate again',
      async (_, signUpError) => {
        const { navigate } = await openRefused('/sign-up?returnTo=%2Fapp%2Faccount');
        await fill();
        client.holdSignUp = true;
        client.nextSignUpError = signUpError;
        await submit();
        expect(submitButton().textContent?.trim()).toBe('Creating account…');
        confirmByCheck();
        await settle();
        expect(url()).toBe('/app/account');
        client.releaseSignUp();
        await settle();
        expect(url()).toBe('/app/account');
        expect(navigate).toHaveBeenCalledExactlyOnceWith('/app/account', { replaceUrl: true });
      },
    );

    it('a check that confirms while the page file loads still goes to returnTo once the page is built', async () => {
      client = new FakeAuthClient();
      let releasePage: () => void = () => undefined;
      const pageFile = new Promise<typeof SignUpPage>(
        (resolve) => (releasePage = () => resolve(SignUpPage)),
      );
      const loadComponent = vi.fn(() => pageFile);
      TestBed.configureTestingModule({
        providers: [
          provideFakeAuthClient(client),
          { provide: CONVEX_CLIENT, useValue: new FakeConvexClient() },
          provideRouter([
            { path: 'sign-up', loadComponent, canActivate: [redirectSignedIn] },
            ...ROUTES.filter((route) => route.path !== 'sign-up'),
          ]),
        ],
      });
      const auth = TestBed.inject(AuthService);
      await expect(auth.isSignedIn()).resolves.toBe(true);
      client.emitError({ status: 503, statusText: 'Service Unavailable' });
      harness = await RouterTestingHarness.create();
      const router = TestBed.inject(Router);
      const opening = router.navigateByUrl('/sign-up?returnTo=%2Fapp%2Faccount');
      await vi.waitFor(() => expect(loadComponent).toHaveBeenCalled());
      confirmByCheck();
      releasePage();
      await opening;
      await settle();
      expect(url()).toBe('/app/account');
    });

    it.each([
      ['is cancelled', (navigate: NavigateSpy) => navigate.mockResolvedValueOnce(false)],
      [
        'fails',
        (navigate: NavigateSpy) =>
          navigate.mockRejectedValueOnce(new Error('Failed to fetch dynamically imported module')),
      ],
    ])(
      'when the navigation a check started %s, the form still goes to returnTo on its own success',
      async (_, failNavigation) => {
        const { navigate } = await openRefused('/sign-up?returnTo=%2Fapp%2Faccount');
        failNavigation(navigate);
        confirmByCheck();
        await settle();
        expect(navigate).toHaveBeenCalledTimes(1);
        await fill();
        await submit();
        await settle();
        expect(navigate).toHaveBeenCalledTimes(2);
        expect(url()).toBe('/app/account');
      },
    );
  });

  describe('the field markup the helm directives draw', () => {
    const describedBy = (id: string, error: boolean) => ({
      'aria-describedby': error ? `${id}-description ${id}-error` : `${id}-description`,
    });

    const form = (errors: {
      name?: boolean;
      email?: boolean;
      password?: boolean;
      adult?: boolean;
    }) => [
      shapeOf('field-group', {}, 'mt-4'),
      fieldShape(!!errors.name),
      shapeOf('field-label', { for: 'name' }),
      inputShape(
        'name',
        { type: 'text', autocomplete: 'name', ...describedBy('name', !!errors.name) },
        !!errors.name,
      ),
      shapeOf('field-description', { id: 'name-description' }),
      ...(errors.name ? [shapeOf('field-error', { id: 'name-error' })] : []),
      fieldShape(!!errors.email),
      shapeOf('field-label', { for: 'email' }),
      inputShape(
        'email',
        {
          type: 'email',
          autocomplete: 'email',
          ...(errors.email ? { 'aria-describedby': 'email-error' } : {}),
        },
        !!errors.email,
      ),
      ...(errors.email ? [shapeOf('field-error', { id: 'email-error' })] : []),
      fieldShape(!!errors.password),
      shapeOf('field-label', { for: 'password' }),
      inputShape(
        'password',
        {
          type: 'password',
          autocomplete: 'new-password',
          ...describedBy('password', !!errors.password),
        },
        !!errors.password,
        'flex-1',
      ),
      shapeOf('field-description', { id: 'password-description' }),
      ...(errors.password ? [shapeOf('field-error', { id: 'password-error' })] : []),
      fieldShape(!!errors.adult, 'horizontal'),
      shapeOf('field-content'),
      shapeOf('field-label', { for: 'adult' }),
      shapeOf('field-description', { id: 'adult-description' }),
      ...(errors.adult ? [shapeOf('field-error', { id: 'adult-error' })] : []),
    ];

    it('draws the same elements, class sets, and attributes when valid', async () => {
      await open();
      expect(formShapes(page)).toEqual(form({}));
    });

    it('marks every field invalid, the 18+ field included, after an empty submit', async () => {
      await open();
      await submit();
      expect(formShapes(page)).toEqual(
        form({ name: true, email: true, password: true, adult: true }),
      );
    });

    it('marks only the Email field when the server says the account exists', async () => {
      await open();
      await fill();
      client.nextSignUpError = { status: 422, code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' };
      await submit();
      expect(formShapes(page)).toEqual(form({ email: true }));
    });

    it('keeps the 18+ checkbox ahead of its content, and the content holds the label, description, and error', async () => {
      await open();
      await submit();
      const field = page.querySelector('[data-slot="field"][data-orientation="horizontal"]')!;
      expect([...field.children].map((child) => child.tagName.toLowerCase())).toEqual([
        'app-checkbox',
        'div',
      ]);
      const content = field.querySelector('[data-slot="field-content"]')!;
      expect([...content.children].map((child) => child.getAttribute('data-slot'))).toEqual([
        'field-label',
        'field-description',
        'field-error',
      ]);
      expect(error('adult')).toBe(MESSAGES.adult);
    });
  });
});
