import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { ConvexError } from 'convex/values';
import { TOURNAMENT_MESSAGES } from '../../../../convex/lib/tournamentInput';
import { ConvexOfflineError } from '../../core/data/convex';
import { AVAILABILITY_PAUSE_MS } from '../../core/forms/slug-availability';
import { expectBadgeSize } from '../../ui/testing/badge';
import { expectBar } from '../../shell/testing/bar-title';
import { expectBareCards } from '../../ui/testing/card';
import { expectSkeletonBoxes } from '../../ui/testing/skeleton-boxes';
import { stubSelectBrowserApis } from '../../ui/testing/select-browser-apis';
import { openSelect, selectOptions } from '../../ui/testing/select-driver';
import { expectPendingSpinner } from '../../ui/testing/spinner';
import { AdminArea } from './admin-area';
import { AdminTournaments } from './admin-tournaments';
import { PRIMARY_BUTTON } from './button-classes';
import {
  adminRoutes,
  COASTAL,
  COASTAL_LOCATIONS,
  GET_ADMIN_CONTEXT,
  LIST_FOR_ADMIN,
  openAdmin,
  text,
  expectPageAndShellSubscriptions,
  forbiddenError,
  PUBLISHABLE_TYPES,
} from './testing/admin-harness';
import { describeCreatePanel } from './testing/create-panel-tab';
import { describeOfflineTab, loadingStatus } from './testing/offline-tab';
import { errorsAfterLeaving } from './testing/errors-after-leaving';

const ROUTES = adminRoutes(AdminArea, [{ path: 'tournaments', component: AdminTournaments }]);
const URL = `/app/organizations/${COASTAL.slug}/tournaments`;
const LIST_TOURNAMENTS = 'tournaments:listForOrganization';
const CREATE = 'tournaments:create';
const IS_AVAILABLE = 'tournaments:isSlugAvailable';
const GET_FOR_COPY = 'tournaments:getForCopy';
const GET_PRICING = 'tournaments:getPricing';
const tokens = (value: string) => value.split(' ').sort();

const TOURNAMENTS = [
  {
    tournamentId: 'tn_spring',
    name: 'Spring Open',
    slug: 'spring-open',
    startDate: '2027-04-10',
    endDate: '2027-04-10',
    status: 'published',
    sport: 'beachVolleyball',
    locations: [{ locationId: 'loc_pelican', name: 'Pelican Shoals Sand Courts' }],
  },
  {
    tournamentId: 'tn_winter',
    name: 'Winter Doubles Classic',
    slug: 'winter-doubles-classic',
    startDate: '2027-01-16',
    endDate: '2027-01-17',
    status: 'draft',
    sport: 'beachVolleyball',
    locations: [{ locationId: 'loc_pelican', name: 'Pelican Shoals Sand Courts' }],
  },
];

describe('AdminTournaments', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  stubSelectBrowserApis();

  async function open(
    tournaments?: unknown[],
    locations: unknown[] | null = COASTAL_LOCATIONS,
    url = URL,
  ) {
    o = await openAdmin(ROUTES, url);
    page = o.page;
    o.acceptToken();
    o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
    await o.flush();
    if (tournaments) o.subscription(LIST_TOURNAMENTS)!.emit(tournaments);
    if (locations) o.subscription(LIST_FOR_ADMIN)!.emit(locations);
    await o.flush();
  }

  const createButton = () =>
    [...document.querySelectorAll<HTMLButtonElement>('main button')].find(
      (button) => text(button) === 'Create a tournament',
    )!;

  async function openForm(...args: Parameters<typeof open>) {
    await open(...args);
    createButton().click();
    await o.flush();
  }

  const input = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!;
  const form = () => document.querySelector<HTMLFormElement>('#create-tournament form')!;
  const submitButton = () => form().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const items = () => [...document.querySelectorAll<HTMLElement>('#tournaments-list > li')];
  const error = (id: string) => text(document.querySelector(`#${id}-error`)) ?? null;
  const calls = () => o.convex.calls.map((c) => [c.name, c.args]);
  const location = (n: number) => document.querySelector<HTMLButtonElement>(`#location-${n}`)!;

  async function type(id: string, value: string) {
    const element = input(id);
    element.value = value;
    element.dispatchEvent(new Event('input'));
    await o.harness.fixture.whenStable();
  }

  async function leave(id: string) {
    input(id).dispatchEvent(new Event('blur'));
    await o.harness.fixture.whenStable();
  }

  async function choose(id: string) {
    input(id).click();
    await o.harness.fixture.whenStable();
  }

  async function submit() {
    submitButton().click();
    await o.flush();
  }

  async function fill() {
    await type('name', 'Winter Doubles Classic');
    await choose('sport-beachVolleyball');
    await choose('format-2');
    await choose('level-open');
    location(1).click();
    await type('start-date', '2027-01-16');
    await type('end-date', '2027-01-17');
    await type('registration-deadline', '2027-01-09');
    await type('maximum-teams', '16');
  }

  const VALID_ARGS = {
    organizationId: COASTAL.organizationId,
    name: 'Winter Doubles Classic',
    slug: 'winter-doubles-classic',
    sport: 'beachVolleyball',
    locationIds: ['loc_pelican'],
    gender: 'coed',
    playersPerSide: 2,
    level: 'open',
    ageGroup: 'adult',
    startDate: '2027-01-16',
    endDate: '2027-01-17',
    registrationDeadline: '2027-01-09',
    maximumTeams: 16,
  };

  describe('the page', () => {
    it('asks tournaments.listForOrganization and locations.listForAdmin with the organization id, only after the context says ready', async () => {
      await open();
      expectPageAndShellSubscriptions(o.convex, [
        [GET_ADMIN_CONTEXT, { slug: COASTAL.slug }],
        [LIST_TOURNAMENTS, { organizationId: COASTAL.organizationId, withArchived: true }],
        [LIST_FOR_ADMIN, { organizationId: COASTAL.organizationId }],
        [PUBLISHABLE_TYPES, {}],
      ]);
    });

    it('asks tournaments.getPricing once the form is open', async () => {
      await openForm([]);
      expect(o.subscription(GET_PRICING)!.args).toEqual({
        organizationId: COASTAL.organizationId,
      });
    });

    it('asks for nothing when the caller has no access', async () => {
      o = await openAdmin(ROUTES, URL);
      o.acceptToken();
      o.subscription(GET_ADMIN_CONTEXT)!.fail(forbiddenError());
      await o.flush();
      expect(o.convex.activeSubscriptions.map((s) => s.name)).not.toContain(LIST_TOURNAMENTS);
      expect(o.page.querySelector('#tournaments-list')).toBeNull();
      expect(o.page.querySelector('#create-tournament')).toBeNull();
    });

    it('has the organization, the h1, the sentence, and the title', async () => {
      await open([]);
      const main = document.querySelector('main')!;
      expect(text(main.querySelector('p.text-sm.font-medium'))).toBe('Coastal Bend Rec Club');
      expect(document.querySelectorAll('h1')).toHaveLength(1);
      expect(text(main.querySelector('h1'))).toBe('Tournaments');
      expect(text(main.querySelector('h1 + p'))).toBe(
        'A tournament is a one-time event with a bracket. Drafts are visible only to your staff.',
      );
      expect(TestBed.inject(Title).getTitle()).toBe(
        'Tournaments | Coastal Bend Rec Club | Omni League',
      );
      expectBar(page, 'Tournaments');
    });

    it('draws the list as a bare helm card, at full width', async () => {
      await open([]);
      expectBareCards(document.querySelector('main')!, ['mt-6 overflow-hidden']);
    });

    it('loading: skeleton rows and a polite status', async () => {
      await open(undefined, null);
      const panel = document.querySelector('section[aria-labelledby="tournaments-heading"]')!;
      expect(text(panel.querySelector('[role="status"]'))).toBe('Loading the tournaments.');
      expect(panel.querySelector('ul')).toBeNull();
      expect(panel.querySelectorAll('[aria-hidden="true"].divide-y > div')).toHaveLength(3);
      expectSkeletonBoxes(panel, { 'rounded-full': 6, 'rounded-lg': 2, 'rounded-md': 6 });
    });

    it('empty: says what will appear', async () => {
      await open([]);
      const panel = document.querySelector('section[aria-labelledby="tournaments-heading"]')!;
      expect(text(panel.querySelector('p.font-medium'))).toBe('No tournaments yet');
      expect(text(panel)).toContain('Create a tournament to run a one-time event with a bracket.');
      expect(panel.querySelector('ul')).toBeNull();
    });

    it('populated: a row per tournament with its name, dates, and Draft or Published', async () => {
      vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-02T18:00:00Z'));
      await open(TOURNAMENTS);
      expect(items().map((li) => text(li.querySelector('h3')))).toEqual([
        'Spring Open',
        'Winter Doubles Classic',
      ]);
      const badges = (li: HTMLElement) =>
        [...li.querySelectorAll('[data-slot="badge"]')].map((b) => [
          b.getAttribute('data-variant'),
          text(b),
        ]);
      expect(badges(items()[0])).toEqual([['secondary', 'Published']]);
      expect(badges(items()[1])).toEqual([['outline', 'Draft']]);
      for (const badge of document.querySelectorAll('[data-slot="badge"]')) {
        expectBadgeSize(badge, 'default');
      }
      expect(text(items()[0].querySelector('p'))).toBe('Dates: Apr 10, 2027');
      expect(text(items()[1].querySelector('p'))).toBe('Dates: Jan 16 – Jan 17, 2027');
    });

    it('links each row’s name to its management page', async () => {
      await open(TOURNAMENTS);
      expect(
        items().map((li) => [
          text(li.querySelector('h3 a')),
          li.querySelector('h3 a')!.getAttribute('href'),
        ]),
      ).toEqual([
        ['Spring Open', `/app/organizations/${COASTAL.slug}/tournaments/spring-open`],
        [
          'Winter Doubles Classic',
          `/app/organizations/${COASTAL.slug}/tournaments/winter-doubles-classic`,
        ],
      ]);
    });

    it('a failed list shows the destructive alert, never the error message', async () => {
      await open(undefined, COASTAL_LOCATIONS);
      o.subscription(LIST_TOURNAMENTS)!.fail(new Error('Server Error: secret'));
      await o.flush();
      const alert = document.querySelector(
        'section[aria-labelledby="tournaments-heading"] [role="alert"]',
      );
      expect(text(alert)).toBe(
        'The tournaments could not be loaded. Check your connection and try again.',
      );
      expect(document.body.textContent).not.toContain('secret');
    });

    it('lists a tournament created elsewhere at once (the list is live)', async () => {
      await open(TOURNAMENTS.slice(0, 1));
      o.subscription(LIST_TOURNAMENTS)!.emit(TOURNAMENTS);
      await o.flush();
      expect(items()).toHaveLength(2);
    });
  });

  describe('the form', () => {
    it('has Name, Web address, Sport, the division, Locations, the dates, and Maximum teams, and no minimum roster size', async () => {
      await openForm([]);
      await choose('sport-beachVolleyball');
      const labels = [...form().querySelectorAll('label, legend')].map((element) => text(element));
      for (const label of [
        'Name',
        'Web address',
        'Sport',
        'Gender',
        'Format',
        'Level',
        'Age group',
        'Locations',
        'Start date',
        'End date',
        'Registration deadline',
        'Maximum teams',
      ]) {
        expect(labels, label).toContain(label);
      }
      expect(form().textContent).not.toContain('Minimum roster size');
      expect(form().textContent).not.toContain('Raise the minimum');
    });

    it('names the tournament, not the league, in the division fields', async () => {
      await openForm([]);
      await choose('sport-beachVolleyball');
      const division = text(form().querySelector('app-league-division-fields'));
      expect(division).toContain('Adult unless the tournament is for an age bracket');
      expect(division).not.toContain('league');
    });

    it('shows the only location checked, so a valid form needs no tick', async () => {
      await openForm([], COASTAL_LOCATIONS.slice(0, 1));
      expect(location(1).getAttribute('aria-checked')).toBe('true');
    });

    it('with two or more locations none is checked', async () => {
      await openForm([]);
      expect(location(1).getAttribute('aria-checked')).toBe('false');
    });

    it('typing a name fills Web address from it until Web address is edited', async () => {
      await openForm([]);
      await type('name', 'Winter Doubles Classic');
      expect(input('slug').value).toBe('winter-doubles-classic');
      await type('slug', 'winter-classic');
      await type('name', 'Winter Doubles Classic 2027');
      expect(input('slug').value).toBe('winter-classic');
    });

    describe('checking a field when the user leaves it', () => {
      it('shows an end date before the start, under the end date, with the shared message', async () => {
        await openForm([]);
        await type('start-date', '2027-01-16');
        await type('end-date', '2027-01-15');
        expect(error('end-date')).toBeNull();
        await leave('end-date');
        expect(error('end-date')).toBe(TOURNAMENT_MESSAGES.endBeforeStart);
        expect(input('end-date').getAttribute('aria-invalid')).toBe('true');
        expect(input('end-date').getAttribute('aria-describedby')).toContain('end-date-error');
        await type('end-date', '2027-01-17');
        expect(error('end-date')).toBeNull();
      });

      it('shows a deadline after the start, naming the start date', async () => {
        await openForm([]);
        await type('start-date', '2027-01-16');
        await type('registration-deadline', '2027-01-17');
        await leave('registration-deadline');
        expect(error('registration-deadline')).toBe(
          'The registration deadline must be on or before the start date, Jan 16, 2027.',
        );
      });

      it('accepts a deadline on the start date, and a blank end date', async () => {
        await openForm([]);
        await type('start-date', '2027-01-16');
        await type('registration-deadline', '2027-01-16');
        await leave('registration-deadline');
        await leave('end-date');
        expect(error('registration-deadline')).toBeNull();
        expect(error('end-date')).toBeNull();
      });

      it.each(['1', '129', '2.5', 'many'])(
        'shows %s as a maximum outside 2 to 128',
        async (value) => {
          await openForm([]);
          await type('maximum-teams', value);
          await leave('maximum-teams');
          expect(error('maximum-teams')).toBe(TOURNAMENT_MESSAGES.maximumTeamsInvalid);
        },
      );

      it('accepts 2 and 128', async () => {
        await openForm([]);
        for (const value of ['2', '128']) {
          await type('maximum-teams', value);
          await leave('maximum-teams');
          expect(error('maximum-teams')).toBeNull();
        }
      });

      it('shows nothing while the user types a partial value, and nothing for a field never changed', async () => {
        await openForm([]);
        await type('maximum-teams', '1');
        expect(error('maximum-teams')).toBeNull();
        await leave('start-date');
        expect(error('start-date')).toBeNull();
      });

      it('clears the error on the keystroke that makes the value valid', async () => {
        await openForm([]);
        await type('maximum-teams', '1');
        await leave('maximum-teams');
        expect(error('maximum-teams')).not.toBeNull();
        await type('maximum-teams', '12');
        expect(error('maximum-teams')).toBeNull();
      });
    });

    it('submitted empty: every message, focus on Name, nothing sent', async () => {
      await openForm([]);
      await submit();
      expect(o.convex.calls).toEqual([]);
      expect(error('name')).toBe(TOURNAMENT_MESSAGES.nameEmpty);
      expect(error('slug')).toBe(TOURNAMENT_MESSAGES.slugEmpty);
      expect(document.querySelector('#sport-error')).not.toBeNull();
      expect(error('start-date')).toBe('Enter the start date.');
      expect(error('registration-deadline')).toBe('Enter the registration deadline.');
      expect(error('maximum-teams')).toBe(TOURNAMENT_MESSAGES.maximumTeamsEmpty);
      expect(document.activeElement).toBe(input('name'));
    });

    it('focus goes to the first invalid field: the web address, the sport, then the start date', async () => {
      await openForm([]);
      await type('name', 'Winter Doubles Classic');
      await type('slug', '');
      await submit();
      expect(document.activeElement).toBe(input('slug'));
      await type('slug', 'winter-doubles-classic');
      await submit();
      expect(document.activeElement).toBe(input('sport-beachVolleyball'));
      await choose('sport-beachVolleyball');
      await choose('format-2');
      location(1).click();
      await submit();
      expect(document.activeElement).toBe(input('start-date'));
    });

    it('sends the values, with no end date when it is blank, as a number for the maximum; while in flight the button says so', async () => {
      await openForm([]);
      await fill();
      await type('name', '  Winter Doubles Classic ');
      await type('end-date', '');
      await submit();
      const oneDay: Partial<typeof VALID_ARGS> = { ...VALID_ARGS };
      delete oneDay.endDate;
      expect(calls()).toEqual([[CREATE, oneDay]]);
      expect(text(submitButton())).toBe('Creating tournament…');
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
      expect(submitButton().disabled).toBe(false);
      expectPendingSpinner(submitButton());
      expect(text(form().querySelector('p[role="status"].sr-only'))).toBe(
        'Creating the tournament.',
      );
      await submit();
      expect(o.convex.calls).toHaveLength(1);
      expect(tokens(submitButton().className)).toEqual(
        expect.arrayContaining(tokens(PRIMARY_BUTTON)),
      );
    });

    it('sends the end date when there is one', async () => {
      await openForm([]);
      await fill();
      await submit();
      expect(calls()).toEqual([[CREATE, VALID_ARGS]]);
    });

    const notice = () => document.querySelector<HTMLElement>('main [data-slot="alert"]');

    async function created() {
      await fill();
      await submit();
      o.convex.calls[0].resolve({ tournamentId: 'tn_new' });
      await o.flush();
    }

    it('on success: the panel closes, and the list says "<name> created. It stays a draft until you publish it."', async () => {
      await openForm([]);
      await created();
      expect(form()).toBeNull();
      expect(notice()!.getAttribute('role')).toBe('status');
      expect(text(notice()!.querySelector('[data-slot="alert-title"]'))).toBe(
        'Winter Doubles Classic created.',
      );
      expect(text(notice()!.querySelector('[data-slot="alert-description"]'))).toBe(
        'It stays a draft until you publish it. Open Winter Doubles Classic',
      );
      expect(notice()!.querySelector('a')!.getAttribute('href')).toBe(
        `/app/organizations/${COASTAL.slug}/tournaments/winter-doubles-classic`,
      );
      expect(document.activeElement).toBe(createButton());
    });

    it('drops the notice on the next press of the button, which opens an empty form', async () => {
      await openForm([]);
      await created();
      createButton().click();
      await o.flush();
      expect(notice()).toBeNull();
      for (const id of ['name', 'slug', 'start-date', 'maximum-teams']) {
        expect(input(id).value, id).toBe('');
      }
    });

    it('a failure after the user has left the page does nothing', async () => {
      await openForm([]);
      await fill();
      await submit();
      expect(await errorsAfterLeaving(o)).toEqual([]);
    });

    it('stays open while the tournament is being created', async () => {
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

    it('the server refusing the address shows the shared message with the address in bold, focus on Web address, and every value kept', async () => {
      await openForm([]);
      await fill();
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: TOURNAMENT_MESSAGES.slugTaken('winter-doubles-classic'),
        }),
      );
      await o.flush();
      expect(error('slug')).toBe(
        'winter-doubles-classic is already taken. Choose another web address.',
      );
      expect(document.querySelector('#slug-error strong')?.textContent).toBe(
        'winter-doubles-classic',
      );
      expect(document.activeElement).toBe(input('slug'));
      expect(input('name').value).toBe('Winter Doubles Classic');
      expect(input('start-date').value).toBe('2027-01-16');
      expect(input('maximum-teams').value).toBe('16');
      await type('slug', 'winter-doubles-classic-b');
      expect(error('slug')).toBeNull();
    });

    it('the server refusing a date shows its message under that field, focus on it, values kept', async () => {
      await openForm([]);
      await fill();
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'endDate',
          code: 'endBeforeStart',
          message: TOURNAMENT_MESSAGES.endBeforeStart,
        }),
      );
      await o.flush();
      expect(error('end-date')).toBe(TOURNAMENT_MESSAGES.endBeforeStart);
      expect(document.activeElement).toBe(input('end-date'));
      expect(input('name').value).toBe('Winter Doubles Classic');
    });

    it('any other failure shows the form alert, titled and with what to do, focuses it, and keeps every value', async () => {
      await openForm([]);
      await fill();
      await submit();
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      const alert = form().querySelector<HTMLElement>('[role="alert"][data-slot="alert"]')!;
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        'The tournament could not be created.',
      );
      expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(
        'Check your connection and try again.',
      );
      expect(document.body.textContent).not.toContain('secret');
      expect(document.activeElement).toBe(alert);
      expect(input('name').value).toBe('Winter Doubles Classic');
      expect(input('end-date').value).toBe('2027-01-17');
      expect(input('maximum-teams').value).toBe('16');
      expect(text(submitButton())).toBe('Create draft tournament');
    });

    it('a refusal from the adapter at call time (offline) shows the offline alert and keeps every value', async () => {
      await openForm([]);
      await fill();
      await submit();
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(form().querySelector('[data-slot="alert"]'))).toBe(
        "You're offline. Nothing was sent. Your details are still here. Try again when you're connected.",
      );
      expect(input('name').value).toBe('Winter Doubles Classic');
      expect(input('maximum-teams').value).toBe('16');
    });

    describe('offline', () => {
      afterEach(() => vi.restoreAllMocks());

      it('the button looks disabled but stays focusable, and a press shows the offline alert and sends nothing', async () => {
        await openForm([]);
        await fill();
        vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
        window.dispatchEvent(new Event('offline'));
        TestBed.tick();
        await o.harness.fixture.whenStable();
        expect(submitButton().getAttribute('aria-disabled')).toBe('true');
        expect(submitButton().classList.contains('opacity-50')).toBe(true);
        expect(submitButton().hasAttribute('disabled')).toBe(false);
        await submit();
        expect(o.convex.calls).toEqual([]);
        const box = form().querySelector<HTMLElement>('[data-slot="alert"]')!;
        expect(text(box.querySelector('[data-slot="alert-title"]'))).toBe(
          "You're offline. Nothing was sent.",
        );
        expect(input('name').value).toBe('Winter Doubles Classic');
      });
    });
  });

  describe('the prices', () => {
    const teamPriceError = 'Use $0 for no team price, or at least $8.50.';
    const hint = () => text(form().querySelector('#prices-hint'));
    const description = (id: string) => text(form().querySelector(`#${id}-description`));

    async function openPriced(pricing: unknown = { available: true, floorCents: 200 }) {
      await openForm(TOURNAMENTS);
      o.subscription(GET_PRICING)!.emit(pricing);
      await o.flush();
    }

    it('names the lowest prices, the team’s from the format, and what a free tournament costs', async () => {
      await openPriced();
      expect(hint()).toBe(
        'Free tournaments: your organization is billed $2.00 per rostered player.',
      );
      expect(description('team-price')).toBe('Blank for none.');
      expect(description('player-price')).toBe('Blank for none, or at least $2.50.');
      await choose('sport-beachVolleyball');
      await choose('format-2');
      expect(description('team-price')).toBe('Blank for none, or at least $4.50.');
    });

    it('sends each price in cents, and leaves a blank one out', async () => {
      await openPriced();
      await fill();
      await type('team-price', '80');
      await submit();
      expect(calls()).toEqual([['tournaments:create', { ...VALID_ARGS, teamPriceCents: 8000 }]]);
    });

    it('a price the format allows shows its error as soon as a larger format is chosen', async () => {
      await openPriced();
      await fill();
      await type('team-price', '4.50');
      await leave('team-price');
      expect(error('team-price')).toBeNull();
      await choose('format-4');
      expect(error('team-price')).toBe(teamPriceError);
      await submit();
      expect(document.activeElement).toBe(input('team-price'));
      expect(calls()).toEqual([]);
      await choose('format-2');
      expect(error('team-price')).toBeNull();
    });

    it('the server refusing a price shows its message under that field, focused, values kept', async () => {
      await openPriced();
      await fill();
      await type('team-price', '80');
      await submit();
      const message = 'Use $0 for no team price, or at least $90.50.';
      o.convex.calls[0].reject(
        new ConvexError({ field: 'teamPrice', code: 'priceBelowMinimum', message }),
      );
      await o.flush();
      expect(error('team-price')).toBe(message);
      expect(document.activeElement).toBe(input('team-price'));
      expect(input('team-price').value).toBe('80');
    });

    it('the server refusing the payment settings says so, not to check the connection', async () => {
      await openPriced();
      await fill();
      await type('team-price', '80');
      await submit();
      o.convex.calls[0].reject(new ConvexError({ code: 'fee_settings_unset' }));
      await o.flush();
      expect(text(form().querySelector('[role="alert"]'))).toBe(
        "The tournament could not be created. Payment settings aren't ready, so prices can't be set yet. Try again later.",
      );
    });

    it.each([
      ['are not ready', () => o.subscription(GET_PRICING)!.emit({ available: false })],
      ['fail to load', () => o.subscription(GET_PRICING)!.fail(new Error('Server Error'))],
    ])(
      'payment settings that %s: blank, disabled fields that say why, and the form still creates with no price',
      async (_, answerPricing) => {
        await openForm(TOURNAMENTS);
        await type('team-price', '80');
        answerPricing();
        await o.flush();
        expect(hint()).toBe(
          "Payment settings aren't ready, so prices can't be set yet. Try again later.",
        );
        for (const id of ['team-price', 'player-price']) {
          expect([input(id).disabled, input(id).value], id).toEqual([true, '']);
        }
        await fill();
        await submit();
        expect(calls()).toEqual([['tournaments:create', VALID_ARGS]]);
      },
    );
  });

  describe('filling the division from the name', () => {
    const divisionStatus = () =>
      text(form().querySelector('fieldset [role="status"]:not(.sr-only)'));

    it('chooses Coed, 2v2, Rec, and U14 from Co-Rec U14 2s, and names all four in the status', async () => {
      await openForm([]);
      await choose('sport-beachVolleyball');
      await type('name', 'Co-Rec U14 2s');
      await leave('name');
      expect(input('gender-coed').checked).toBe(true);
      expect(input('format-2').checked).toBe(true);
      expect(input('level-rec').checked).toBe(true);
      expect(text(document.querySelector<HTMLButtonElement>('button#age-group'))).toBe('U14');
      expect(divisionStatus()).toBe(
        'Gender, format, level, and age group were filled in from the name. Change any that are wrong.',
      );
    });

    it('shows Age group and Filters as as helm selects, each named by its label', async () => {
      await openForm([]);
      await choose('sport-beachVolleyball');
      const age = document.querySelector<HTMLButtonElement>('button#age-group')!;
      expect(age.getAttribute('role')).toBe('combobox');
      expect(text(document.querySelector('label[for="age-group"]'))).toBe('Age group');
      expect(document.querySelector('select')).toBeNull();

      document.querySelector<HTMLButtonElement>('button[aria-controls="custom-level"]')!.click();
      await o.flush();
      const standard = document.querySelector<HTMLButtonElement>('button#custom-level-maps')!;
      expect(standard.getAttribute('role')).toBe('combobox');
      expect(text(document.querySelector('label[for="custom-level-maps"]'))).toBe('Filters as');
      expect(text(standard)).toBe('Choose a standard level');
      expect(text(document.querySelector('#custom-level-maps-description'))).toBe(
        'Players who filter for this standard level find your tournament.',
      );
      await openSelect(standard, () => o.harness.fixture.whenStable());
      expect(selectOptions().map((option) => text(option))).toEqual([
        'Rec',
        'B',
        'BB',
        'A',
        'AA',
        'Open',
      ]);
    });

    it('sends the age group the name filled', async () => {
      await openForm([]);
      await choose('sport-beachVolleyball');
      location(1).click();
      await type('name', 'Co-Rec U14 2s');
      await leave('name');
      await type('start-date', '2027-01-16');
      await type('end-date', '2027-01-17');
      await type('registration-deadline', '2027-01-09');
      await type('maximum-teams', '16');
      await submit();
      expect(o.convex.calls.find((c) => c.name === CREATE)!.args).toMatchObject({
        gender: 'coed',
        playersPerSide: 2,
        level: 'rec',
        ageGroup: 'u14',
      });
    });
  });

  describe('copying a tournament', () => {
    const COPY_URL = `${URL}?copyOf=winter-doubles-classic#create-tournament`;
    const COPY = {
      name: 'Winter Doubles Classic',
      slug: 'winter-doubles-classic-2',
      sport: 'beachVolleyball',
      locationIds: ['loc_pelican'],
      gender: 'coed',
      playersPerSide: 2,
      level: 'open',
      ageGroup: 'adult',
      maximumTeams: 16,
      structure: 'bracket',
      bracketType: 'single',
    };
    const copySubscription = () => o.subscription(GET_FOR_COPY);
    const note = () => form().querySelector<HTMLElement>('[data-slot="copy-note"]');
    const divisionStatus = () =>
      text(form().querySelector('fieldset [role="status"]:not(.sr-only)'));
    const panel = () => document.querySelector<HTMLElement>('#create-tournament')!;

    async function openCopy(source?: unknown, url = COPY_URL) {
      await open(TOURNAMENTS, COASTAL_LOCATIONS, url);
      if (source !== undefined) copySubscription()!.emit(source);
      await o.flush();
    }

    it('asks tournaments.getForCopy with the organization slug and the copyOf web address', async () => {
      await openCopy();
      expect(copySubscription()!.args).toEqual({
        organizationSlug: COASTAL.slug,
        slug: 'winter-doubles-classic',
      });
    });

    it('opens the panel once the source has answered too', async () => {
      await openCopy();
      expect(panel()).toBeNull();
      copySubscription()!.emit(COPY);
      await o.flush();
      expect(document.activeElement).toBe(input('name'));
    });

    it('pressed while the source loads, the fields wait behind a skeleton with a polite status', async () => {
      await open(TOURNAMENTS, null, COPY_URL);
      createButton().click();
      o.subscription(LIST_FOR_ADMIN)!.emit(COASTAL_LOCATIONS);
      await o.flush();
      expect(form()).toBeNull();
      expect(text(panel().querySelector('[role="status"]'))).toBe(
        'Loading the tournament to copy.',
      );
      expect(panel().querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
      copySubscription()!.emit(COPY);
      await o.flush();
      expect(panel().querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(input('name').value).toBe('Winter Doubles Classic');
      expect(document.activeElement).toBe(input('name'));
    });

    it('fills the name, the next free web address, the sport, the division, the location, and the maximum, and leaves the dates blank', async () => {
      await openCopy(COPY);
      expect(input('name').value).toBe('Winter Doubles Classic');
      expect(input('slug').value).toBe('winter-doubles-classic-2');
      expect(input('sport-beachVolleyball').checked).toBe(true);
      expect(input('format-2').checked).toBe(true);
      expect(input('level-open').checked).toBe(true);
      expect(location(1).getAttribute('aria-checked')).toBe('true');
      expect(location(2).getAttribute('aria-checked')).toBe('false');
      expect(input('maximum-teams').value).toBe('16');
      for (const id of ['start-date', 'end-date', 'registration-deadline']) {
        expect(input(id).value, id).toBe('');
      }
      for (const id of ['name', 'slug']) expect(error(id), id).toBeNull();
    });

    it('starts with the prices of the source, and the new tournament sends them', async () => {
      await openCopy({ ...COPY, teamPriceCents: 8000, playerPriceCents: 4050 });
      expect([input('team-price').value, input('player-price').value]).toEqual(['80', '40.50']);
      await type('start-date', '2027-02-13');
      await type('registration-deadline', '2027-02-06');
      await submit();
      expect(calls()[0][1]).toMatchObject({ teamPriceCents: 8000, playerPriceCents: 4050 });
    });

    it('says what was copied and what was not, above the fields', async () => {
      await openCopy(COPY);
      expect(text(note())).toBe(
        'Copied from Winter Doubles Classic. Enter the dates and the registration deadline. Teams, the bracket, and results are not copied.',
      );
    });

    it('requires the dates: a submit shows their messages, focuses the start date, and sends nothing', async () => {
      await openCopy(COPY);
      await submit();
      expect(error('start-date')).toBe('Enter the start date.');
      expect(error('registration-deadline')).not.toBeNull();
      expect(document.activeElement).toBe(input('start-date'));
      expect(calls().filter(([name]) => name === CREATE)).toEqual([]);
    });

    it('creates a new draft from the copy once the dates are entered, with the offered address', async () => {
      await openCopy(COPY);
      await type('start-date', '2028-01-15');
      await type('registration-deadline', '2028-01-08');
      await submit();
      expect(calls().filter(([name]) => name === CREATE)).toEqual([
        [
          CREATE,
          {
            organizationId: COASTAL.organizationId,
            name: 'Winter Doubles Classic',
            slug: 'winter-doubles-classic-2',
            sport: 'beachVolleyball',
            locationIds: ['loc_pelican'],
            gender: 'coed',
            playersPerSide: 2,
            level: 'open',
            ageGroup: 'adult',
            startDate: '2028-01-15',
            registrationDeadline: '2028-01-08',
            maximumTeams: 16,
          },
        ],
      ]);
    });

    it('sends the structure of a Pools, then bracket source, so the copy plays pools too', async () => {
      await openCopy({ ...COPY, structure: 'pools' });
      await type('start-date', '2028-01-15');
      await type('registration-deadline', '2028-01-08');
      await submit();
      expect(calls().filter(([name]) => name === CREATE)).toEqual([
        [CREATE, expect.objectContaining({ structure: 'pools', name: 'Winter Doubles Classic' })],
      ]);
    });

    it('sends the bracket type and grand final of a Double elimination source, so the copy plays double too', async () => {
      await openCopy({ ...COPY, bracketType: 'double', grandFinal: 'single' });
      await type('start-date', '2028-01-15');
      await type('registration-deadline', '2028-01-08');
      await submit();
      expect(calls().filter(([name]) => name === CREATE)).toEqual([
        [
          CREATE,
          expect.objectContaining({
            bracketType: 'double',
            grandFinal: 'single',
            name: 'Winter Doubles Classic',
          }),
        ],
      ]);
    });

    it('keeps the copied division when its name states another, on leaving Name and on submit', async () => {
      await openCopy({ ...COPY, name: 'Winter 4v4 BB Classic' });
      await leave('name');
      expect(input('format-2').checked).toBe(true);
      expect(input('level-open').checked).toBe(true);
      expect(divisionStatus()).toBe('');
      await type('start-date', '2028-01-15');
      await type('registration-deadline', '2028-01-08');
      await submit();
      expect(o.convex.calls.find((c) => c.name === CREATE)!.args).toMatchObject({
        name: 'Winter 4v4 BB Classic',
        playersPerSide: 2,
        level: 'open',
      });
    });

    it('fills the division from a new name that states one, once the copy is renamed', async () => {
      await openCopy(COPY);
      await type('name', 'Summer 4v4 BB Classic');
      await leave('name');
      expect(input('format-4').checked).toBe(true);
      expect(input('level-bb').checked).toBe(true);
      expect(divisionStatus()).toBe(
        'Format and level were filled in from the name. Change any that are wrong.',
      );
    });

    it('keeps a custom level, so the new tournament sends it', async () => {
      await openCopy({ ...COPY, level: 'rec', customLevelId: 'cl_sandy' });
      await type('start-date', '2028-01-15');
      await type('registration-deadline', '2028-01-08');
      await submit();
      expect(o.convex.calls.find((c) => c.name === CREATE)!.args).toMatchObject({
        level: 'rec',
        customLevelId: 'cl_sandy',
      });
    });

    it('renaming the copy updates its web address until the address is edited', async () => {
      await openCopy(COPY);
      await type('name', 'Winter Doubles Classic 2028');
      expect(input('slug').value).toBe('winter-doubles-classic-2028');
    });

    it('does not undo the user’s edits when the source answers again', async () => {
      await openCopy(COPY);
      await type('name', 'Spring Doubles');
      await type('maximum-teams', '8');
      copySubscription()!.emit({ ...COPY, maximumTeams: 32 });
      await o.flush();
      expect(input('name').value).toBe('Spring Doubles');
      expect(input('maximum-teams').value).toBe('8');
    });

    it('opens an empty form with no note and no alert for an unknown or another organization’s web address', async () => {
      await openCopy(null);
      expect(form()).not.toBeNull();
      expect(input('name').value).toBe('');
      expect(input('slug').value).toBe('');
      expect(input('maximum-teams').value).toBe('');
      expect(note()).toBeNull();
      expect(panel().querySelector('[role="alert"]')).toBeNull();
    });

    it('opens an empty form with an alert when the source fails to load, never the error message', async () => {
      await openCopy();
      copySubscription()!.fail(new Error('Server Error: secret'));
      await o.flush();
      expect(form()).not.toBeNull();
      expect(input('name').value).toBe('');
      expect(text(panel().querySelector('[role="alert"]'))).toBe(
        'The tournament to copy could not be loaded. The form is empty. Check your connection and reload to try again.',
      );
      expect(document.body.textContent).not.toContain('secret');
    });

    it('opens the panel for copyOf with no fragment too', async () => {
      await openCopy(COPY, `${URL}?copyOf=winter-doubles-classic`);
      expect(input('name').value).toBe('Winter Doubles Classic');
      expect(document.activeElement).toBe(input('name'));
    });

    it('opens the panel on "Add a location first" for copyOf when there is no location', async () => {
      await open(TOURNAMENTS, [], COPY_URL);
      expect(text(panel().querySelector('p.font-medium'))).toBe('Add a location first');
    });

    it('keeps the copy for the next opening after a close', async () => {
      await openCopy(COPY);
      document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
      await o.flush();
      expect(form()).toBeNull();
      createButton().click();
      await o.flush();
      expect(input('name').value).toBe('Winter Doubles Classic');
      expect(note()).not.toBeNull();
    });

    it('opens an empty form once the copy is created', async () => {
      await openCopy(COPY);
      await type('start-date', '2028-01-15');
      await type('registration-deadline', '2028-01-08');
      const replaced = vi.spyOn(TestBed.inject(Location), 'replaceState');
      await submit();
      o.convex.calls.find((c) => c.name === CREATE)!.resolve({ tournamentId: 'tn_new' });
      await o.flush();
      expect(TestBed.inject(Router).url).toBe(URL);
      expect(replaced.mock.calls.map(([path]) => path)).toEqual([URL]);
      createButton().click();
      await o.flush();
      expect(input('name').value).toBe('');
      expect(note()).toBeNull();
    });

    it('stays closed once closed when copyOf has no fragment and its answer comes later', async () => {
      await open(TOURNAMENTS, COASTAL_LOCATIONS, `${URL}?copyOf=winter-doubles-classic`);
      createButton().click();
      await o.flush();
      document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
      await o.flush();
      copySubscription()!.emit(COPY);
      await o.flush();
      expect(form()).toBeNull();
    });

    it('the plain Tournaments page has no note and an empty form', async () => {
      await openForm([]);
      expect(note()).toBeNull();
      expect(input('name').value).toBe('');
    });
  });

  describe('Web address availability', () => {
    const asked = () => o.convex.subscriptions.filter((s) => s.name === IS_AVAILABLE);
    const pause = async () => {
      await new Promise((resolve) => setTimeout(resolve, AVAILABILITY_PAUSE_MS + 50));
      await o.flush();
    };

    it('asks tournaments.isSlugAvailable with the organization id, and says Available', async () => {
      await openForm([]);
      await type('name', 'Winter Doubles Classic');
      await pause();
      expect(asked().at(-1)!.args).toEqual({
        organizationId: COASTAL.organizationId,
        slug: 'winter-doubles-classic',
      });
      asked().at(-1)!.emit(true);
      await o.flush();
      expect(text(document.querySelector('#slug-availability'))).toBe('Available');
    });

    it('says the address is taken, with the shared message, before a submit', async () => {
      await openForm([]);
      await type('name', 'Winter Doubles Classic');
      await pause();
      asked().at(-1)!.emit(false);
      await o.flush();
      expect(error('slug')).toBe(
        'winter-doubles-classic is already taken. Choose another web address.',
      );
      expect(calls()).toEqual([]);
    });

    it('keeps the Web address children in the order label, input, status, error, description', async () => {
      await openForm([]);
      const order = () =>
        [...input('slug').closest('[data-slot="field"]')!.children].map(
          (child) => child.getAttribute('data-slot') ?? child.tagName.toLowerCase(),
        );
      expect(order()).toEqual(['field-label', 'input', 'field-status', 'field-description']);
      await submit();
      expect(order()).toEqual([
        'field-label',
        'input',
        'field-status',
        'field-error',
        'field-description',
      ]);
      expect(document.querySelector('#slug-availability')?.getAttribute('role')).toBe('status');
    });

    it('ties the Web address input to its error first, then its description', async () => {
      await openForm([]);
      expect(input('slug').getAttribute('aria-describedby')).toBe('slug-description');
      await submit();
      expect(input('slug').getAttribute('aria-describedby')).toBe('slug-error slug-description');
    });

    it('names the web address status and error for the sticky footer to keep in view when the field takes focus', async () => {
      await openForm([]);
      expect(input('slug').dataset['keepInView']).toBe('slug-availability slug-error');
    });

    it('says the address is unique across leagues, tournaments, camps, and training programs', async () => {
      await openForm([]);
      expect(text(document.querySelector('#slug-description'))).toBe(
        '3 to 60 lowercase letters and digits, with single hyphens between them. Unique within Coastal Bend Rec Club, across its leagues, tournaments, camps, and training programs.',
      );
    });

    it('keeps the taken message, the same element with the same text, through the flight and the refusal', async () => {
      await openForm([]);
      await fill();
      await pause();
      asked().at(-1)!.emit(false);
      await o.flush();
      const shown = document.querySelector('#slug-error');
      const message = 'winter-doubles-classic is already taken. Choose another web address.';
      expect(error('slug')).toBe(message);
      await submit();
      expect(o.convex.calls).toHaveLength(1);
      expect(document.querySelector('#slug-error')).toBe(shown);
      expect(error('slug')).toBe(message);
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: TOURNAMENT_MESSAGES.slugTaken('winter-doubles-classic'),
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
      asked().at(-1)!.emit(true);
      await o.flush();
      expect(text(document.querySelector('#slug-availability'))).toBe('Available');
      await submit();
      expect(o.convex.calls).toHaveLength(1);
      expect(text(document.querySelector('#slug-availability'))).toBe('Available');
    });

    it('ignores an answer that turns taken in flight, in flight and after a success', async () => {
      await openForm([]);
      await fill();
      await pause();
      asked().at(-1)!.emit(true);
      await o.flush();
      await submit();
      asked().at(-1)!.emit(false);
      await o.flush();
      expect(document.querySelector('#slug-error')).toBeNull();
      expect(text(document.querySelector('#slug-availability'))).toBe('Available');
      o.convex.calls[0].resolve({ tournamentId: 'tn_new' });
      await o.flush();
      expect(document.querySelector('#slug-error')).toBeNull();
    });

    it('shows the live answer again once the create fails offline at call time', async () => {
      await openForm([]);
      await fill();
      await pause();
      asked().at(-1)!.emit(true);
      await o.flush();
      await submit();
      asked().at(-1)!.emit(false);
      await o.flush();
      expect(document.querySelector('#slug-error')).toBeNull();
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      expect(error('slug')).toBe(
        'winter-doubles-classic is already taken. Choose another web address.',
      );
    });

    it('shows the live answer again once the create fails with the failed alert', async () => {
      await openForm([]);
      await fill();
      await pause();
      asked().at(-1)!.emit(true);
      await o.flush();
      await submit();
      asked().at(-1)!.emit(false);
      await o.flush();
      expect(document.querySelector('#slug-error')).toBeNull();
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      expect(error('slug')).toBe(
        'winter-doubles-classic is already taken. Choose another web address.',
      );
    });
  });
});

describeCreatePanel('AdminTournaments: the create panel', {
  component: AdminTournaments,
  path: 'tournaments',
  kind: 'tournament',
  noun: 'tournament',
  list: LIST_TOURNAMENTS,
});

const TOURNAMENT_ANSWERS = { [LIST_TOURNAMENTS]: TOURNAMENTS, [LIST_FOR_ADMIN]: COASTAL_LOCATIONS };
const TOURNAMENTS_OFFLINE = {
  routes: ROUTES,
  current: 'Tournaments',
  title: 'Tournaments | Coastal Bend Rec Club | Omni League',
  bar: 'Tournaments',
  loading: loadingStatus('Loading the'),
};

describeOfflineTab('AdminTournaments offline', {
  ...TOURNAMENTS_OFFLINE,
  url: URL,
  retryHref: URL,
  answers: TOURNAMENT_ANSWERS,
});

describeOfflineTab('AdminTournaments offline at ?copyOf=', {
  ...TOURNAMENTS_OFFLINE,
  url: `${URL}?copyOf=spring-open&utm=x`,
  retryHref: `${URL}?copyOf=spring-open`,
  // The copy opens the form in its panel.
  focusedOnReturn: () => document.querySelector('[role="dialog"] #name'),
  answers: { ...TOURNAMENT_ANSWERS, [GET_FOR_COPY]: null },
});
