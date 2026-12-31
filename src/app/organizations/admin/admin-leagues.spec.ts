import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { ConvexError } from 'convex/values';
import { LEAGUE_MESSAGES, MAX_LEAGUE_NAME_LENGTH } from '../../../../convex/lib/leagueInput';
import { ConvexOfflineError } from '../../core/data/convex';
import { AVAILABILITY_PAUSE_MS } from '../../core/forms/slug-availability';
import { AdminArea } from './admin-area';
import { AdminLeagues } from './admin-leagues';
import { PRIMARY_BUTTON } from './button-classes';
import { expectBar } from '../../shell/testing/bar-title';
import { expectBareCards } from '../../ui/testing/card';
import { expectSkeletonBoxes } from '../../ui/testing/skeleton-boxes';
import { STICKY_FOOTER_CLEARANCE } from './sticky-footer';
import {
  adminRoutes,
  COASTAL,
  COASTAL_LOCATIONS,
  GET_ADMIN_CONTEXT,
  LIST_FOR_ADMIN,
  openAdmin,
  text,
  expectPageAndShellSubscriptions,
} from './testing/admin-harness';
import { stubSelectBrowserApis } from '../../ui/testing/select-browser-apis';
import { expectStickyFooterWithFocusFix } from './testing/sticky-footer-check';
import { ERROR_CLASSES } from '../../ui/testing/field-class-literals';
import { fieldShape, formShapes, inputShape, shapeOf } from '../../ui/testing/form-shapes';
import { expectBadgeSize } from '../../ui/testing/badge';
import { expectPendingSpinner } from '../../ui/testing/spinner';
import { describeCreatePanel } from './testing/create-panel-tab';
import { describeOfflineTab, loadingStatus } from './testing/offline-tab';
import { errorsAfterLeaving } from './testing/errors-after-leaving';

const ROUTES = adminRoutes(AdminArea, [{ path: 'leagues', component: AdminLeagues }]);
const URL = `/app/organizations/${COASTAL.slug}/leagues`;
const LIST_LEAGUES = 'leagues:listForAdmin';
const CREATE = 'leagues:create';
const tokens = (value: string) => value.split(' ').sort();

const LEAGUES = [
  {
    leagueId: 'lg_7v7',
    name: 'Coed 7v7 Rec',
    slug: 'coed-7v7-rec',
    sportName: 'Soccer',
    sport: 'soccer',
    status: 'published',
    locationNames: ['Redfish Flats Fields'],
    locations: [{ locationId: 'loc_redfish', name: 'Redfish Flats Fields' }],
    seasonDates: [],
  },
  {
    leagueId: 'lg_4s',
    name: 'Sunday Reverse Coed 4s',
    slug: 'sunday-reverse-coed-4s',
    sportName: 'Beach volleyball',
    sport: 'beachVolleyball',
    status: 'draft',
    locationNames: ['Pelican Shoals Sand Courts'],
    locations: [{ locationId: 'loc_pelican', name: 'Pelican Shoals Sand Courts' }],
    seasonDates: [],
  },
  {
    leagueId: 'lg_slow',
    name: 'Wednesday Coed Slow-Pitch',
    slug: 'wednesday-coed-slow-pitch',
    sportName: 'Softball',
    sport: 'softball',
    status: 'draft',
    locationNames: ['Tern Point Softball Complex', 'Redfish Flats Fields'],
    locations: [
      { locationId: 'loc_tern', name: 'Tern Point Softball Complex' },
      { locationId: 'loc_redfish', name: 'Redfish Flats Fields' },
    ],
    seasonDates: [],
  },
];

describe('AdminLeagues', () => {
  stubSelectBrowserApis();

  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  async function open(
    leagues?: unknown[],
    locations: unknown[] | null = COASTAL_LOCATIONS,
    url = URL,
  ) {
    o = await openAdmin(ROUTES, url);
    page = o.page;
    o.acceptToken();
    o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
    await o.flush();
    if (leagues) o.subscription(LIST_LEAGUES)!.emit(leagues);
    if (locations) o.subscription(LIST_FOR_ADMIN)!.emit(locations);
    await o.flush();
  }

  const createButton = () =>
    [...document.querySelectorAll<HTMLButtonElement>('main button')].find(
      (button) => text(button) === 'Create a league',
    )!;

  async function openForm(...args: Parameters<typeof open>) {
    await open(...args);
    createButton().click();
    await o.flush();
  }

  const input = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!;
  const form = () => document.querySelector<HTMLFormElement>('#create-league form')!;
  const submitButton = () => form().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const formStatus = () => form().querySelector('p[role="status"].sr-only');
  const items = () => [...document.querySelectorAll<HTMLElement>('#leagues-list > li')];
  const error = (id: string) => text(document.querySelector(`#${id}-error`)) ?? null;
  const calls = () => o.convex.calls.map((c) => [c.name, c.args]);
  const sport = (key: string) => input(`sport-${key}`);
  const location = (n: number) => document.querySelector<HTMLButtonElement>(`#location-${n}`)!;

  async function type(id: string, value: string) {
    const element = input(id);
    element.value = value;
    element.dispatchEvent(new Event('input'));
    await o.harness.fixture.whenStable();
  }

  async function chooseSport(key: string) {
    sport(key).click();
    await o.harness.fixture.whenStable();
  }

  async function chooseFormat(count: number) {
    input(`format-${count}`).click();
    await o.harness.fixture.whenStable();
  }

  async function toggleLocation(n: number) {
    location(n).click();
    await o.harness.fixture.whenStable();
  }

  async function submit() {
    submitButton().click();
    await o.flush();
  }

  async function fill() {
    await chooseSport('beachVolleyball');
    await chooseFormat(4);
    await type('name', 'Sunday Reverse Coed 4s');
    await toggleLocation(1);
  }

  describe('the page (states 1 to 3)', () => {
    it('asks leagues.listForAdmin and locations.listForAdmin with the organization id, only after the context says ready', async () => {
      await open();
      expectPageAndShellSubscriptions(o.convex, [
        [GET_ADMIN_CONTEXT, { slug: COASTAL.slug }],
        [LIST_LEAGUES, { organizationId: COASTAL.organizationId, withArchived: true }],
        [LIST_FOR_ADMIN, { organizationId: COASTAL.organizationId }],
      ]);
    });

    it('has the organization, the h1, the sentence, and the title', async () => {
      await open([]);
      const main = document.querySelector('main')!;
      expect(text(main.querySelector('p.text-sm.font-medium'))).toBe('Coastal Bend Rec Club');
      expect(document.querySelectorAll('h1')).toHaveLength(1);
      expect(text(main.querySelector('h1'))).toBe('Leagues');
      expect(text(main.querySelector('h1 + p'))).toBe(
        'Drafts are visible only to your staff. Publish a league to put it on your public page.',
      );
      expect(TestBed.inject(Title).getTitle()).toBe(
        'Leagues | Coastal Bend Rec Club | Omni League',
      );
      expectBar(page, 'Leagues');
    });

    it('draws the list as a bare helm card, at full width', async () => {
      await open([]);
      expectBareCards(document.querySelector('main')!, ['mt-6 overflow-hidden']);
    });

    it('loading: placeholder rows and a polite status, with no form in the page', async () => {
      await open(undefined, null);
      const panel = document.querySelector('section[aria-labelledby="leagues-heading"]')!;
      expect(text(panel.querySelector('[role="status"]'))).toBe('Loading the leagues.');
      expect(panel.querySelector('ul')).toBeNull();
      expect(panel.querySelectorAll('[aria-hidden="true"].divide-y > div')).toHaveLength(3);
      expect(document.querySelector('form')).toBeNull();
    });

    it('loading: every filter bar and league row placeholder is drawn through the skeleton', async () => {
      await open(undefined, null);
      expectSkeletonBoxes(document.querySelector('section[aria-labelledby="leagues-heading"]')!, {
        'rounded-full': 5,
        'rounded-lg': 2,
        'rounded-md': 6,
      });
    });

    it('none yet (state 2): the empty state', async () => {
      await open([]);
      const panel = document.querySelector('section[aria-labelledby="leagues-heading"]')!;
      expect(text(panel.querySelector('p.font-medium'))).toBe('No leagues yet');
      expect(text(panel)).toContain(
        'Leagues you create appear here as drafts until you publish them.',
      );
      expect(panel.querySelector('ul')).toBeNull();
    });

    it('populated (state 3): a row per league with name, status, sport, and locations, and a Publish button on each draft only', async () => {
      await open(LEAGUES);
      expect(items().map((li) => text(li.querySelector('h3')))).toEqual(LEAGUES.map((l) => l.name));
      const badges = (li: HTMLElement) =>
        [...li.querySelectorAll('[data-slot="badge"]')].map((b) => [
          b.getAttribute('data-variant'),
          text(b),
        ]);
      expect(badges(items()[0])).toEqual([
        ['secondary', 'Published'],
        ['muted', 'Soccer'],
      ]);
      expect(badges(items()[1])).toEqual([
        ['outline', 'Draft'],
        ['muted', 'Beach volleyball'],
      ]);
      for (const badge of document.querySelectorAll('[data-slot="badge"]')) {
        expectBadgeSize(badge, 'default');
      }
      expect(text(items()[0].querySelector('p'))).toBe('Location: Redfish Flats Fields');
      expect(text(items()[2].querySelector('p'))).toBe(
        'Locations: Tern Point Softball Complex, Redfish Flats Fields',
      );
      expect(items()[0].querySelector('.sr-only')?.textContent).toBe('Location: ');
      expect(items().map((li) => li.querySelector('button') !== null)).toEqual([false, true, true]);
    });

    it('links each league’s name to its management page', async () => {
      await open(LEAGUES);
      const links = items().map((li) => li.querySelector<HTMLAnchorElement>('h3 a')!);
      expect(links.map((a) => [text(a), a.getAttribute('href')])).toEqual(
        LEAGUES.map((l) => [l.name, `/app/organizations/${COASTAL.slug}/leagues/${l.slug}`]),
      );
      expect(tokens(links[0].className)).toEqual(
        tokens(
          'inline-block underline underline-offset-4 hover:text-primary pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center',
        ),
      );
      expect(items()[1].querySelectorAll('button')).toHaveLength(1);
    });

    it('a failed list shows the destructive alert, never the error message', async () => {
      await open(undefined, COASTAL_LOCATIONS);
      o.subscription(LIST_LEAGUES)!.fail(new Error('Server Error: secret'));
      await o.flush();
      const alert = document.querySelector(
        'section[aria-labelledby="leagues-heading"] [role="alert"]',
      );
      expect(text(alert)).toBe(
        'The leagues could not be loaded. Check your connection and try again.',
      );
      expect(document.body.textContent).not.toContain('secret');
    });

    it('lists a league created elsewhere at once (the list is live)', async () => {
      await open(LEAGUES.slice(0, 1));
      o.subscription(LIST_LEAGUES)!.emit(LEAGUES);
      await o.flush();
      expect(items()).toHaveLength(3);
    });
  });

  describe('no locations (state 1)', () => {
    it('shows the form in the open panel when the first location arrives', async () => {
      await openForm([], []);
      expect(form()).toBeNull();
      o.subscription(LIST_FOR_ADMIN)!.emit(COASTAL_LOCATIONS);
      await o.flush();
      expect(form()).not.toBeNull();
      expect(document.activeElement).toBe(input('name'));
    });
  });

  describe('arriving with #create-league', () => {
    const LANDING_URL = `${URL}#create-league`;

    it('waits through the offline state, as it does while loading', async () => {
      await open(LEAGUES, null, LANDING_URL);
      const onLine = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      await o.flush();
      expect(form()).toBeNull();
      onLine.mockReturnValue(true);
      window.dispatchEvent(new Event('online'));
      o.subscription(LIST_FOR_ADMIN)!.emit(COASTAL_LOCATIONS);
      await o.flush();
      expect(document.activeElement).toBe(input('name'));
      vi.restoreAllMocks();
    });

    it('stays closed when the user moves focus before the locations answer', async () => {
      await open(LEAGUES, null, LANDING_URL);
      const leagueLink = items()[0].querySelector<HTMLAnchorElement>('h3 a')!;
      leagueLink.focus();
      o.subscription(LIST_FOR_ADMIN)!.emit(COASTAL_LOCATIONS);
      await o.flush();
      expect(form()).toBeNull();
      expect(document.activeElement).toBe(leagueLink);
    });

    it('shows no field error on Name until the user leaves it', async () => {
      await open(LEAGUES, COASTAL_LOCATIONS, LANDING_URL);
      expect(document.activeElement).toBe(input('name'));
      expect(error('name')).toBeNull();
      await type('name', 'n'.repeat(101));
      expect(error('name')).toBeNull();
      input('name').dispatchEvent(new Event('blur'));
      await o.harness.fixture.whenStable();
      expect(error('name')).toBe('Use 100 characters or fewer. This name has 101.');
    });
  });

  describe('the sticky footer', () => {
    it('holds the submit button in the shared sticky footer, below the fields, in the body that scrolls the panel', async () => {
      await openForm([]);
      const footer = submitButton().parentElement!;
      expect(footer.getAttribute('data-slot')).toBe('form-footer');
      expect(tokens(footer.className)).toEqual(expect.arrayContaining(['sticky', 'bottom-0']));
      expect(footer.parentElement).toBe(form());
      expect(
        form().querySelector('[data-slot="field-group"]')!.compareDocumentPosition(footer) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(tokens(form().closest('[data-slot="form-panel-body"]')!.className)).toContain(
        'overflow-y-auto',
      );
    });

    it('keeps its fields clear of the footer when they take focus (WCAG 2.4.11)', async () => {
      await openForm([]);
      const group = form().querySelector('[data-slot="field-group"]')!;
      expect(tokens(group.className)).toEqual(
        expect.arrayContaining(tokens(STICKY_FOOTER_CLEARANCE)),
      );
    });

    it('names the web address status and error for the sticky footer to keep in view when the field takes focus', async () => {
      await openForm([]);
      expect(input('slug').dataset['keepInView']).toBe('slug-availability slug-error');
    });

    it('brings a focused field back above the footer when an error pushes it down (WCAG 2.4.11)', async () => {
      await openForm([]);
      expectStickyFooterWithFocusFix(o.harness.fixture.debugElement, form());
    });

    it('carries the directive that keeps a mouse press from losing the click', async () => {
      await openForm([]);
      expect(submitButton().hasAttribute('appMousePressKeepsFocus')).toBe(true);
    });
  });

  describe('one location', () => {
    const ONLY = [COASTAL_LOCATIONS[0]];

    it('shows the only location checked, so a valid form needs no tick', async () => {
      await openForm([], ONLY);
      expect(location(1).getAttribute('aria-checked')).toBe('true');
      await type('name', 'Sunday Reverse Coed 4s');
      await chooseSport('beachVolleyball');
      await chooseFormat(4);
      await submit();
      expect(calls()).toEqual([
        [
          CREATE,
          {
            organizationId: COASTAL.organizationId,
            name: 'Sunday Reverse Coed 4s',
            slug: 'sunday-reverse-coed-4s',
            sport: 'beachVolleyball',
            locationIds: ['loc_pelican'],
            gender: 'coed',
            playersPerSide: 4,
            level: 'rec',
            ageGroup: 'adult',
          },
        ],
      ]);
    });

    it('checks it again in the form opened after a successful create', async () => {
      await openForm([], ONLY);
      await type('name', 'Sunday Reverse Coed 4s');
      await chooseSport('beachVolleyball');
      await chooseFormat(4);
      await submit();
      o.convex.calls[0].resolve({ leagueId: 'lg_new' });
      await o.flush();
      createButton().click();
      await o.flush();
      expect(input('name').value).toBe('');
      expect(location(1).getAttribute('aria-checked')).toBe('true');
    });

    it('keeps a location the user unchecked unchecked, and refuses a submit without one', async () => {
      await openForm([], ONLY);
      await toggleLocation(1);
      expect(location(1).getAttribute('aria-checked')).toBe('false');
      await type('name', 'Sunday Reverse Coed 4s');
      await chooseSport('beachVolleyball');
      await chooseFormat(4);
      await submit();
      expect(o.convex.calls).toHaveLength(0);
      expect(error('locations')).toBe('Choose at least one location.');
    });

    it('with two or more locations none is checked, after a create too', async () => {
      await openForm([], COASTAL_LOCATIONS);
      expect(
        [...document.querySelectorAll('[role="checkbox"]')].map((b) =>
          b.getAttribute('aria-checked'),
        ),
      ).toEqual(['false', 'false', 'false']);
      await fill();
      await submit();
      o.convex.calls[0].resolve({ leagueId: 'lg_new' });
      await o.flush();
      createButton().click();
      await o.flush();
      expect(location(1).getAttribute('aria-checked')).toBe('false');
    });
  });

  describe('the form (states 4 to 8)', () => {
    it('is a labelled section and form with the mockup attributes', async () => {
      await openForm([]);
      const section = document.querySelector('#create-league')!;
      expect(section.tagName).toBe('SECTION');
      expect(section.getAttribute('aria-labelledby')).toBe('create-league-heading');
      expect(form().getAttribute('aria-labelledby')).toBe('create-league-heading');
      expect(form().getAttribute('aria-describedby')).toBe('create-league-note');
      expect(form().hasAttribute('novalidate')).toBe(true);
      expect(text(document.querySelector('#create-league-note'))).toBe(
        'New leagues start as drafts, which only your staff see.',
      );
      expect(text(document.querySelector('label[for="name"]'))).toBe('Name');
      expect(text(document.querySelector('label[for="slug"]'))).toBe('Web address');
      for (const id of ['name', 'slug']) {
        const field = input(id);
        expect([field.type, field.required, field.getAttribute('autocomplete')]).toEqual([
          'text',
          true,
          'off',
        ]);
        expect(field.getAttribute('aria-describedby')).toBe(`${id}-description`);
      }
      expect(text(document.querySelector('#name-description'))).toBe(
        'The name players know it by every season, such as Sunday Coed 4s. Up to 100 characters.',
      );
      expect(text(document.querySelector('#slug-description'))).toBe(
        `3 to 60 lowercase letters and digits, with single hyphens between them. Unique within Coastal Bend Rec Club. Its public page will be at ${window.location.host}/organizations/${COASTAL.slug}/leagues/your-address`,
      );
      expect(text(submitButton())).toBe('Create draft league');
      expect(tokens(submitButton().className)).toEqual(tokens(`${PRIMARY_BUTTON} w-full`));
      expect(text(formStatus())).toBe('');
    });

    it('Sport is a fieldset with a legend and three chip radios in sport order, none chosen', async () => {
      await openForm([]);
      const set = document.querySelector<HTMLFieldSetElement>('fieldset#sport')!;
      expect(text(set.querySelector('legend'))).toBe('Sport');
      const radios = [...set.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
      expect(radios.map((r) => [r.id, r.name, r.value, r.checked])).toEqual([
        ['sport-beachVolleyball', 'sport', 'beachVolleyball', false],
        ['sport-soccer', 'sport', 'soccer', false],
        ['sport-softball', 'sport', 'softball', false],
      ]);
      expect(radios.map((r) => text(r.closest('label')))).toEqual([
        'Beach volleyball',
        'Soccer',
        'Softball',
      ]);
    });

    it('Locations is a fieldset with a legend, a description, and a checkbox per location', async () => {
      await openForm([]);
      const set = document.querySelector<HTMLFieldSetElement>('fieldset#locations')!;
      expect(text(set.querySelector('legend'))).toBe('Locations');
      expect(text(set.querySelector('#locations-description'))).toBe('Choose one or more.');
      expect(set.getAttribute('aria-describedby')).toBe('locations-description');
      const boxes = [...set.querySelectorAll<HTMLElement>('[role="checkbox"]')];
      expect(boxes.map((b) => [b.id, b.getAttribute('aria-checked')])).toEqual([
        ['location-1', 'false'],
        ['location-2', 'false'],
        ['location-3', 'false'],
      ]);
      expect(boxes.map((b) => text(document.querySelector(`label[for="${b.id}"]`)))).toEqual(
        COASTAL_LOCATIONS.map((l) => l.name),
      );
    });

    it('typing a name fills Slug with slugify(name) until Slug is edited', async () => {
      await openForm([]);
      await type('name', 'Sunday Reverse Coed 4s');
      expect(input('slug').value).toBe('sunday-reverse-coed-4s');
      await type('name', 'Men D Division');
      expect(input('slug').value).toBe('men-d-division');
      await type('name', '   ');
      expect(input('slug').value).toBe('');
      await type('slug', 'my-own');
      await type('name', 'Something else');
      expect(input('slug').value).toBe('my-own');
    });

    it('submitted empty (state 5): every message, aria attributes, focus on Name, nothing sent', async () => {
      await openForm([]);
      await submit();
      expect(error('name')).toBe(LEAGUE_MESSAGES.nameEmpty);
      expect(error('slug')).toBe(LEAGUE_MESSAGES.slugEmpty);
      expect(error('sport')).toBe('Choose a sport.');
      expect(error('locations')).toBe('Choose at least one location.');
      for (const id of ['name', 'slug']) {
        expect(input(id).getAttribute('aria-invalid')).toBe('true');
      }
      expect(input('name').getAttribute('aria-describedby')).toBe('name-description name-error');
      expect(input('slug').getAttribute('aria-describedby')).toBe('slug-error slug-description');
      expect(document.querySelector('fieldset#sport')?.getAttribute('aria-describedby')).toBe(
        'sport-description sport-error',
      );
      expect(document.querySelector('fieldset#locations')?.getAttribute('aria-describedby')).toBe(
        'locations-description locations-error',
      );
      expect(document.querySelector('#sport-error')?.getAttribute('role')).toBe('alert');
      expect(document.querySelector('#locations-error')?.getAttribute('role')).toBe('alert');
      expect(sport('soccer').getAttribute('aria-describedby')).toBe('sport-error');
      expect(sport('soccer').hasAttribute('aria-invalid')).toBe(false);
      expect(location(1).getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(input('name'));
      expect(calls()).toEqual([]);
    });

    it('focus goes to the first invalid field: Slug, then the first sport, then the first format, then the first location', async () => {
      await openForm([]);
      await type('name', 'Fine');
      await type('slug', '');
      await submit();
      expect(document.activeElement).toBe(input('slug'));
      await type('slug', 'fine');
      await submit();
      expect(error('slug')).toBeNull();
      expect(document.activeElement).toBe(sport('beachVolleyball'));
      await chooseSport('soccer');
      await submit();
      expect(error('sport')).toBeNull();
      expect(document.activeElement).toBe(input('format-4'));
      await chooseFormat(7);
      await submit();
      expect(error('format')).toBeNull();
      expect(document.activeElement).toBe(location(1));
      expect(calls()).toEqual([]);
    });

    it('101 characters get the count message, and whitespace-only counts as empty', async () => {
      await openForm([]);
      await type('name', 'n'.repeat(101));
      await submit();
      expect(error('name')).toBe('Use 100 characters or fewer. This name has 101.');
      await type('name', '   ');
      await submit();
      expect(error('name')).toBe(LEAGUE_MESSAGES.nameEmpty);
    });

    it('an invalid slug shows the format message, the reserved word `new` in bold', async () => {
      await openForm([]);
      await fill();
      for (const slug of ['Bad Slug', 'ab', 'a'.repeat(61), 'new', '-x-', 'a--b']) {
        await type('slug', slug);
        await submit();
        expect(error('slug'), slug).toBe(LEAGUE_MESSAGES.slugInvalid);
        expect(document.activeElement).toBe(input('slug'));
      }
      expect(document.querySelector('#slug-error strong')?.textContent).toBe('new');
      expect(calls()).toEqual([]);
    });

    it('an error clears once its field is valid', async () => {
      await openForm([]);
      await submit();
      await type('name', 'Fine');
      expect(error('name')).toBeNull();
      await chooseSport('softball');
      expect(error('sport')).toBeNull();
      await toggleLocation(2);
      expect(error('locations')).toBeNull();
      await toggleLocation(2);
      expect(error('locations')).toBeNull();
    });

    describe('checking a field when the user leaves it', () => {
      async function leave(id: string) {
        input(id).dispatchEvent(new Event('blur'));
        await o.harness.fixture.whenStable();
      }

      async function leaveLocations(n: number, to: HTMLElement | null) {
        location(n).dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: to }));
        await o.harness.fixture.whenStable();
      }

      it('shows the error with aria-invalid and aria-describedby once a changed field is left', async () => {
        await openForm([]);
        await type('name', 'n'.repeat(101));
        await leave('name');
        expect(error('name')).toBe('Use 100 characters or fewer. This name has 101.');
        expect(input('name').getAttribute('aria-invalid')).toBe('true');
        expect(input('name').getAttribute('aria-describedby')).toContain('name-error');
        await type('slug', 'Not-Valid');
        await leave('slug');
        expect(error('slug')).toBe(LEAGUE_MESSAGES.slugInvalid);
        expect(input('slug').getAttribute('aria-invalid')).toBe('true');
      });

      it('shows nothing while the user types an invalid partial value', async () => {
        await openForm([]);
        await type('slug', 'Not-Valid');
        expect(error('slug')).toBeNull();
        expect(input('slug').hasAttribute('aria-invalid')).toBe(false);
      });

      it('shows nothing when focus passes through a field that was never changed; a submit still shows it', async () => {
        await openForm([]);
        await leave('name');
        await leave('slug');
        await leaveLocations(1, null);
        expect(error('name')).toBeNull();
        expect(error('slug')).toBeNull();
        expect(error('locations')).toBeNull();
        await submit();
        expect(error('name')).toBe(LEAGUE_MESSAGES.nameEmpty);
        expect(error('slug')).toBe(LEAGUE_MESSAGES.slugEmpty);
        expect(error('locations')).toBe(LEAGUE_MESSAGES.locationsEmpty);
      });

      it('clears the error on the keystroke that makes the value valid', async () => {
        await openForm([]);
        await type('slug', 'Not-Valid');
        await leave('slug');
        await type('slug', 'valid-slug');
        expect(error('slug')).toBeNull();
        expect(input('slug').hasAttribute('aria-invalid')).toBe(false);
      });

      it('checks a slug that followed the name when Slug is left', async () => {
        await openForm([]);
        await type('name', 'ab');
        await leave('slug');
        expect(error('slug')).toBe(LEAGUE_MESSAGES.slugInvalid);
      });

      it('checks the locations when focus leaves the group after a change, not while it moves within', async () => {
        await openForm([]);
        await toggleLocation(1);
        await toggleLocation(1);
        await leaveLocations(1, location(2));
        expect(error('locations')).toBeNull();
        await leaveLocations(2, null);
        expect(error('locations')).toBe(LEAGUE_MESSAGES.locationsEmpty);
        expect(document.querySelector('fieldset#locations')?.getAttribute('aria-describedby')).toBe(
          'locations-description locations-error',
        );
        await toggleLocation(3);
        expect(error('locations')).toBeNull();
      });

      it('a form opened after a create starts again: passing through its fields shows nothing', async () => {
        await openForm([]);
        await fill();
        await submit();
        o.convex.calls[0].resolve({ leagueId: 'league_new' });
        await o.flush();
        createButton().click();
        await o.flush();
        expect(input('name').value).toBe('');
        await leave('name');
        await leave('slug');
        await leaveLocations(1, null);
        expect(error('name')).toBeNull();
        expect(error('slug')).toBeNull();
        expect(error('locations')).toBeNull();
      });
    });

    it('sends the trimmed name, the slug, the sport, and the chosen location ids; while in flight the button says so (state 7)', async () => {
      await openForm([]);
      await type('name', '  Sunday Reverse Coed 4s ');
      await chooseSport('beachVolleyball');
      await chooseFormat(4);
      await toggleLocation(3);
      await toggleLocation(1);
      await submit();
      expect(calls()).toEqual([
        [
          CREATE,
          {
            organizationId: COASTAL.organizationId,
            name: 'Sunday Reverse Coed 4s',
            slug: 'sunday-reverse-coed-4s',
            sport: 'beachVolleyball',
            locationIds: ['loc_pelican', 'loc_tern'],
            gender: 'coed',
            playersPerSide: 4,
            level: 'rec',
            ageGroup: 'adult',
          },
        ],
      ]);
      expect(text(submitButton())).toBe('Creating league…');
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
      expect(submitButton().disabled).toBe(false);
      expectPendingSpinner(submitButton());
      expect(text(formStatus())).toBe('Creating the league.');
      await submit();
      expect(o.convex.calls).toHaveLength(1);
    });

    const notice = () => document.querySelector<HTMLElement>('main [data-slot="alert"]');

    async function created(name?: string) {
      await fill();
      if (name !== undefined) await type('name', name);
      await submit();
      o.convex.calls[0].resolve({ leagueId: 'lg_new' });
      await o.flush();
    }

    it('takes the finished form out of the history, so Back never opens it again', async () => {
      await open([], COASTAL_LOCATIONS, `${URL}#create-league`);
      const replaced = vi.spyOn(TestBed.inject(Location), 'replaceState');
      await created();
      expect(TestBed.inject(Router).url).toBe(URL);
      expect(replaced.mock.calls.map(([path]) => path)).toEqual([URL]);
    });

    it('on success (state 8): the panel closes, and the list says "<league> created as a draft."', async () => {
      await openForm([]);
      await created();
      expect(form()).toBeNull();
      expect(notice()!.getAttribute('role')).toBe('status');
      expect(text(notice()!.querySelector('[data-slot="alert-title"]'))).toBe(
        'Sunday Reverse Coed 4s created as a draft.',
      );
      expect(text(notice()!.querySelector('[data-slot="alert-description"]'))).toBe(
        'Only your staff see it until you publish it. Add the first season',
      );
      expect(document.activeElement).toBe(createButton());
    });

    it('holds the whole of a longest name in the notice', async () => {
      const name =
        'Sunday Reverse Coed Fours at Pelican Shoals with Late Starts, Short Rallies, and Sand That Stays Hot';
      expect(name).toHaveLength(MAX_LEAGUE_NAME_LENGTH);
      await openForm([]);
      await created(name);
      expect(text(notice()!.querySelector('[data-slot="alert-title"]'))).toBe(
        `${name} created as a draft.`,
      );
    });

    it('drops the notice on the next press of the button, which opens an empty form', async () => {
      await openForm([]);
      await created();
      createButton().click();
      await o.flush();
      expect(notice()).toBeNull();
      expect(input('name').value).toBe('');
      expect(input('slug').value).toBe('');
      expect(sport('beachVolleyball').checked).toBe(false);
    });

    it('a failure after the user has left the page does nothing', async () => {
      await openForm([]);
      await fill();
      await submit();
      expect(await errorsAfterLeaving(o)).toEqual([]);
    });

    it('stays open while the league is being created', async () => {
      await openForm([]);
      await fill();
      await submit();
      const close = document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!;
      expect(close.getAttribute('aria-disabled')).toBe('true');
      close.click();
      input('name').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      await o.flush();
      expect(form()).not.toBeNull();
    });

    it('the notice links "Add the first season" to the league’s management page, 44px tall on a touch screen', async () => {
      await openForm([]);
      await created();
      const link = notice()!.querySelector<HTMLAnchorElement>('a')!;
      expect(text(link)).toBe('Add the first season');
      expect(link.getAttribute('href')).toBe(
        `/app/organizations/${COASTAL.slug}/leagues/sunday-reverse-coed-4s`,
      );
      expect(tokens(link.className)).toContain('pointer-coarse:min-h-11');
    });

    it('the link names the slug as sent', async () => {
      await openForm([]);
      await fill();
      await type('slug', 'sunday-4s');
      await submit();
      o.convex.calls[0].resolve({ leagueId: 'lg_new' });
      await o.flush();
      expect(notice()!.querySelector('a')!.getAttribute('href')).toBe(
        `/app/organizations/${COASTAL.slug}/leagues/sunday-4s`,
      );
    });

    it('the server saying the address is taken (state 6) shows the message with the address in bold, and focus on Web address', async () => {
      await openForm([]);
      await fill();
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: LEAGUE_MESSAGES.slugTaken('sunday-reverse-coed-4s'),
        }),
      );
      await o.flush();
      expect(error('slug')).toBe(
        'sunday-reverse-coed-4s is already taken. Choose another web address.',
      );
      expect(document.querySelector('#slug-error strong')?.textContent).toBe(
        'sunday-reverse-coed-4s',
      );
      expect(document.activeElement).toBe(input('slug'));
      expect(input('slug').getAttribute('aria-invalid')).toBe('true');
      expect(input('name').value).toBe('Sunday Reverse Coed 4s');
      await type('slug', 'sunday-reverse-coed-4s-b');
      expect(error('slug')).toBeNull();
    });

    it('any other failure shows the form alert and focuses it, keeping the values', async () => {
      await openForm([]);
      await fill();
      await submit();
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      const alert = form().querySelector<HTMLElement>('[role="alert"][data-slot="alert"]')!;
      expect(text(alert)).toBe(
        'The league could not be created. Check your connection and try again.',
      );
      expect(document.body.textContent).not.toContain('secret');
      expect(document.activeElement).toBe(alert);
      expect(input('name').value).toBe('Sunday Reverse Coed 4s');
      expect(text(submitButton())).toBe('Create draft league');
    });

    it('titles the failure alert with its heading above its description', async () => {
      await openForm([]);
      await fill();
      await submit();
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      const alert = form().querySelector<HTMLElement>('[data-slot="alert"]')!;
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        'The league could not be created.',
      );
      expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(
        'Check your connection and try again.',
      );
    });

    describe('offline', () => {
      afterEach(() => vi.restoreAllMocks());

      async function goOffline() {
        vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
        window.dispatchEvent(new Event('offline'));
        TestBed.tick();
        await o.harness.fixture.whenStable();
      }

      it('the button looks disabled but stays focusable, and a press shows the offline alert and sends nothing', async () => {
        await openForm([]);
        await fill();
        await goOffline();
        expect(submitButton().getAttribute('aria-disabled')).toBe('true');
        expect(submitButton().classList.contains('opacity-50')).toBe(true);
        expect(submitButton().hasAttribute('disabled')).toBe(false);
        await submit();
        expect(o.convex.calls).toEqual([]);
        const box = form().querySelector<HTMLElement>('[data-slot="alert"]')!;
        expect(text(box.querySelector('[data-slot="alert-title"]'))).toBe(
          "You're offline. Nothing was sent.",
        );
        expect(text(box.querySelector('[data-slot="alert-description"]'))).toBe(
          "Your details are still here. Try again when you're connected.",
        );
        expect(document.activeElement).toBe(box);
        expect(input('name').value).toBe('Sunday Reverse Coed 4s');
      });

      it('validation comes first: an empty form offline shows the field errors, not the alert', async () => {
        await openForm([]);
        await goOffline();
        await submit();
        expect(error('name')).toBe(LEAGUE_MESSAGES.nameEmpty);
        expect(form().querySelector('[data-slot="alert"]')).toBeNull();
      });
    });

    it('a refusal from the adapter at call time (offline) shows the offline alert', async () => {
      await openForm([]);
      await fill();
      await submit();
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(form().querySelector('[data-slot="alert"]'))).toBe(
        "You're offline. Nothing was sent. Your details are still here. Try again when you're connected.",
      );
      expect(input('name').value).toBe('Sunday Reverse Coed 4s');
    });
  });
  describe('Web address availability', () => {
    const IS_AVAILABLE = 'leagues:isSlugAvailable';
    const asked = () => o.convex.subscriptions.filter((s) => s.name === IS_AVAILABLE);
    const latest = () => asked().at(-1)!;
    const availability = () => document.querySelector('#slug-availability');
    const pause = async () => {
      await new Promise((resolve) => setTimeout(resolve, AVAILABILITY_PAUSE_MS + 50));
      await o.flush();
    };

    it('keeps a polite status region in the page, empty until there is an answer', async () => {
      await openForm([]);
      expect(availability()?.getAttribute('role')).toBe('status');
      expect(text(availability())).toBe('');
    });

    it('asks with the organization id after the pause, and says Available', async () => {
      await openForm([]);
      await type('slug', 'sunday-coed');
      expect(asked()).toHaveLength(0);
      await pause();
      expect(latest().args).toEqual({
        organizationId: COASTAL.organizationId,
        slug: 'sunday-coed',
      });
      latest().emit(true);
      await o.flush();
      expect(text(availability())).toBe('Available');
      expect(error('slug')).toBeNull();
    });

    it('says the address is taken, without a submit', async () => {
      await openForm([]);
      await type('slug', 'sunday-coed');
      await pause();
      latest().emit(false);
      await o.flush();
      expect(error('slug')).toBe('sunday-coed is already taken. Choose another web address.');
      expect(document.querySelector('#slug-error strong')?.textContent).toBe('sunday-coed');
      expect(input('slug').getAttribute('aria-invalid')).toBe('true');
      expect(text(availability())).toBe('');
      expect(calls()).toEqual([]);
    });

    it('asks at once when the user leaves the field, and shows the answer without waiting for the pause', async () => {
      await openForm([]);
      await type('slug', 'sunday-coed');
      input('slug').dispatchEvent(new Event('blur'));
      await o.flush();
      expect(asked()).toHaveLength(1);
      latest().emit(false);
      await o.flush();
      expect(error('slug')).toBe('sunday-coed is already taken. Choose another web address.');
    });

    it('checks the address derived from the name before the user touches the field', async () => {
      await openForm([]);
      await type('name', 'Sunday Reverse Coed 4s');
      await pause();
      expect(latest().args).toEqual({
        organizationId: COASTAL.organizationId,
        slug: 'sunday-reverse-coed-4s',
      });
      latest().emit(false);
      await o.flush();
      expect(error('slug')).toBe(
        'sunday-reverse-coed-4s is already taken. Choose another web address.',
      );
    });

    it('sends no query for an address that fails the format rule, and shows its message only after the field is left', async () => {
      await openForm([]);
      await type('slug', 'Bad-Address');
      await pause();
      expect(error('slug')).toBeNull();
      input('slug').dispatchEvent(new Event('blur'));
      await o.flush();
      expect(error('slug')).toBe(LEAGUE_MESSAGES.slugInvalid);
      await type('slug', 'new');
      await pause();
      expect(asked()).toHaveLength(0);
    });

    it('never shows an answer for an address the field no longer holds', async () => {
      await openForm([]);
      await type('slug', 'abc');
      await pause();
      const first = latest();
      await type('slug', 'abcd');
      first.emit(false);
      await o.flush();
      expect(error('slug')).toBeNull();
    });

    it('keeps the status line from one typed value to the next while no error is shown', async () => {
      await openForm([]);
      const before = availability()?.className;
      for (const value of ['abc', 'abc-', 'abc-d']) {
        await type('slug', value);
        expect(availability()?.className, value).toBe(before);
      }
    });

    it('shows no taken error while the create is in flight or after it succeeded', async () => {
      await openForm([]);
      await fill();
      await pause();
      await submit();
      expect(o.convex.calls).toHaveLength(1);
      latest().emit(false);
      await o.flush();
      expect(error('slug')).toBeNull();
      o.convex.calls[0].resolve({ leagueId: 'lg_new' });
      latest().emit(false);
      await o.flush();
      expect(error('slug')).toBeNull();
    });

    it('keeps the taken message, the same element with the same text, through the flight and the refusal', async () => {
      await openForm([]);
      await fill();
      await pause();
      latest().emit(false);
      await o.flush();
      const shown = document.querySelector('#slug-error');
      const message = 'sunday-reverse-coed-4s is already taken. Choose another web address.';
      expect(error('slug')).toBe(message);
      await submit();
      expect(o.convex.calls).toHaveLength(1);
      expect(document.querySelector('#slug-error')).toBe(shown);
      expect(error('slug')).toBe(message);
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: LEAGUE_MESSAGES.slugTaken('sunday-reverse-coed-4s'),
        }),
      );
      await o.flush();
      expect(document.querySelector('#slug-error')).toBe(shown);
      expect(error('slug')).toBe(message);
    });

    it('keeps Available through the flight', async () => {
      await openForm([]);
      await fill();
      await pause();
      latest().emit(true);
      await o.flush();
      expect(text(availability())).toBe('Available');
      await submit();
      expect(o.convex.calls).toHaveLength(1);
      expect(text(availability())).toBe('Available');
    });

    it('ignores an answer that turns taken in flight, in flight and after a success', async () => {
      await openForm([]);
      await fill();
      await pause();
      latest().emit(true);
      await o.flush();
      await submit();
      latest().emit(false);
      await o.flush();
      expect(document.querySelector('#slug-error')).toBeNull();
      expect(text(availability())).toBe('Available');
      o.convex.calls[0].resolve({ leagueId: 'lg_new' });
      await o.flush();
      expect(document.querySelector('#slug-error')).toBeNull();
    });

    it('shows the live answer again once the create is refused as offline', async () => {
      await openForm([]);
      await fill();
      await pause();
      latest().emit(true);
      await o.flush();
      await submit();
      latest().emit(false);
      await o.flush();
      expect(document.querySelector('#slug-error')).toBeNull();
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      expect(error('slug')).toBe(
        'sunday-reverse-coed-4s is already taken. Choose another web address.',
      );
    });

    it('shows the live answer again once a refusal other than the address ends the hold', async () => {
      await openForm([]);
      await fill();
      await pause();
      latest().emit(true);
      await o.flush();
      await submit();
      latest().emit(false);
      await o.flush();
      expect(document.querySelector('#slug-error')).toBeNull();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'name',
          code: 'nameEmpty',
          message: LEAGUE_MESSAGES.nameEmpty,
        }),
      );
      await o.flush();
      expect(error('slug')).toBe(
        'sunday-reverse-coed-4s is already taken. Choose another web address.',
      );
    });

    it('does not use the word slug in any message on the field', async () => {
      await openForm([]);
      await submit();
      const messages = [error('slug')!];
      await type('slug', 'Bad-Address');
      input('slug').dispatchEvent(new Event('blur'));
      await o.flush();
      messages.push(error('slug')!);
      await type('slug', 'sunday-coed');
      await pause();
      latest().emit(false);
      await o.flush();
      messages.push(error('slug')!);
      for (const message of messages) expect(message).not.toMatch(/slug/i);
    });

    it('does not block the submit while the answer is pending, and still shows the same message when create refuses', async () => {
      await openForm([]);
      await fill();
      await pause();
      await submit();
      expect(o.convex.calls).toHaveLength(1);
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: LEAGUE_MESSAGES.slugTaken('sunday-reverse-coed-4s'),
        }),
      );
      await o.flush();
      expect(error('slug')).toBe(
        'sunday-reverse-coed-4s is already taken. Choose another web address.',
      );
    });

    it('shows no error and still submits when the check failed', async () => {
      await openForm([]);
      await fill();
      await pause();
      latest().fail(new Error('Not reachable'));
      await o.flush();
      expect(error('slug')).toBeNull();
      await submit();
      expect(o.convex.calls).toHaveLength(1);
    });
  });
  describe('the field markup the helm directives draw', () => {
    const withoutDivisionFields = () => {
      const copy = form().cloneNode(true) as HTMLFormElement;
      copy.querySelector('app-league-division-fields')?.remove();
      return copy;
    };

    const shapes = (errors: {
      name?: boolean;
      slug?: boolean;
      sport?: boolean;
      locations?: boolean;
    }) => [
      shapeOf('field-group', {}, STICKY_FOOTER_CLEARANCE),
      fieldShape(!!errors.name),
      shapeOf('field-label', { for: 'name' }),
      inputShape(
        'name',
        {
          type: 'text',
          autocomplete: 'off',
          'aria-describedby': errors.name ? 'name-description name-error' : 'name-description',
        },
        !!errors.name,
      ),
      shapeOf('field-description', { id: 'name-description' }),
      ...(errors.name ? [shapeOf('field-error', { id: 'name-error' })] : []),
      fieldShape(!!errors.slug, 'vertical', 'relative'),
      shapeOf('field-label', { for: 'slug' }),
      inputShape(
        'slug',
        {
          type: 'text',
          autocomplete: 'off',
          'aria-describedby': errors.slug ? 'slug-error slug-description' : 'slug-description',
        },
        !!errors.slug,
      ),
      ...(errors.slug ? [shapeOf('field-error', { id: 'slug-error' })] : []),
      shapeOf('field-description', { id: 'slug-description' }),
      ...(errors.sport ? [shapeOf('field-error', { id: 'sport-error' }, 'mt-2')] : []),
      {
        tag: 'fieldset',
        classes: ['border-border', 'border-t', 'pt-5'],
        attributes: { 'data-slot': 'field-set' },
      },
      shapeOf('field-set', {
        id: 'locations',
        'aria-describedby': errors.locations
          ? 'locations-description locations-error'
          : 'locations-description',
        ...(errors.locations ? { 'data-invalid': 'true' } : {}),
      }),
      shapeOf(
        'field-legend',
        { 'data-variant': 'label' },
        errors.locations ? 'text-destructive' : '',
      ),
      shapeOf('field-description', { id: 'locations-description' }, '-mt-1.5'),
      ...[1, 2, 3].flatMap((n) => [
        {
          ...fieldShape(false, 'horizontal'),
          attributes: {
            ...fieldShape(false, 'horizontal').attributes,
            ...(errors.locations ? { 'data-matches-spartan-invalid': 'true' } : {}),
          },
        },
        shapeOf('field-content'),
        shapeOf('field-label', { for: `location-${n}` }),
      ]),
      ...(errors.locations ? [shapeOf('field-error', { id: 'locations-error' })] : []),
    ];

    it('draws the same elements, class sets, and attributes when valid', async () => {
      await openForm([]);
      expect(formShapes(withoutDivisionFields())).toEqual(shapes({}));
    });

    it('marks Name, Web address, Sport, and Locations invalid and ties each error to its field after an empty submit', async () => {
      await openForm([]);
      await submit();
      expect(formShapes(withoutDivisionFields())).toEqual(
        shapes({ name: true, slug: true, sport: true, locations: true }),
      );
    });

    it('marks only Web address when the server says the address is taken', async () => {
      await openForm([]);
      await fill();
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: LEAGUE_MESSAGES.slugTaken('sunday-reverse-coed-4s'),
        }),
      );
      await o.flush();
      expect(formShapes(withoutDivisionFields())).toEqual(shapes({ slug: true }));
    });

    it('draws the chip group error with the field error classes, its role, and its slot', async () => {
      await openForm([]);
      await submit();
      const chipError = document.querySelector('#sport-error')!;
      expect(chipError.getAttribute('data-slot')).toBe('field-error');
      expect(chipError.getAttribute('role')).toBe('alert');
      expect(tokens(chipError.getAttribute('class') ?? '')).toEqual(
        tokens(`${ERROR_CLASSES} mt-2`),
      );
    });

    it('keeps the Web address children in the order label, input, status, error, description', async () => {
      await openForm([]);
      await submit();
      const field = input('slug').closest('[data-slot="field"]')!;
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
});

describeCreatePanel('AdminLeagues: the create panel', {
  component: AdminLeagues,
  path: 'leagues',
  kind: 'league',
  noun: 'league',
  list: LIST_LEAGUES,
});

describeOfflineTab('AdminLeagues offline', {
  routes: ROUTES,
  url: URL,
  current: 'Leagues',
  title: 'Leagues | Coastal Bend Rec Club | Omni League',
  bar: 'Leagues',
  retryHref: URL,
  loading: loadingStatus('Loading the leagues.'),
  answers: { [LIST_LEAGUES]: LEAGUES, [LIST_FOR_ADMIN]: COASTAL_LOCATIONS },
});
