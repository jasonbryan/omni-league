import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ConvexError } from 'convex/values';
import { CITY_STATE_HINT, ORGANIZATION_MESSAGES } from '../../../convex/lib/organizationInput';
import { slugify } from '../../../convex/lib/slugs';
import { AVAILABILITY_PAUSE_MS } from '../core/forms/slug-availability';
import { FakeAuthClient, provideFakeAuthClient } from '../core/auth/testing/fake-auth-client';
import { CONVEX_CLIENT, ConvexConnection, ConvexOfflineError } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { appRouteTitle } from '../shell/testing/app-route-title';
import { BAR_TITLE_PROVIDER, expectBar } from '../shell/testing/bar-title';
import { buttonVariants } from '../ui/button/hlm-button';
import { expectAlertClasses, expectAlertSlots } from '../ui/testing/alert';
import { expectBareCard } from '../ui/testing/card';
import { fieldShape, formShapes, inputShape, shapeOf } from '../ui/testing/form-shapes';
import { CreateOrganizationPage } from './create-organization-page';
import {
  linesOf,
  overLimit,
  PAST_DUE_PAYMENTS,
  pastDueOf,
  pastDueOfCreator,
  RETRY_AT_TEXT,
} from './testing/limit-refusals';
import { expectPendingSpinner } from '../ui/testing/spinner';

@Component({ template: 'elsewhere' })
class Elsewhere {}

const NAME = 'Coastal Bend Rec Club';
const SLUG = 'coastal-bend-rec-club';
const CREATE = 'organizations:create';

describe('CreateOrganizationPage', () => {
  let convex: FakeConvexClient;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  async function open() {
    convex = new FakeConvexClient();
    TestBed.configureTestingModule({
      providers: [
        provideFakeAuthClient(new FakeAuthClient()),
        { provide: CONVEX_CLIENT, useValue: convex },
        BAR_TITLE_PROVIDER,
        provideRouter([
          {
            path: 'app/organizations/new',
            title: appRouteTitle('organizations/new'),
            component: CreateOrganizationPage,
          },
          { path: 'app', component: Elsewhere },
          { path: 'app/organizations/:slug', component: Elsewhere },
        ]),
      ],
    });
    harness = await RouterTestingHarness.create('/app/organizations/new');
    page = harness.routeNativeElement!;
  }

  const input = (id: string) => page.querySelector<HTMLInputElement>(`#${id}`)!;
  const submitButton = () => page.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const error = (id: string) =>
    page.querySelector(`#${id}-error`)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
  const alert = () => page.querySelector<HTMLElement>('#form-error');
  const status = () => page.querySelector('form > p[role="status"]');
  const address = () =>
    page
      .querySelector('#slug-description app-web-address-preview')
      ?.textContent?.replace(/\s+/g, '')
      .trim();
  const url = () => TestBed.inject(Router).url;
  const flush = async () => {
    await harness.fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await harness.fixture.whenStable();
  };

  async function type(id: string, value: string) {
    const element = input(id);
    element.value = value;
    element.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
  }

  async function submit() {
    submitButton().click();
    await flush();
  }

  it('draws its form in a bare helm card', async () => {
    await open();
    const cards = page.querySelectorAll('[data-slot="card"]');
    expect(cards).toHaveLength(1);
    expectBareCard(cards[0], 'mt-3 overflow-hidden');
  });

  it('carries the directive that keeps a mouse press from losing the click', async () => {
    await open();
    expect(submitButton().hasAttribute('appMousePressKeepsFocus')).toBe(true);
  });

  describe('the form (mockup states 5 and 6, "Create-organization field attributes")', () => {
    beforeEach(() => open());

    it('has the back link, the heading, and a labelled form', () => {
      const back = page.querySelector<HTMLAnchorElement>('main a[href="/app"]');
      expect(back?.textContent?.trim()).toBe('Your organizations');
      expect(page.querySelectorAll('h1')).toHaveLength(1);
      expect(page.querySelector('h1')?.textContent?.trim()).toBe('Create an organization');
      expect(page.querySelector('h1')?.id).toBe('create-heading');
      const form = page.querySelector('form');
      expect(form?.getAttribute('aria-labelledby')).toBe('create-heading');
      expect(form?.hasAttribute('novalidate')).toBe(true);
      expect(page.textContent).toContain('You’ll be its first org admin.');
    });

    it('names the fields Name and Web address, with the attributes of the mockup', () => {
      expect(page.querySelector('label[for="name"]')?.textContent?.trim()).toBe('Name');
      expect(page.querySelector('label[for="slug"]')?.textContent?.trim()).toBe('Web address');
      expect(page.querySelector('label[for="slug"]')?.textContent).not.toContain('URL');
      const name = input('name');
      expect([name.type, name.required, name.getAttribute('autocomplete')]).toEqual([
        'text',
        true,
        'organization',
      ]);
      // No maxlength, so an over-long paste shows the error instead of being cut.
      expect(name.hasAttribute('maxlength')).toBe(false);
      expect(name.getAttribute('aria-describedby')).toBe('name-description');
      expect(page.querySelector('#name-description')?.textContent?.trim()).toBe(
        'Shown on your public page. Up to 100 characters.',
      );
      const slug = input('slug');
      expect([slug.type, slug.required, slug.getAttribute('autocomplete')]).toEqual([
        'text',
        true,
        'off',
      ]);
      expect(slug.getAttribute('spellcheck')).toBe('false');
      expect(slug.getAttribute('autocapitalize')).toBe('none');
      expect(slug.hasAttribute('maxlength')).toBe(false);
      expect(slug.getAttribute('aria-describedby')).toBe('slug-description');
    });

    it('shows the rule and the full public address under Web address, with a placeholder address at first', () => {
      const description = page.querySelector('#slug-description')?.textContent;
      expect(description).toContain(
        '3 to 60 lowercase letters and digits, with single hyphens between them.',
      );
      expect(description).toContain('Your public page will be at');
      expect(address()).toBe(`${location.host}/organizations/your-address`);
    });

    it("draws the buttons with the mockup's unmerged class strings", () => {
      expect([...submitButton().classList].sort()).toEqual(
        `${buttonVariants({ size: 'md' })} mt-6 w-full`.split(' ').sort(),
      );
      expect(submitButton().textContent?.trim()).toBe('Create organization');
      expect(status()?.textContent?.trim()).toBe('');
    });
  });

  describe('Web address follows the name until it is edited', () => {
    beforeEach(() => open());

    it('typing a name sets Slug to slugify(name), and the address follows', async () => {
      await type('name', NAME);
      expect(input('slug').value).toBe(slugify(NAME));
      expect(input('slug').value).toBe(SLUG);
      expect(address()).toBe(`${location.host}/organizations/${SLUG}`);
      await type('name', 'Café Ñandú!');
      expect(input('slug').value).toBe('cafe-nandu');
      expect(address()).toBe(`${location.host}/organizations/cafe-nandu`);
    });

    it('emptying the name empties Web address, and the address shows the placeholder', async () => {
      await type('name', NAME);
      await type('name', '   ');
      expect(input('slug').value).toBe('');
      expect(address()).toBe(`${location.host}/organizations/your-address`);
    });

    it('once the user edits Web address, the name no longer changes it', async () => {
      await type('name', NAME);
      await type('slug', 'my-own-slug');
      await type('name', 'Another Name Entirely');
      expect(input('slug').value).toBe('my-own-slug');
      expect(address()).toBe(`${location.host}/organizations/my-own-slug`);
      await type('slug', '');
      await type('name', 'Third Name');
      expect(input('slug').value).toBe('');
    });

    it('the address follows the slug as typed, even when it is not valid', async () => {
      await type('slug', 'Bad Slug');
      expect(address()).toBe(`${location.host}/organizations/BadSlug`);
    });
  });

  describe('client-side errors (mockup states 7, 8, and 9)', () => {
    beforeEach(() => open());

    it('submitted empty: both errors, aria-invalid and aria-describedby, focus on Name, nothing sent', async () => {
      await submit();
      expect(error('name')).toBe(ORGANIZATION_MESSAGES.nameEmpty);
      expect(error('slug')).toBe(ORGANIZATION_MESSAGES.slugEmpty);
      for (const id of ['name', 'slug']) {
        expect(input(id).getAttribute('aria-invalid'), id).toBe('true');
        expect(page.querySelector(`#${id}-error`)?.getAttribute('role')).toBe('alert');
      }
      expect(input('name').getAttribute('aria-describedby')).toBe('name-description name-error');
      expect(input('slug').getAttribute('aria-describedby')).toBe('slug-error slug-description');
      expect(document.activeElement).toBe(input('name'));
      expect(convex.calls).toEqual([]);
    });

    it('a whitespace-only name counts as empty', async () => {
      await type('name', '    ');
      await type('slug', 'valid-slug');
      await submit();
      expect(error('name')).toBe('Enter your organization’s name.');
      expect(error('slug')).toBeNull();
      expect(convex.calls).toEqual([]);
    });

    it('Name valid and Web address empty: its message, focus on Web address', async () => {
      await type('name', NAME);
      await type('slug', '');
      await submit();
      expect(error('name')).toBeNull();
      expect(error('slug')).toBe('Enter a web address for your public page.');
      expect(document.activeElement).toBe(input('slug'));
    });

    it('a 108-character name and the slug Coastal-Bend: the count and the format message', async () => {
      await type('name', 'n'.repeat(108));
      await type('slug', 'Coastal-Bend');
      await submit();
      expect(error('name')).toBe('Use 100 characters or fewer. This name has 108.');
      expect(error('slug')).toBe(ORGANIZATION_MESSAGES.slugInvalid);
      expect(error('slug')).toBe(
        'Use 3 to 60 lowercase letters and digits, with single hyphens between them. Some web addresses, like new, are reserved.',
      );
      expect(document.activeElement).toBe(input('name'));
      expect(convex.calls).toEqual([]);
    });

    it('the format message prints the reserved slug new in bold, as mockup states 8 and 9 do', async () => {
      await type('name', NAME);
      await type('slug', 'new');
      await submit();
      const bold = page.querySelectorAll('#slug-error strong');
      expect(bold).toHaveLength(1);
      expect(bold[0]?.textContent).toBe('new');
      expect(bold[0]?.className).toBe('font-semibold');
      expect(error('slug')).toBe(ORGANIZATION_MESSAGES.slugInvalid);
    });

    it('a server-sent format message prints new in bold too', async () => {
      await type('name', NAME);
      await submit();
      convex.calls[0]?.reject(
        new ConvexError({
          field: 'slug',
          code: 'slugInvalid',
          message: ORGANIZATION_MESSAGES.slugInvalid,
        }),
      );
      await flush();
      expect(page.querySelector('#slug-error strong')?.textContent).toBe('new');
    });

    it.each(['ab', 'Bad-Slug', 'a--b', '-ab', 'new', 'gulf-coast-sport-social', 'a'.repeat(61)])(
      'the slug %s gets the format message',
      async (slug) => {
        await type('name', NAME);
        await type('slug', slug);
        await submit();
        expect(error('slug')).toBe(ORGANIZATION_MESSAGES.slugInvalid);
        expect(convex.calls).toEqual([]);
      },
    );

    it('an error clears once its field is valid, and is not shown again while typing', async () => {
      await submit();
      await type('name', NAME);
      expect(error('name')).toBeNull();
      expect(input('name').hasAttribute('aria-invalid')).toBe(false);
      expect(input('name').getAttribute('aria-describedby')).toBe('name-description');
      await type('name', '');
      expect(error('name')).toBeNull();
    });
  });

  describe('checking a field when the user leaves it', () => {
    beforeEach(() => open());

    async function leave(id: string) {
      input(id).dispatchEvent(new Event('blur'));
      await harness.fixture.whenStable();
    }

    it('shows the error with aria-invalid and aria-describedby once a changed field is left', async () => {
      await type('slug', 'Coastal-Bend');
      await leave('slug');
      expect(error('slug')).toBe(ORGANIZATION_MESSAGES.slugInvalid);
      expect(input('slug').getAttribute('aria-invalid')).toBe('true');
      expect(input('slug').getAttribute('aria-describedby')).toBe('slug-error slug-description');

      await type('name', 'n'.repeat(108));
      await leave('name');
      expect(error('name')).toBe('Use 100 characters or fewer. This name has 108.');
      expect(input('name').getAttribute('aria-describedby')).toBe('name-description name-error');
    });

    it('shows nothing while the user types an invalid partial value', async () => {
      await type('slug', 'Coastal-Bend');
      expect(error('slug')).toBeNull();
      expect(input('slug').hasAttribute('aria-invalid')).toBe(false);
    });

    it('shows nothing when focus passes through a field that was never changed; a submit still shows it', async () => {
      await leave('name');
      await leave('slug');
      expect(error('name')).toBeNull();
      expect(error('slug')).toBeNull();
      await submit();
      expect(error('name')).toBe(ORGANIZATION_MESSAGES.nameEmpty);
      expect(error('slug')).toBe(ORGANIZATION_MESSAGES.slugEmpty);
    });

    it('clears the error on the keystroke that makes the value valid, with the typed text kept', async () => {
      await type('slug', 'Coastal-Bend');
      await leave('slug');
      await type('slug', SLUG);
      expect(error('slug')).toBeNull();
      expect(input('slug').hasAttribute('aria-invalid')).toBe(false);
      expect(input('slug').value).toBe(SLUG);
    });

    it('checks a slug that followed the name when Slug is left', async () => {
      await type('name', 'ab');
      expect(input('slug').value).toBe('ab');
      expect(error('slug')).toBeNull();
      await leave('slug');
      expect(error('slug')).toBe(ORGANIZATION_MESSAGES.slugInvalid);
    });

    it('a server refusal about a field shows under it until the field changes', async () => {
      await type('name', NAME);
      await submit();
      convex.calls[0]?.reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: ORGANIZATION_MESSAGES.slugTaken(SLUG),
        }),
      );
      await flush();
      expect(error('slug')).toBe(`${SLUG} is already taken. Choose another web address.`);
      await leave('slug');
      expect(error('slug')).toBe(`${SLUG} is already taken. Choose another web address.`);
      await type('slug', 'another-slug');
      expect(error('slug')).toBeNull();
    });
  });

  describe('submitting (mockup state 11)', () => {
    beforeEach(() => open());

    it('sends the trimmed name and the slug, and lands on the admin Overview', async () => {
      await type('name', `  ${NAME} `);
      await submit();
      expect(convex.calls.map((c) => [c.kind, c.name, c.args])).toEqual([
        ['mutation', CREATE, { name: NAME, slug: SLUG }],
      ]);
      convex.calls[0]?.resolve({ slug: SLUG });
      await flush();
      expect(url()).toBe(`/app/organizations/${SLUG}`);
    });

    it('replaces the create form in the history, so Back skips it', async () => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
      await type('name', NAME);
      await submit();
      convex.calls[0]?.resolve({ slug: SLUG });
      await flush();
      expect(navigate).toHaveBeenCalledExactlyOnceWith(`/app/organizations/${SLUG}`, {
        replaceUrl: true,
      });
    });

    it('sends a slug edited by hand, as typed', async () => {
      await type('name', NAME);
      await type('slug', 'abc');
      await submit();
      expect(convex.calls[0]?.args).toEqual({ name: NAME, slug: 'abc' });
    });

    it('while in flight: "Creating organization…", aria-disabled, a polite status, and a second press sends nothing', async () => {
      await type('name', NAME);
      await submit();
      expect(submitButton().textContent?.trim()).toBe('Creating organization…');
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
      expect(submitButton().disabled).toBe(false);
      expectPendingSpinner(submitButton());
      expect(status()?.textContent?.trim()).toBe('Creating the organization.');
      expect(status()?.getAttribute('role')).toBe('status');
      await submit();
      expect(convex.calls).toHaveLength(1);
      expect(input('name').value).toBe(NAME);
    });

    it('after a failure the button is back to "Create organization", not aria-disabled', async () => {
      await type('name', NAME);
      await submit();
      convex.calls[0]?.reject(new Error('boom'));
      await flush();
      expect(submitButton().textContent?.trim()).toBe('Create organization');
      expect(submitButton().hasAttribute('aria-disabled')).toBe(false);
      expect(status()?.textContent?.trim()).toBe('');
    });
  });

  describe('server answers (mockup states 10 and 12)', () => {
    beforeEach(() => open());

    it('address taken: the approved message repeats the address, focus on Web address, values kept; cleared by editing', async () => {
      await type('name', NAME);
      await submit();
      convex.calls[0]?.reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: ORGANIZATION_MESSAGES.slugTaken(SLUG),
        }),
      );
      await flush();
      expect(error('slug')).toBe(`${SLUG} is already taken. Choose another web address.`);
      expect(page.querySelector('#slug-error strong')?.textContent).toBe(SLUG);
      expect(input('slug').getAttribute('aria-invalid')).toBe('true');
      expect(input('slug').getAttribute('aria-describedby')).toBe('slug-error slug-description');
      expect(document.activeElement).toBe(input('slug'));
      expect(input('slug').value).toBe(SLUG);
      expect(input('name').value).toBe(NAME);
      expect(url()).toBe('/app/organizations/new');
      expect(alert()).toBeNull();
      await type('slug', `${SLUG}-2`);
      expect(error('slug')).toBeNull();
    });

    it('the server refusing a field the client let through shows its message on that field', async () => {
      await type('name', NAME);
      await submit();
      convex.calls[0]?.reject(
        new ConvexError({
          field: 'slug',
          code: 'slugInvalid',
          message: ORGANIZATION_MESSAGES.slugInvalid,
        }),
      );
      await flush();
      expect(error('slug')).toBe(ORGANIZATION_MESSAGES.slugInvalid);
      expect(document.activeElement).toBe(input('slug'));
      await submit();
      convex.calls[1]?.reject(
        new ConvexError({
          field: 'name',
          code: 'nameEmpty',
          message: ORGANIZATION_MESSAGES.nameEmpty,
        }),
      );
      await flush();
      expect(error('name')).toBe(ORGANIZATION_MESSAGES.nameEmpty);
      expect(document.activeElement).toBe(input('name'));
    });

    it.each([
      ['a network failure', new Error('Connection lost')],
      ['a ConvexError that is not about a field', new ConvexError('Sign in required')],
      ['a ConvexError with other data', new ConvexError({ field: 'other', message: 'x' })],
    ])('%s: the form alert takes focus, values stay', async (_name, failure) => {
      await type('name', NAME);
      await submit();
      convex.calls[0]?.reject(failure);
      await flush();
      const box = alert();
      expect(box?.getAttribute('role')).toBe('alert');
      expect(box?.getAttribute('tabindex')).toBe('-1');
      expect(box?.querySelector('[data-slot="alert-title"]')?.textContent?.trim()).toBe(
        'The organization could not be created.',
      );
      expect(box?.querySelector('[data-slot="alert-description"]')?.textContent?.trim()).toBe(
        'Check your connection and try again.',
      );
      expect(document.activeElement).toBe(box);
      expect(input('name').value).toBe(NAME);
      expect(input('slug').value).toBe(SLUG);
      expect(box?.textContent).not.toContain('Connection lost');
      await submit();
      expect(alert()).toBeNull();
    });
  });

  describe('refused over a limit or a past-due bill', () => {
    beforeEach(() => open());

    const box = () => page.querySelector<HTMLElement>('form [role="alert"]');

    async function refuse(failure: Error) {
      await type('name', NAME);
      await type('cityState', 'Austin, TX');
      await type('slug', 'my-own-slug');
      await submit();
      convex.calls[0]?.reject(failure);
      await flush();
    }

    it.each([
      {
        refusal: 'the limit',
        failure: overLimit('organization_limit'),
        shows: [
          'You can create 3 organizations in 30 days.',
          `You can create another on ${RETRY_AT_TEXT}.`,
        ],
      },
      {
        refusal: 'a past-due bill they can pay',
        failure: pastDueOf(),
        shows: [
          'Rockport Sand Volleyball has a past-due platform bill.',
          'Pay it before creating another organization.',
          `View and pay -> ${PAST_DUE_PAYMENTS}`,
        ],
      },
      {
        refusal: 'a past-due bill of an organization they only created',
        failure: pastDueOfCreator(),
        shows: [
          'An organization you created has a past-due platform bill.',
          'Ask its org admin to pay it.',
        ],
      },
    ])('$refusal: the alert takes focus and every field keeps its value', async (row) => {
      await refuse(row.failure);
      expect(linesOf(box())).toEqual(row.shows);
      expectAlertClasses(box(), 'destructive');
      expect(document.activeElement).toBe(box());
      expect(['name', 'cityState', 'slug'].map((id) => input(id).value)).toEqual([
        NAME,
        'Austin, TX',
        'my-own-slug',
      ]);
      expect(submitButton().hasAttribute('aria-disabled')).toBe(false);
      expect(url()).toBe('/app/organizations/new');
    });

    it('goes at the next press, which asks again and can be let through', async () => {
      await refuse(pastDueOf());
      await submit();
      expect(box()).toBeNull();
      expect(convex.calls).toHaveLength(2);
      convex.calls[1]?.resolve({ slug: 'my-own-slug' });
      await flush();
      expect(url()).toBe('/app/organizations/my-own-slug');
    });

    it('gives way to another failure', async () => {
      await refuse(pastDueOf());
      await submit();
      convex.calls[1]?.reject(new Error('boom'));
      await flush();
      expect(page.querySelectorAll('form [role="alert"]')).toHaveLength(1);
      expect(alert()?.textContent).toContain('The organization could not be created.');
      expect(document.activeElement).toBe(alert());
    });
  });

  describe('the optional City, state', () => {
    beforeEach(() => open());

    const CITY_MESSAGE = 'Use 2 to 60 characters, such as Corpus Christi, TX.';

    async function leave(id: string) {
      input(id).dispatchEvent(new Event('blur'));
      await harness.fixture.whenStable();
    }

    it('comes after Name and before Slug, optional, with the hint', () => {
      const ids = [...page.querySelectorAll<HTMLInputElement>('form input')].map((i) => i.id);
      expect(ids).toEqual(['name', 'cityState', 'slug']);
      expect(page.querySelector('label[for="cityState"]')?.textContent?.trim()).toBe('City, state');
      expect(input('cityState').required).toBe(false);
      expect(input('cityState').getAttribute('aria-describedby')).toBe('cityState-description');
      expect(page.querySelector('#cityState-description')?.textContent?.trim()).toBe(
        CITY_STATE_HINT,
      );
    });

    it('shows the error under the field when it is left with 1 or 61 characters, and clears it once valid', async () => {
      await type('cityState', 'X');
      expect(error('cityState')).toBeNull();
      await leave('cityState');
      expect(error('cityState')).toBe(CITY_MESSAGE);
      expect(input('cityState').getAttribute('aria-invalid')).toBe('true');
      expect(input('cityState').getAttribute('aria-describedby')).toBe(
        'cityState-description cityState-error',
      );
      await type('cityState', 'Austin, TX');
      expect(error('cityState')).toBeNull();
      await type('cityState', 'c'.repeat(61));
      await leave('cityState');
      expect(error('cityState')).toBe(CITY_MESSAGE);
    });

    it('a blank field is never an error', async () => {
      await type('cityState', '   ');
      await leave('cityState');
      expect(error('cityState')).toBeNull();
      await type('name', NAME);
      await submit();
      expect(convex.calls).toHaveLength(1);
    });

    it('a submit with an invalid value sends nothing and focuses it when Name is fine', async () => {
      await type('name', NAME);
      await type('cityState', 'X');
      await submit();
      expect(error('cityState')).toBe(CITY_MESSAGE);
      expect(document.activeElement).toBe(input('cityState'));
      expect(convex.calls).toEqual([]);
    });

    it('sends it trimmed and collapsed, and leaves it out when blank', async () => {
      await type('name', NAME);
      await type('cityState', '  Corpus   Christi, TX ');
      await submit();
      expect(convex.calls[0]?.args).toEqual({
        name: NAME,
        slug: SLUG,
        cityState: 'Corpus Christi, TX',
      });
    });

    it('shows a server refusal under the field and keeps the input', async () => {
      await type('name', NAME);
      await type('cityState', 'Austin, TX');
      await submit();
      convex.calls[0]?.reject(
        new ConvexError({ field: 'cityState', code: 'cityStateInvalid', message: CITY_MESSAGE }),
      );
      await flush();
      expect(error('cityState')).toBe(CITY_MESSAGE);
      expect(document.activeElement).toBe(input('cityState'));
      expect(input('cityState').value).toBe('Austin, TX');
      await type('cityState', 'Austin, Texas');
      expect(error('cityState')).toBeNull();
    });
  });

  describe('offline', () => {
    beforeEach(() => open());
    afterEach(() => vi.restoreAllMocks());

    const stubOnLine = (value: boolean) =>
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(value);

    const goOffline = async () => {
      stubOnLine(false);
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
      expect(submitButton().textContent?.trim()).toBe('Create organization');
      submitButton().focus();
      expect(document.activeElement).toBe(submitButton());
    });

    it('pressing it shows the offline alert with focus, sends nothing, and keeps the values', async () => {
      await type('name', NAME);
      await goOffline();
      await submit();
      expect(convex.calls).toEqual([]);
      const box = alert();
      expect(box?.querySelector('[data-slot="alert-title"]')?.textContent?.trim()).toBe(
        "You're offline. Nothing was sent.",
      );
      expect(box?.querySelector('[data-slot="alert-description"]')?.textContent?.trim()).toBe(
        "Your details are still here. Try again when you're connected.",
      );
      expectAlertSlots(box);
      expectAlertClasses(box, 'destructive', 'mb-5');
      expect(box?.getAttribute('role')).toBe('alert');
      expect(box?.getAttribute('tabindex')).toBe('-1');
      expect(document.activeElement).toBe(box);
      expect(input('name').value).toBe(NAME);
      expect(input('slug').value).toBe(SLUG);
      expect(status()?.textContent?.trim()).toBe('');
    });

    it('a change refused by the adapter before the note appears shows the same alert', async () => {
      await type('name', NAME);
      // The socket is down, but the 5-second signal has not turned `online` false yet.
      convex.setConnected(false);
      vi.useFakeTimers();
      try {
        submitButton().click();
        await vi.advanceTimersByTimeAsync(3_100);
      } finally {
        vi.useRealTimers();
      }
      await flush();
      expect(convex.calls).toEqual([]);
      expect(alert()?.querySelector('[data-slot="alert-title"]')?.textContent?.trim()).toBe(
        "You're offline. Nothing was sent.",
      );
      expect(document.activeElement).toBe(alert());
      expect(submitButton().hasAttribute('aria-disabled')).toBe(false);
    });

    it('a press while the site answered and the socket is down shows the unreachable title', async () => {
      await type('name', NAME);
      convex.setConnected(false);
      TestBed.inject(ConvexConnection).markSiteReached();
      vi.useFakeTimers();
      try {
        submitButton().click();
        await vi.advanceTimersByTimeAsync(3_100);
      } finally {
        vi.useRealTimers();
      }
      await flush();
      expect(convex.calls).toEqual([]);
      expect(alert()?.querySelector('[data-slot="alert-title"]')?.textContent?.trim()).toBe(
        "Can't reach Omni League right now. Nothing was sent.",
      );
    });

    it('validation comes first: an empty form offline shows the field errors, not the alert', async () => {
      await goOffline();
      await submit();
      expect(error('name')).toBe(ORGANIZATION_MESSAGES.nameEmpty);
      expect(alert()).toBeNull();
    });
  });
  describe('Web address availability', () => {
    const IS_AVAILABLE = 'organizations:isSlugAvailable';

    beforeEach(() => open());

    const asked = () => convex.subscriptions.filter((s) => s.name === IS_AVAILABLE);
    const latest = () => asked().at(-1)!;
    const availability = () => page.querySelector('#slug-availability');
    const stable = () => harness.fixture.whenStable();

    async function typeValue(id: string, value: string) {
      const element = input(id);
      element.value = value;
      element.dispatchEvent(new Event('input'));
      await stable();
    }

    async function pause() {
      await new Promise((resolve) => setTimeout(resolve, AVAILABILITY_PAUSE_MS + 50));
      await stable();
    }

    it('keeps a polite status region in the page that stays empty until there is an answer', async () => {
      expect(availability()?.getAttribute('role')).toBe('status');
      expect(availability()?.textContent?.trim()).toBe('');
      await typeValue('slug', 'coastal-bend');
      await pause();
      expect(availability()?.textContent?.trim()).toBe('');
    });

    it('says Available after the pause once the address is free', async () => {
      await typeValue('slug', 'coastal-bend');
      expect(asked()).toHaveLength(0);
      await pause();
      expect(latest().args).toEqual({ slug: 'coastal-bend' });
      latest().emit(true);
      await stable();
      expect(availability()?.textContent?.trim()).toBe('Available');
      expect(error('slug')).toBeNull();
      expect(input('slug').getAttribute('aria-invalid')).toBeNull();
    });

    it('says the address is taken, with the address in bold, after the pause and without a submit', async () => {
      await typeValue('slug', 'coastal-bend');
      await pause();
      latest().emit(false);
      await stable();
      expect(error('slug')).toBe('coastal-bend is already taken. Choose another web address.');
      expect(page.querySelector('#slug-error strong')?.textContent).toBe('coastal-bend');
      expect(page.querySelector('#slug-error')?.getAttribute('role')).toBe('alert');
      expect(input('slug').getAttribute('aria-invalid')).toBe('true');
      expect(input('slug').getAttribute('aria-describedby')).toBe('slug-error slug-description');
      expect(availability()?.textContent?.trim()).toBe('');
      expect(convex.calls).toEqual([]);
    });

    it('asks at once when the user leaves the field', async () => {
      await typeValue('slug', 'coastal-bend');
      input('slug').dispatchEvent(new Event('blur'));
      await stable();
      expect(asked()).toHaveLength(1);
    });

    it('checks the address derived from the name before the user touches the field', async () => {
      await typeValue('name', NAME);
      expect(asked()).toHaveLength(0);
      await pause();
      expect(latest().args).toEqual({ slug: SLUG });
      latest().emit(false);
      await stable();
      expect(error('slug')).toBe(`${SLUG} is already taken. Choose another web address.`);
    });

    it('sends no query for an address that fails the format rule, and shows its message only after the field is left', async () => {
      await typeValue('slug', 'Bad-Address');
      await pause();
      expect(error('slug')).toBeNull();
      input('slug').dispatchEvent(new Event('blur'));
      await stable();
      expect(error('slug')).toBe(ORGANIZATION_MESSAGES.slugInvalid);
      await typeValue('slug', 'new');
      await pause();
      expect(asked()).toHaveLength(0);
    });

    it('never shows an answer for an address the field no longer holds', async () => {
      await typeValue('slug', 'abc');
      await pause();
      const first = latest();
      await typeValue('slug', 'abcd');
      first.emit(false);
      await stable();
      expect(error('slug')).toBeNull();
      await pause();
      latest().emit(true);
      first.emit(false);
      await stable();
      expect(error('slug')).toBeNull();
      expect(availability()?.textContent?.trim()).toBe('Available');
    });

    it('keeps the status line from one typed value to the next while no error is shown', async () => {
      const classes = () => availability()?.className;
      const before = classes();
      for (const value of ['abc', 'abc-', 'abc-d']) {
        await typeValue('slug', value);
        expect(classes(), value).toBe(before);
      }
      await typeValue('name', 'Ab');
      expect(classes()).toBe(before);
      await typeValue('name', 'Abc');
      expect(classes()).toBe(before);
    });

    async function pressWith(answer: boolean | null) {
      await typeValue('name', NAME);
      await pause();
      if (answer !== null) {
        latest().emit(answer);
        await stable();
      }
      submitButton().click();
      await flush();
      expect(convex.calls).toHaveLength(1);
    }

    function holdNavigation() {
      let finish!: () => void;
      const held = new Promise<boolean>((resolve) => {
        finish = () => resolve(true);
      });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockReturnValue(held);
      return { finish, navigate };
    }

    it('shows no taken error while the create is in flight when no answer was in at the press', async () => {
      await pressWith(null);
      latest().emit(false);
      await stable();
      expect(page.querySelector('#slug-error')).toBeNull();
      expect(input('slug').getAttribute('aria-invalid')).toBeNull();
    });

    it('keeps the taken message, the same element with the same text, through the flight and the refusal', async () => {
      await typeValue('name', NAME);
      await pause();
      latest().emit(false);
      await stable();
      const shown = page.querySelector('#slug-error');
      const message = `${SLUG} is already taken. Choose another web address.`;
      expect(error('slug')).toBe(message);
      submitButton().click();
      await flush();
      expect(convex.calls).toHaveLength(1);
      expect(page.querySelector('#slug-error')).toBe(shown);
      expect(error('slug')).toBe(message);
      convex.calls[0]?.reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: ORGANIZATION_MESSAGES.slugTaken(SLUG),
        }),
      );
      await flush();
      expect(page.querySelector('#slug-error')).toBe(shown);
      expect(error('slug')).toBe(message);
    });

    it('keeps Available through the flight', async () => {
      await pressWith(true);
      expect(availability()?.textContent?.trim()).toBe('Available');
    });

    it('ignores an answer that turns taken in flight, until the navigation settles', async () => {
      const { finish, navigate } = holdNavigation();
      await pressWith(true);
      latest().emit(false);
      await stable();
      expect(page.querySelector('#slug-error')).toBeNull();
      expect(availability()?.textContent?.trim()).toBe('Available');
      convex.calls[0]?.resolve({ slug: SLUG });
      await flush();
      expect(navigate).toHaveBeenCalledTimes(1);
      latest().emit(false);
      await stable();
      expect(page.querySelector('#slug-error')).toBeNull();
      finish();
      await flush();
    });

    it('ends the hold and the pending state when the navigation fails', async () => {
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockRejectedValue(new Error('chunk'));
      await typeValue('name', NAME);
      await pause();
      latest().emit(true);
      await stable();
      const component = harness.routeDebugElement!.componentInstance as {
        submit(event: Event): Promise<void>;
      };
      const sent = component.submit(new Event('submit'));
      await flush();
      latest().emit(false);
      await stable();
      expect(page.querySelector('#slug-error')).toBeNull();
      convex.calls[0]?.resolve({ slug: SLUG });
      await expect(sent).rejects.toThrow('chunk');
      await stable();
      expect(submitButton().getAttribute('aria-disabled')).toBeNull();
      expect(error('slug')).toBe(`${SLUG} is already taken. Choose another web address.`);
    });

    it('shows the live answer again once the create is refused as offline', async () => {
      await pressWith(true);
      latest().emit(false);
      await stable();
      expect(page.querySelector('#slug-error')).toBeNull();
      convex.calls[0]?.reject(new ConvexOfflineError());
      await flush();
      expect(error('slug')).toBe(`${SLUG} is already taken. Choose another web address.`);
    });

    it('shows the live answer again once a refusal other than the address ends the hold', async () => {
      await pressWith(true);
      latest().emit(false);
      await stable();
      expect(page.querySelector('#slug-error')).toBeNull();
      convex.calls[0]?.reject(
        new ConvexError({
          field: 'name',
          code: 'nameEmpty',
          message: ORGANIZATION_MESSAGES.nameEmpty,
        }),
      );
      await flush();
      expect(error('slug')).toBe(`${SLUG} is already taken. Choose another web address.`);
    });

    it('does not use the word slug in any message on the field', async () => {
      const messages: string[] = [];
      await submit();
      messages.push(error('slug')!);
      await typeValue('slug', 'Bad-Address');
      input('slug').dispatchEvent(new Event('blur'));
      await stable();
      messages.push(error('slug')!);
      await typeValue('slug', 'coastal-bend');
      await pause();
      latest().emit(false);
      await stable();
      messages.push(error('slug')!);
      for (const message of messages) expect(message).not.toMatch(/slug/i);
      expect(messages).toHaveLength(3);
    });

    it('does not block the submit while the answer is pending or failed', async () => {
      await typeValue('name', NAME);
      await pause();
      submitButton().click();
      await stable();
      expect(convex.calls).toHaveLength(1);
      expect(convex.calls[0]?.name).toBe(CREATE);
    });

    it('shows no error and still submits when the check failed', async () => {
      await typeValue('name', NAME);
      await pause();
      latest().fail(new Error('Not reachable'));
      await stable();
      expect(error('slug')).toBeNull();
      expect(availability()?.textContent?.trim()).toBe('');
      submitButton().click();
      await stable();
      expect(convex.calls).toHaveLength(1);
    });

    it('still refuses a taken address on submit when no answer came, with the same message', async () => {
      await typeValue('name', NAME);
      await submit();
      convex.calls[0]?.reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: ORGANIZATION_MESSAGES.slugTaken(SLUG),
        }),
      );
      await flush();
      expect(error('slug')).toBe(`${SLUG} is already taken. Choose another web address.`);
    });
  });

  describe('the field markup the helm directives draw', () => {
    const describedBy = (id: string, error: boolean) => ({
      'aria-describedby': error ? `${id}-description ${id}-error` : `${id}-description`,
    });
    const slugDescribedBy = (error: boolean) => ({
      'aria-describedby': error ? 'slug-error slug-description' : 'slug-description',
    });

    const form = (errors: { name?: boolean; cityState?: boolean; slug?: boolean }) => [
      shapeOf('field-group'),
      fieldShape(!!errors.name),
      shapeOf('field-label', { for: 'name' }),
      inputShape(
        'name',
        { type: 'text', autocomplete: 'organization', ...describedBy('name', !!errors.name) },
        !!errors.name,
      ),
      shapeOf('field-description', { id: 'name-description' }),
      ...(errors.name ? [shapeOf('field-error', { id: 'name-error' })] : []),
      fieldShape(!!errors.cityState),
      shapeOf('field-label', { for: 'cityState' }),
      inputShape(
        'cityState',
        { type: 'text', autocomplete: 'off', ...describedBy('cityState', !!errors.cityState) },
        !!errors.cityState,
      ),
      shapeOf('field-description', { id: 'cityState-description' }),
      ...(errors.cityState ? [shapeOf('field-error', { id: 'cityState-error' })] : []),
      fieldShape(!!errors.slug, 'vertical', 'relative'),
      shapeOf('field-label', { for: 'slug' }),
      inputShape(
        'slug',
        { type: 'text', autocomplete: 'off', ...slugDescribedBy(!!errors.slug) },
        !!errors.slug,
      ),
      ...(errors.slug ? [shapeOf('field-error', { id: 'slug-error' })] : []),
      shapeOf('field-description', { id: 'slug-description' }),
    ];

    it('draws the same elements, class sets, and attributes when valid', async () => {
      await open();
      expect(formShapes(page)).toEqual(form({}));
    });

    it('marks the empty fields invalid and ties each error to its input after a submit', async () => {
      await open();
      await submit();
      expect(formShapes(page)).toEqual(form({ name: true, slug: true }));
    });

    it('marks only Web address when the server says the address is taken', async () => {
      await open();
      await type('name', NAME);
      await submit();
      convex.calls[0]?.reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: ORGANIZATION_MESSAGES.slugTaken(SLUG),
        }),
      );
      await flush();
      expect(formShapes(page)).toEqual(form({ slug: true }));
    });

    it('keeps the Web address children in the order label, input, status, error, description', async () => {
      await open();
      await submit();
      const field = page.querySelector('#slug')!.closest('[data-slot="field"]')!;
      expect(
        [...field.children].map(
          (child) => child.getAttribute('data-slot') ?? child.tagName.toLowerCase(),
        ),
      ).toEqual(['field-label', 'input', 'field-status', 'field-error', 'field-description']);
      expect(
        field.querySelector('[data-slot="field-description"] app-web-address-preview'),
      ).not.toBeNull();
      expect(field.querySelector('#slug-availability')?.getAttribute('role')).toBe('status');
    });
  });

  it('names the page in the slim bar from its route title, as the tab title does', async () => {
    await open();
    expectBar(page, 'Create an organization');
  });
});
