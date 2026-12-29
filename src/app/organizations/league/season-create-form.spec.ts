import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import { MAX_SEASON_NAME_LENGTH, SEASON_MESSAGES } from '../../../../convex/lib/seasonInput';
import { seasonPriceLimits } from '../../../../convex/lib/seasonPricing';
import { ConvexOfflineError } from '../../core/data/convex';
import { AVAILABILITY_PAUSE_MS } from '../../core/forms/slug-availability';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../admin/button-classes';
import { STICKY_FOOTER_CLEARANCE } from '../admin/sticky-footer';
import { expectStickyFooterWithFocusFix } from '../admin/testing/sticky-footer-check';
import { openAdmin, text } from '../admin/testing/admin-harness';
import { buttonNamed, press } from '../admin/testing/press';
import { SeasonForm } from './season-form';
import {
  COED,
  CREATE_SEASON,
  GULF,
  GET_ORGANIZER_CONTEXT,
  GET_PRICING,
  LEAGUE_ROUTES,
  LEAGUE_URL,
  LIST_FOR_ORGANIZER,
  SEASONS,
} from './testing/league-harness';
import {
  INVALID_ATTRIBUTES,
  type FormShape,
  formShapes,
  inputShape,
  shapeOf,
} from '../../ui/testing/form-shapes';
import { expectPendingSpinner } from '../../ui/testing/spinner';

const tokens = (value: string) => value.split(' ').sort();

const PRICING = { available: true, limits: seasonPriceLimits(200, 4) };

describe('SeasonCreateForm', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  async function open(context: unknown = COED) {
    o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
    page = o.page;
    o.acceptToken();
    o.subscription(GET_ORGANIZER_CONTEXT)!.emit(context);
    await o.flush();
    o.subscription(LIST_FOR_ORGANIZER)!.emit([]);
    await o.flush();
    await openPanel();
    o.subscription(GET_PRICING)!.emit(PRICING);
    await o.flush();
  }

  const createButton = () => buttonNamed(o.page, 'Create a season')!;

  async function openPanel() {
    await press(o, 'Create a season');
    page = document.body;
  }

  const input = (id: string) => page.querySelector<HTMLInputElement>(`#${id}`)!;
  const form = () => page.querySelector<HTMLFormElement>('#create-season form')!;
  const submitButton = () => form().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const formStatus = () => form().querySelector('p[role="status"].sr-only');
  const error = (id: string) => text(page.querySelector(`#${id}-error`)) ?? null;
  const calls = () => o.convex.calls.map((c) => [c.name, c.args]);

  async function type(id: string, value: string) {
    const element = input(id);
    element.value = value;
    element.dispatchEvent(new Event('input'));
    await o.harness.fixture.whenStable();
  }

  async function submit() {
    submitButton().click();
    await o.flush();
  }

  async function fill() {
    await type('name', 'Fall 2026');
    await type('start-date', '2026-09-01');
    await type('end-date', '2026-11-15');
    await type('registration-deadline', '2026-08-25');
  }

  const FALL_2026 = {
    leagueId: COED.leagueId,
    name: 'Fall 2026',
    slug: 'fall-2026',
    startDate: '2026-09-01',
    endDate: '2026-11-15',
    registrationDeadline: '2026-08-25',
  };

  it('carries the directive that keeps a mouse press from losing the click', async () => {
    await open();
    expect(submitButton().hasAttribute('appMousePressKeepsFocus')).toBe(true);
  });

  describe('the sticky footer', () => {
    it('holds the submit button in the shared sticky footer, below the fields, in the scrolling body of the panel', async () => {
      await open();
      const footer = submitButton().parentElement!;
      expect(footer.getAttribute('data-slot')).toBe('form-footer');
      expect(tokens(footer.className)).toEqual(expect.arrayContaining(['sticky', 'bottom-0']));
      expect(footer.parentElement).toBe(form());
      expect(
        form().querySelector('[data-slot="field-group"]')!.compareDocumentPosition(footer) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(form().closest('[data-slot="form-panel-body"]')).not.toBeNull();
    });

    it('keeps its fields clear of the footer when they take focus (WCAG 2.4.11)', async () => {
      await open();
      const group = form().querySelector('[data-slot="field-group"]')!;
      expect(tokens(group.className)).toEqual(
        expect.arrayContaining(tokens(STICKY_FOOTER_CLEARANCE)),
      );
    });

    it('names the web address status and error for the sticky footer to keep in view when the field takes focus', async () => {
      await open();
      expect(input('slug').dataset['keepInView']).toBe('slug-availability slug-error');
    });

    it('brings a focused field back above the footer when an error pushes it down (WCAG 2.4.11)', async () => {
      await open();
      expectStickyFooterWithFocusFix(o.harness.fixture.debugElement, form());
    });
  });

  describe('the fields (states 4 and "Messages and attributes")', () => {
    it('is a labelled section and form with the mockup attributes', async () => {
      await open();
      const section = page.querySelector('#create-season')!;
      expect(section.tagName).toBe('SECTION');
      expect(section.getAttribute('aria-labelledby')).toBe('create-season-heading');
      expect(form().getAttribute('aria-labelledby')).toBe('create-season-heading');
      expect(form().getAttribute('aria-describedby')).toBe('create-season-note');
      expect(form().hasAttribute('novalidate')).toBe(true);
      expect(text(page.querySelector('#create-season-note'))).toBe(
        'A season is one run of Coed 7v7 Rec, with its own dates, registration, teams, and schedule. It starts as a draft, which only your staff see.',
      );
      expect(text(submitButton())).toBe('Create draft season');
      expect(tokens(submitButton().className)).toEqual(
        tokens(`${PRIMARY_BUTTON} w-full sm:w-auto`),
      );
      expect(text(formStatus())).toBe('');
    });

    it('has Name, Web address, three native date fields, the limits, and the prices, in focus order', async () => {
      await open();
      const fields = [
        ['name', 'Name', 'text'],
        ['slug', 'Web address', 'text'],
        ['start-date', 'Start date', 'date'],
        ['end-date', 'End date', 'date'],
        ['registration-deadline', 'Registration deadline', 'date'],
      ] as const;
      for (const [id, label, type] of fields) {
        const field = input(id);
        expect(text(page.querySelector(`label[for="${id}"]`)), id).toBe(label);
        expect([field.type, field.required, field.getAttribute('autocomplete')], id).toEqual([
          type,
          true,
          'off',
        ]);
      }
      expect([...form().querySelectorAll('input')].map((field) => field.id)).toEqual([
        'name',
        'slug',
        'start-date',
        'end-date',
        'registration-deadline',
        'maximum-teams',
        'maximum-roster-size',
        'team-price',
        'player-price',
      ]);
    });

    it('describes the fields as the mockup does', async () => {
      await open();
      expect(text(page.querySelector('#name-description'))).toBe(
        'Up to 100 characters, for example Fall 2027. Players see it with the league’s name.',
      );
      expect(text(page.querySelector('#slug-description'))).toBe(
        `3 to 60 lowercase letters and digits, with single hyphens between them. Unique within Coed 7v7 Rec. Its public page will be at ${location.host}/organizations/${GULF.slug}/leagues/${COED.slug}/seasons/your-address`,
      );
      expect(page.querySelector('#start-date-description')).toBeNull();
      expect(input('start-date').hasAttribute('aria-describedby')).toBe(false);
      expect(text(page.querySelector('#end-date-description'))).toBe('On or after the start date.');
      expect(text(page.querySelector('#registration-deadline-description'))).toBe(
        'Teams and free agents can register until the end of this day. It must be before the start date.',
      );
      expect(input('end-date').getAttribute('aria-describedby')).toBe('end-date-description');
    });

    it('has no Format or Minimum roster size field', async () => {
      await open();
      expect(page.querySelector('fieldset#format')).toBeNull();
      expect(form().querySelector('input[type="radio"]')).toBeNull();
      expect(page.querySelector('#minimum-roster-size')).toBeNull();
      expect(text(form())).not.toContain('Minimum roster size:');
    });

    it('has an optional Limits fieldset with Maximum teams', async () => {
      await open();
      const limits = page.querySelector('fieldset#limits')!;
      expect(text(limits.querySelector('legend'))).toBe('Limits');
      expect(limits.getAttribute('aria-describedby')).toBe('limits-description');
      expect(text(page.querySelector('#limits-description'))).toBe(
        'Optional. Leave a limit blank for none.',
      );
      const field = input('maximum-teams');
      expect(text(page.querySelector('label[for="maximum-teams"]'))).toBe('Maximum teams');
      expect([field.type, field.required, field.inputMode]).toEqual(['text', false, 'numeric']);
      expect(field.getAttribute('aria-describedby')).toBe('maximum-teams-description');
      expect(text(page.querySelector('#maximum-teams-description'))).toBe(
        '2 to 200. When it’s reached, the season is full.',
      );
      const roster = input('maximum-roster-size');
      expect(text(page.querySelector('label[for="maximum-roster-size"]'))).toBe(
        'Maximum roster size',
      );
      expect([roster.type, roster.required, roster.inputMode]).toEqual(['text', false, 'numeric']);
      expect(roster.getAttribute('aria-describedby')).toBe('maximum-roster-size-description');
      expect(text(page.querySelector('#maximum-roster-size-description'))).toBe(
        'From the minimum roster size to 99. A full team takes no more players.',
      );
    });

    it('typing a name fills Slug with slugify(name) until Slug is edited', async () => {
      await open();
      await type('name', 'Fall 2026');
      expect(input('slug').value).toBe('fall-2026');
      await type('name', 'Spring 2028 (Rain)');
      expect(input('slug').value).toBe('spring-2028-rain');
      await type('name', '   ');
      expect(input('slug').value).toBe('');
      await type('slug', 'my-own');
      await type('name', 'Something else');
      expect(input('slug').value).toBe('my-own');
    });
  });

  describe('the field markup the helm directives draw', () => {
    type Id =
      | 'name'
      | 'slug'
      | 'start-date'
      | 'end-date'
      | 'registration-deadline'
      | 'maximum-teams'
      | 'maximum-roster-size'
      | 'team-price'
      | 'player-price';
    type Errors = Partial<Record<Id, boolean>>;

    const OWN_FIELD_CLASSES: Partial<Record<string, string>> = {
      slug: 'relative',
      'registration-deadline': 'sm:max-lg:col-span-2',
    };

    function unit(
      id: Id,
      errors: Errors,
      input: Record<string, string>,
      description: string | null,
    ): FormShape[] {
      const invalid = !!errors[id];
      const errorFirst = id === 'slug';
      const ids = errorFirst
        ? [invalid ? `${id}-error` : null, description]
        : [description, invalid ? `${id}-error` : null];
      const described = ids.filter(Boolean).join(' ');
      const errorShape = invalid ? [shapeOf('field-error', { id: `${id}-error` })] : [];
      return [
        shapeOf(
          'field',
          { 'data-orientation': 'vertical', ...(invalid ? INVALID_ATTRIBUTES : {}) },
          OWN_FIELD_CLASSES[id] ?? '',
        ),
        shapeOf('field-label', { for: id }),
        inputShape(
          id,
          {
            autocomplete: 'off',
            ...(described ? { 'aria-describedby': described } : {}),
            ...input,
          },
          invalid,
        ),
        ...(errorFirst ? errorShape : []),
        ...(description ? [shapeOf('field-description', { id: description })] : []),
        ...(errorFirst ? [] : errorShape),
      ];
    }

    const expected = (errors: Errors = {}) => [
      shapeOf('field-group', {}, STICKY_FOOTER_CLEARANCE),
      ...unit('name', errors, { type: 'text', name: 'form.name' }, 'name-description'),
      ...unit('slug', errors, { type: 'text', name: 'form.slug' }, 'slug-description'),
      ...unit('start-date', errors, { type: 'date', name: 'form.startDate' }, null),
      ...unit('end-date', errors, { type: 'date', name: 'form.endDate' }, 'end-date-description'),
      ...unit(
        'registration-deadline',
        errors,
        { type: 'date', name: 'form.registrationDeadline' },
        'registration-deadline-description',
      ),
      shapeOf('field-set', { id: 'limits', 'aria-describedby': 'limits-description' }),
      shapeOf('field-legend', { 'data-variant': 'label' }),
      shapeOf('field-description', { id: 'limits-description' }),
      ...unit(
        'maximum-teams',
        errors,
        { type: 'text', inputmode: 'numeric', name: 'form.maxTeams' },
        'maximum-teams-description',
      ),
      ...unit(
        'maximum-roster-size',
        errors,
        { type: 'text', inputmode: 'numeric', name: 'form.maxRosterSize' },
        'maximum-roster-size-description',
      ),
      shapeOf('field-set', { id: 'prices', 'aria-describedby': 'prices-hint' }),
      shapeOf('field-legend', { 'data-variant': 'label' }),
      shapeOf('field-description', { id: 'prices-hint' }),
      ...unit(
        'team-price',
        errors,
        { type: 'text', inputmode: 'decimal', name: 'form.teamPrice' },
        'team-price-description',
      ),
      ...unit(
        'player-price',
        errors,
        { type: 'text', inputmode: 'decimal', name: 'form.playerPrice' },
        'player-price-description',
      ),
    ];

    it('draws the same elements, class sets, and attributes when valid', async () => {
      await open();
      expect(formShapes(form())).toEqual(expected());
    });

    it('marks each empty required field invalid and ties its error to its input after a submit', async () => {
      await open();
      await submit();
      expect(formShapes(form())).toEqual(
        expected({
          name: true,
          slug: true,
          'start-date': true,
          'end-date': true,
          'registration-deadline': true,
        }),
      );
    });

    it('marks a date refused by the rules invalid, with the deadline keeping its column span', async () => {
      await open();
      await type('name', 'Spring 2028');
      await type('start-date', '2028-03-01');
      await type('end-date', '2028-02-23');
      await type('registration-deadline', '2028-03-01');
      await submit();
      expect(formShapes(form())).toEqual(
        expected({ 'end-date': true, 'registration-deadline': true }),
      );
    });

    it('marks both limits invalid when their values are out of range', async () => {
      await open();
      await fill();
      await type('maximum-teams', '1');
      await type('maximum-roster-size', '100');
      await submit();
      expect(formShapes(form())).toEqual(
        expected({ 'maximum-teams': true, 'maximum-roster-size': true }),
      );
    });

    it('marks only Web address when the server says the address is taken', async () => {
      await open();
      await fill();
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: SEASON_MESSAGES.slugTaken('fall-2026'),
        }),
      );
      await o.flush();
      expect(formShapes(form())).toEqual(expected({ slug: true }));
    });

    it('keeps the Web address children in the order label, input, status, error, description', async () => {
      await open();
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

    it('describes the Web address by its error first, then its description, once an error shows', async () => {
      await open();
      expect(input('slug').getAttribute('aria-describedby')).toBe('slug-description');
      await submit();
      expect(input('slug').getAttribute('aria-describedby')).toBe('slug-error slug-description');
    });
  });

  describe('refused values (states 5 and 6)', () => {
    it('submitted empty (state 5): every message, aria attributes, focus on Name, nothing sent', async () => {
      await open();
      await submit();
      expect(error('name')).toBe('Enter the season’s name.');
      expect(error('slug')).toBe('Enter a web address for the season.');
      expect(error('start-date')).toBe('Enter the start date.');
      expect(error('end-date')).toBe('Enter the end date.');
      expect(error('registration-deadline')).toBe('Enter the registration deadline.');
      for (const id of ['name', 'start-date', 'end-date', 'registration-deadline']) {
        expect(input(id).getAttribute('aria-invalid'), id).toBe('true');
        expect(input(id).getAttribute('aria-describedby'), id).toMatch(new RegExp(`${id}-error$`));
      }
      expect(input('slug').getAttribute('aria-invalid')).toBe('true');
      expect(input('slug').getAttribute('aria-describedby')).toBe('slug-error slug-description');
      expect(input('start-date').getAttribute('aria-describedby')).toBe('start-date-error');
      expect(input('name').getAttribute('aria-describedby')).toBe('name-description name-error');
      expect(document.activeElement).toBe(input('name'));
      expect(calls()).toEqual([]);
    });

    it('focus goes to the first invalid field, in order', async () => {
      await open();
      await type('name', 'Fine');
      await type('slug', '');
      await submit();
      expect(document.activeElement).toBe(input('slug'));
      await type('slug', 'fine');
      await submit();
      expect(document.activeElement).toBe(input('start-date'));
      await type('start-date', '2026-09-01');
      await submit();
      expect(document.activeElement).toBe(input('end-date'));
      await type('end-date', '2026-11-15');
      await submit();
      expect(document.activeElement).toBe(input('registration-deadline'));
      await type('registration-deadline', '2026-08-25');
      await submit();
      expect(calls()).toHaveLength(1);
    });

    it('refused values (state 6): an end before the start and a deadline on the start', async () => {
      await open();
      await type('name', 'Spring 2028');
      await type('start-date', '2028-03-01');
      await type('end-date', '2028-02-23');
      await type('registration-deadline', '2028-03-01');
      await submit();
      expect(error('end-date')).toBe('The end date must be on or after the start date.');
      expect(error('registration-deadline')).toBe(
        'The registration deadline must be before the start date, Mar 1, 2028.',
      );
      expect(error('start-date')).toBeNull();
      expect(document.activeElement).toBe(input('end-date'));
      expect(calls()).toEqual([]);
    });

    it('101 characters get the count message, and whitespace-only counts as empty', async () => {
      await open();
      await fill();
      await type('name', 'n'.repeat(101));
      await submit();
      expect(error('name')).toBe('Use 100 characters or fewer. This name has 101.');
      await type('name', '   ');
      await submit();
      expect(error('name')).toBe('Enter the season’s name.');
    });

    it('an invalid slug shows the format message, the reserved word `new` in bold', async () => {
      await open();
      await fill();
      for (const slug of ['Bad Slug', 'ab', 'a'.repeat(61), 'new', '-x-', 'a--b']) {
        await type('slug', slug);
        await submit();
        expect(error('slug'), slug).toBe(SEASON_MESSAGES.slugInvalid);
        expect(document.activeElement).toBe(input('slug'));
      }
      expect(page.querySelector('#slug-error strong')?.textContent).toBe('new');
      expect(calls()).toEqual([]);
    });

    it('an error clears once its field is valid', async () => {
      await open();
      await submit();
      await type('name', 'Fine');
      expect(error('name')).toBeNull();
      await type('start-date', '2026-09-01');
      expect(error('start-date')).toBeNull();
    });
  });

  describe('checking a field when the user leaves it', () => {
    async function leave(id: string) {
      input(id).dispatchEvent(new Event('blur'));
      await o.harness.fixture.whenStable();
    }

    it('shows the error with aria-invalid and aria-describedby once a changed field is left', async () => {
      await open();
      await type('start-date', '2028-03-01');
      await type('end-date', '2028-02-23');
      await leave('end-date');
      expect(error('end-date')).toBe(SEASON_MESSAGES.endBeforeStart);
      expect(input('end-date').getAttribute('aria-invalid')).toBe('true');
      expect(input('end-date').getAttribute('aria-describedby')).toContain('end-date-error');

      await type('name', 'n'.repeat(101));
      await leave('name');
      expect(error('name')).toBe('Use 100 characters or fewer. This name has 101.');
      expect(input('name').getAttribute('aria-invalid')).toBe('true');
    });

    it('shows nothing while the user types an invalid partial value', async () => {
      await open();
      await type('slug', 'Not-Valid');
      expect(error('slug')).toBeNull();
      expect(input('slug').hasAttribute('aria-invalid')).toBe(false);
    });

    it('shows nothing when focus passes through a field that was never changed; a submit still shows it', async () => {
      await open();
      for (const id of ['name', 'slug', 'start-date', 'end-date', 'registration-deadline']) {
        await leave(id);
        expect(error(id), id).toBeNull();
      }
      await submit();
      expect(error('name')).toBe(SEASON_MESSAGES.nameEmpty);
      expect(error('start-date')).toBe(SEASON_MESSAGES.dateEmpty('startDate'));
    });

    it('clears the error on the keystroke that makes the value valid', async () => {
      await open();
      await type('slug', 'Not-Valid');
      await leave('slug');
      expect(error('slug')).toBe(SEASON_MESSAGES.slugInvalid);
      await type('slug', 'fall-2026');
      expect(error('slug')).toBeNull();
      expect(input('slug').hasAttribute('aria-invalid')).toBe(false);
    });

    it('checks a slug that followed the name when Slug is left', async () => {
      await open();
      await type('name', 'ab');
      await leave('slug');
      expect(error('slug')).toBe(SEASON_MESSAGES.slugInvalid);
    });

    it('a panel opened again after a create starts afresh: passing through its fields shows nothing', async () => {
      await open();
      await fill();
      await submit();
      o.convex.calls[0].resolve({ seasonId: 'se_new' });
      await o.flush();
      await o.flush();
      await openPanel();
      expect(input('name').value).toBe('');
      for (const id of ['name', 'slug', 'start-date', 'end-date', 'registration-deadline']) {
        await leave(id);
        expect(error(id), id).toBeNull();
      }
    });
  });

  describe('the division from the league (state 7)', () => {
    const block = () =>
      page.querySelector<HTMLElement>('section[aria-labelledby="from-league-heading"]')!;
    const division = () => text(block().querySelector('[data-slot="season-division"]'));
    const minimum = () => text(block().querySelector('[data-slot="season-minimum"]'));

    it('shows the league’s division and the minimum its format sets, read-only', async () => {
      await open();
      expect(text(block().querySelector('h3'))).toBe('From the league');
      expect(division()).toBe('Coed · 7v7 · Rec');
      expect(minimum()).toBe('7 players, set by the 7v7 format');
      expect(block().querySelector('input, select, textarea, button')).toBeNull();
    });

    it('says the minimum is raised when the league sets a higher one', async () => {
      await open({
        ...COED,
        division: {
          ...COED.division,
          playersPerSide: 6,
          minimumRosterSize: 8,
          label: 'Coed · 6v6 · Rec',
        },
      });
      expect(division()).toBe('Coed · 6v6 · Rec');
      expect(minimum()).toBe('8 players, raised for this league');
    });

    it('says the format sets the minimum when the league states the same number', async () => {
      await open({ ...COED, division: { ...COED.division, minimumRosterSize: 7 } });
      expect(minimum()).toBe('7 players, set by the 7v7 format');
    });

    it('links to the league details and keeps the published seasons note', async () => {
      await open();
      const link = block().querySelector<HTMLAnchorElement>('a')!;
      expect(text(link)).toBe('edit the league details');
      expect(link.getAttribute('href')).toBe(`${LEAGUE_URL}#details`);
      expect(tokens(link.className)).toEqual(
        expect.arrayContaining([
          'pointer-coarse:inline-flex',
          'pointer-coarse:min-h-11',
          'pointer-coarse:items-center',
        ]),
      );
      expect(text(block().querySelector('p'))).toBe(
        'To change them, edit the league details. Seasons already published keep theirs.',
      );
    });

    const saveStatus = '[data-slot="save-status"]';
    const panelNotice = () => block().querySelector<HTMLElement>(saveStatus)!;
    const pageNotice = () => text(page.querySelector(saveStatus));

    // jsdom has no scrollIntoView.
    beforeEach(() => (Element.prototype.scrollIntoView = vi.fn<() => void>()));
    afterEach(() => delete (Element.prototype as Partial<Element>).scrollIntoView);

    async function saveDetailsOverThePanel() {
      block().querySelector<HTMLAnchorElement>('a')!.click();
      await o.flush();
      const details = document.querySelector<HTMLElement>('#edit-league-details')!;
      expect(details.querySelector('form')).not.toBeNull();
      expect(details.contains(document.activeElement)).toBe(true);
      details.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await o.flush();
      o.convex.calls[0].resolve({
        league: COED.division,
        draftSeasons: [],
        written: { name: COED.name, ...COED.division },
      });
      await o.flush();
      await o.flush();
    }

    async function closeCreatePanel() {
      document.querySelector<HTMLElement>('[aria-label="Close"]')!.click();
      await o.flush();
    }

    async function pressPanelUndo() {
      panelNotice().querySelector('button')!.click();
      await o.flush();
    }

    it('a click on the link opens the league details over the panel, keeps what was typed, and says the save beside the link', async () => {
      await open();
      await type('name', 'Fall 2026');
      const link = block().querySelector<HTMLAnchorElement>('a')!;
      await saveDetailsOverThePanel();
      expect(document.querySelector('#edit-league-details')).toBeNull();
      expect(input('name').value).toBe('Fall 2026');
      expect(document.activeElement).toBe(link);
      expect(text(panelNotice())).toBe('League details saved.Undo');
      expect(pageNotice()).toBe('');
    });

    it('creates no season while the Undo of the details runs, and offers no Undo while a season is created', async () => {
      await open();
      await fill();
      await saveDetailsOverThePanel();
      await pressPanelUndo();
      await submit();
      expect(o.convex.calls).toHaveLength(2);
      o.convex.calls[1].reject(new Error('Server Error'));
      await o.flush();
      expect(panelNotice().querySelector('button')).not.toBeNull();
      await submit();
      expect(o.convex.calls[2].name).toBe(CREATE_SEASON);
      expect(panelNotice().querySelector('button')).toBeNull();
    });

    it('the page says the details were saved once the panel is closed', async () => {
      await open();
      await saveDetailsOverThePanel();
      await closeCreatePanel();
      expect(document.querySelector('#create-season')).toBeNull();
      expect(pageNotice()).toBe('League details saved.Undo');
    });

    it('the panel stays open while the Undo of the details runs, and the page does not offer it again', async () => {
      await open();
      await saveDetailsOverThePanel();
      await pressPanelUndo();
      await closeCreatePanel();
      expect(document.querySelector('#create-season')).not.toBeNull();
      o.convex.calls[1].resolve(null);
      await o.flush();
      expect(text(panelNotice())).toBe('Earlier details restored.');
      await closeCreatePanel();
      expect(document.querySelector('#create-season')).toBeNull();
      expect(pageNotice()).toBe('');
    });

    it('sends only the name, slug, and dates', async () => {
      await open();
      await fill();
      await submit();
      expect(calls()).toEqual([[CREATE_SEASON, FALL_2026]]);
    });

    it('sends Maximum teams as a number when it is filled', async () => {
      await open();
      await fill();
      await type('maximum-teams', ' 8 ');
      await submit();
      expect(calls()).toEqual([[CREATE_SEASON, { ...FALL_2026, maxTeams: 8 }]]);
    });

    it.each(['1', '201', '7.5', 'ten'])(
      'refuses Maximum teams %s with its message, focused, and sends nothing',
      async (value) => {
        await open();
        await fill();
        await type('maximum-teams', value);
        await submit();
        expect(error('maximum-teams')).toBe(
          'Enter a whole number from 2 to 200, or leave it blank.',
        );
        expect(input('maximum-teams').getAttribute('aria-describedby')).toBe(
          'maximum-teams-description maximum-teams-error',
        );
        expect(document.activeElement).toBe(input('maximum-teams'));
        expect(calls()).toEqual([]);
      },
    );

    it('sends Maximum roster size as a number when it is at least the minimum', async () => {
      await open();
      await fill();
      await type('maximum-roster-size', '7');
      await submit();
      expect(calls()).toEqual([[CREATE_SEASON, { ...FALL_2026, maxRosterSize: 7 }]]);
    });

    it.each(['6', '100', '7.5'])(
      'with a minimum of 7, refuses Maximum roster size %s with its message, focused, and sends nothing',
      async (value) => {
        await open();
        await fill();
        await type('maximum-roster-size', value);
        await submit();
        expect(error('maximum-roster-size')).toBe(
          'Enter a whole number from 7 to 99, or leave it blank.',
        );
        expect(input('maximum-roster-size').getAttribute('aria-describedby')).toBe(
          'maximum-roster-size-description maximum-roster-size-error',
        );
        expect(document.activeElement).toBe(input('maximum-roster-size'));
        expect(calls()).toEqual([]);
      },
    );
  });

  describe('the prices', () => {
    const PRICED = { ...PRICING, teamPriceCents: 40000 };
    const prices = () => page.querySelector<HTMLElement>('fieldset#prices')!;
    const values = () => [input('team-price').value, input('player-price').value];

    async function openWith(pricing?: unknown) {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      page = o.page;
      o.acceptToken();
      o.subscription(GET_ORGANIZER_CONTEXT)!.emit(COED);
      await o.flush();
      o.subscription(LIST_FOR_ORGANIZER)!.emit([]);
      await o.flush();
      await openPanel();
      if (pricing) o.subscription(GET_PRICING)!.emit(pricing);
      await o.flush();
    }

    async function leave(id: string) {
      input(id).dispatchEvent(new Event('blur'));
      await o.flush();
    }

    it('is a group after Limits with each price in USD, its minimum, and what a free season costs', async () => {
      await open();
      expect(prices().previousElementSibling?.id).toBe('limits');
      expect(text(prices().querySelector('legend'))).toBe('Prices');
      expect([...prices().querySelectorAll('label')].map(text)).toEqual([
        'Team price (USD)',
        'Player price (USD)',
      ]);
      expect(text(page.querySelector('#team-price-description'))).toBe(
        'Blank for none, or at least $8.50.',
      );
      expect(text(page.querySelector('#player-price-description'))).toBe(
        'Blank for none, or at least $2.50.',
      );
      expect(text(page.querySelector('#prices-hint'))).toBe(
        'Free seasons: your organization is billed $2.00 per rostered player.',
      );
    });

    it('starts at the latest season’s prices, and blank when there are none', async () => {
      await openWith(PRICED);
      expect(values()).toEqual(['400', '']);
      TestBed.resetTestingModule();
      await openWith(PRICING);
      expect(values()).toEqual(['', '']);
    });

    it('keeps a price typed before the answer arrives, and fills the other', async () => {
      await openWith();
      expect(text(page.querySelector('#team-price-description'))).toBe('Blank for none.');
      await type('team-price', '90');
      o.subscription(GET_PRICING)!.emit({ ...PRICED, playerPriceCents: 6050 });
      await o.flush();
      expect(values()).toEqual(['90', '60.50']);
    });

    it('a later answer leaves the form alone, and the next panel starts from it', async () => {
      await openWith(PRICED);
      await fill();
      await type('team-price', '450');
      await submit();
      expect(calls()).toEqual([[CREATE_SEASON, { ...FALL_2026, teamPriceCents: 45000 }]]);
      o.subscription(GET_PRICING)!.emit({ ...PRICING, teamPriceCents: 45000 });
      await o.flush();
      expect(values()).toEqual(['450', '']);
      o.convex.calls[0].resolve({ seasonId: 'se_new' });
      await o.flush();
      await o.flush();
      await openPanel();
      o.subscription(GET_PRICING)!.emit({ ...PRICING, teamPriceCents: 45000 });
      await o.flush();
      expect(values()).toEqual(['450', '']);
      await leave('team-price');
      expect(error('team-price')).toBeNull();
    });

    it('sends the prices it started from, and no price for a blank or $0', async () => {
      await openWith(PRICED);
      await fill();
      await type('player-price', '$0');
      await submit();
      expect(calls()).toEqual([[CREATE_SEASON, { ...FALL_2026, teamPriceCents: 40000 }]]);
    });

    it('checks a price once it is left, then on each keystroke until it is valid', async () => {
      await open();
      await type('team-price', '5');
      expect(error('team-price')).toBeNull();
      await leave('team-price');
      expect(error('team-price')).toBe('Use $0 for no team price, or at least $8.50.');
      expect(input('team-price').getAttribute('aria-invalid')).toBe('true');
      expect(input('team-price').getAttribute('aria-describedby')).toBe(
        'team-price-description team-price-error',
      );
      await type('team-price', '8');
      expect(error('team-price')).not.toBeNull();
      await type('team-price', '8.50');
      expect(error('team-price')).toBeNull();
      await type('player-price', '2');
      await leave('player-price');
      expect(error('player-price')).toBe('Use $0 for no player price, or at least $2.50.');
    });

    it('a server refusal shows under its field, focused', async () => {
      await open();
      await fill();
      await type('player-price', '3');
      await submit();
      const message = 'Use $0 for no player price, or at least $3.50.';
      o.convex.calls[0].reject(
        new ConvexError({ field: 'playerPrice', code: 'priceBelowMinimum', message }),
      );
      await o.flush();
      expect(error('player-price')).toBe(message);
      expect(document.activeElement).toBe(input('player-price'));
    });

    it('unavailable: says why, disables both prices, and the season is still created without them', async () => {
      await openWith({ available: false });
      expect(text(page.querySelector('#prices-hint'))).toBe(
        "Payment settings aren't ready, so prices can't be set yet. Try again later.",
      );
      expect(input('team-price').disabled).toBe(true);
      expect(input('player-price').disabled).toBe(true);
      await fill();
      await submit();
      expect(calls()).toEqual([[CREATE_SEASON, FALL_2026]]);
    });

    it('a failed answer reads as unavailable', async () => {
      await openWith();
      o.subscription(GET_PRICING)!.fail(new Error('network'));
      await o.flush();
      expect(input('team-price').disabled).toBe(true);
    });

    it('shows both prices blank while they are unavailable, sends none, and brings the typed text back', async () => {
      await openWith(PRICED);
      await fill();
      await type('team-price', '450');
      o.subscription(GET_PRICING)!.fail(new Error('network'));
      await o.flush();
      expect(values()).toEqual(['', '']);
      await submit();
      expect(calls()).toEqual([[CREATE_SEASON, FALL_2026]]);
      o.convex.calls[0].reject(new Error('network'));
      o.subscription(GET_PRICING)!.emit(PRICED);
      await o.flush();
      expect(input('team-price').disabled).toBe(false);
      expect(values()).toEqual(['450', '']);
    });

    it('a server refusal under a price goes when prices become unavailable', async () => {
      await open();
      await fill();
      await type('team-price', '9');
      await submit();
      const message = 'Use $0 for no team price, or at least $12.50.';
      o.convex.calls[0].reject(
        new ConvexError({ field: 'teamPrice', code: 'priceBelowMinimum', message }),
      );
      await o.flush();
      expect(error('team-price')).toBe(message);
      o.subscription(GET_PRICING)!.emit({ available: false });
      await o.flush();
      expect(error('team-price')).toBeNull();
    });

    it.each(['fee_settings_unset', 'fee_settings_invalid'])(
      'a create refused with %s says the payment settings are not ready, and keeps the typed price',
      async (code) => {
        await open();
        await fill();
        await type('team-price', '400');
        await submit();
        o.convex.calls[0].reject(new ConvexError({ code }));
        await o.flush();
        const alert = form().querySelector<HTMLElement>('[data-slot="alert"]');
        expect(text(alert)).toBe(
          "The season could not be created. Payment settings aren't ready, so prices can't be set yet. Try again later.",
        );
        expect(document.activeElement).toBe(alert);
        expect(input('team-price').value).toBe('400');
      },
    );
  });

  describe('sending', () => {
    it('sends the trimmed name and the values; while in flight the button says so (state 8)', async () => {
      await open();
      await fill();
      await type('name', '  Fall 2026 ');
      await submit();
      expect(calls()).toEqual([[CREATE_SEASON, FALL_2026]]);
      expect(text(submitButton())).toBe('Creating season…');
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
      expect(submitButton().disabled).toBe(false);
      expectPendingSpinner(submitButton());
      expect(text(formStatus())).toBe('Creating the season.');
      await submit();
      expect(o.convex.calls).toHaveLength(1);
    });

    const createdStatus = () =>
      document.querySelector<HTMLElement>('[data-slot="created-status"]')!;

    async function created(name?: string) {
      await fill();
      if (name !== undefined) await type('name', name);
      submitButton().focus();
      await submit();
      o.convex.calls[0].resolve({ seasonId: 'se_new' });
      await o.flush();
      await o.flush();
    }

    it('on success (state 9): the panel closes, "<season> created as a draft." shows with the seasons, and focus returns to Create a season', async () => {
      await open();
      await created();
      expect(document.querySelector('#create-season')).toBeNull();
      const status = createdStatus();
      expect(text(status.querySelector('[data-slot="created-title"]'))).toBe(
        'Fall 2026 created as a draft.',
      );
      expect(status.closest('section[aria-labelledby="seasons-heading"]')).not.toBeNull();
      expect(document.activeElement).toBe(createButton());
    });

    it('opens again with an empty form, and the status goes', async () => {
      await open();
      await created();
      await openPanel();
      for (const id of ['name', 'slug', 'start-date', 'end-date', 'registration-deadline']) {
        expect(input(id).value, id).toBe('');
      }
      expect(text(createdStatus())).toBe('');
    });

    it('moves focus to the status when the button that opened the panel has gone with the empty list', async () => {
      await open();
      document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
      await o.flush();
      const empty = [...o.page.querySelectorAll('button')].filter(
        (button) => text(button) === 'Create a season',
      )[1];
      empty.click();
      await o.flush();
      await fill();
      await submit();
      o.subscription(LIST_FOR_ORGANIZER)!.emit(SEASONS);
      o.convex.calls[0].resolve({ seasonId: 'se_new' });
      await o.flush();
      await o.flush();
      expect(document.activeElement).toBe(createdStatus().querySelector('[tabindex="-1"]'));
    });

    it('cannot be closed while the season is being created', async () => {
      await open();
      await fill();
      await submit();
      const close = document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!;
      expect(close.getAttribute('aria-disabled')).toBe('true');
      close.click();
      await o.flush();
      expect(input('name').value).toBe('Fall 2026');
    });

    it('holds the whole name in the title, so the region announces it even where the title is clamped', async () => {
      const name =
        'Fall 2026: Sunday Coed Sevens at Redfish Flats, with Late Kickoffs, Short Halves, and Long Playoffs.';
      expect(name).toHaveLength(MAX_SEASON_NAME_LENGTH);
      await open();
      await created(name);
      const title = createdStatus().querySelector<HTMLElement>('[data-slot="created-title"]')!;
      expect(title.style.getPropertyValue('-webkit-line-clamp')).toBe('2');
      expect(title.textContent).toBe(`${name} created as a draft.`);
    });

    it('announces the result in one status region that was on the page, empty, before the press', async () => {
      await open();
      const region = createdStatus();
      expect(region.getAttribute('role')).toBe('status');
      expect(text(region)).toBe('');
      await created();
      expect(createdStatus()).toBe(region);
      const holding = [...document.querySelectorAll('[role="status"]')].filter((element) =>
        element.textContent.includes('created as a draft.'),
      );
      expect(holding).toEqual([region]);
      expect(document.querySelectorAll('[role="status"] [role="status"]')).toHaveLength(0);
    });

    it('the server saying the address is taken (state 7) shows the message with the address in bold, and focus on Web address', async () => {
      await open();
      await fill();
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: SEASON_MESSAGES.slugTaken('fall-2026'),
        }),
      );
      await o.flush();
      expect(error('slug')).toBe('fall-2026 is already taken. Choose another web address.');
      expect(page.querySelector('#slug-error strong')?.textContent).toBe('fall-2026');
      expect(document.activeElement).toBe(input('slug'));
      expect(input('slug').getAttribute('aria-invalid')).toBe('true');
      expect(input('name').value).toBe('Fall 2026');
      await type('slug', 'fall-2026-b');
      expect(error('slug')).toBeNull();
    });

    it('a date the server calls unreal shows "Enter a real date." on that field', async () => {
      await open();
      await fill();
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'startDate',
          code: 'dateInvalid',
          message: SEASON_MESSAGES.dateInvalid,
        }),
      );
      await o.flush();
      expect(error('start-date')).toBe('Enter a real date.');
      expect(document.activeElement).toBe(input('start-date'));
    });

    it('any other failure shows the form alert and focuses it, keeping the values (state 10)', async () => {
      await open();
      await fill();
      await submit();
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      const alert = form().querySelector<HTMLElement>('[role="alert"][data-slot="alert"]')!;
      expect(text(alert)).toBe(
        'The season could not be created. Check your connection and try again.',
      );
      expect(page.textContent).not.toContain('secret');
      expect(document.activeElement).toBe(alert);
      expect(input('name').value).toBe('Fall 2026');
      expect(text(submitButton())).toBe('Create draft season');
    });

    it('titles the failure alert with its heading above its description', async () => {
      await open();
      await fill();
      await submit();
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      const alert = form().querySelector<HTMLElement>('[data-slot="alert"]')!;
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        'The season could not be created.',
      );
      expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(
        'Check your connection and try again.',
      );
    });

    it('a refusal from the adapter at call time (offline) shows the offline alert', async () => {
      await open();
      await fill();
      await submit();
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(form().querySelector('[data-slot="alert"]'))).toBe(
        "You're offline. Nothing was sent. Your season details are still here. Try again when you're connected.",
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
        await open();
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
          "Your season details are still here. Try again when you're connected.",
        );
        expect(document.activeElement).toBe(box);
        expect(input('name').value).toBe('Fall 2026');
      });

      it('validation comes first: an empty form offline shows the field errors, not the alert', async () => {
        await open();
        await goOffline();
        await submit();
        expect(error('name')).toBe('Enter the season’s name.');
        expect(form().querySelector('[data-slot="alert"]')).toBeNull();
      });
    });
  });

  describe('the next step in the created status', () => {
    const DRAFT_COED = { ...COED, status: 'draft' };

    async function created(context: unknown = COED) {
      await open(context);
      await fill();
      submitButton().focus();
      await submit();
      o.convex.calls[0].resolve({ seasonId: 'se_new' });
      await o.flush();
      await o.flush();
    }

    const status = () => document.querySelector<HTMLElement>('[data-slot="created-status"]')!;
    const action = () => status().querySelector<HTMLElement>('[data-created-action]');

    it('a published league offers Publish season, named for the season, an outline button that opens a dialog', async () => {
      await created();
      const button = action() as HTMLButtonElement;
      expect(button.tagName).toBe('BUTTON');
      expect(text(button)).toBe('Publish season Fall 2026');
      expect(button.querySelector('.sr-only')?.textContent).toBe(' Fall 2026');
      expect(button.type).toBe('button');
      expect(button.getAttribute('aria-haspopup')).toBe('dialog');
      expect(tokens(button.className)).toEqual(tokens(OUTLINE_BUTTON));
      expect(status().querySelector('a')).toBeNull();
    });

    it('pressing Publish season opens the publish dialog for the new season, with its deadline', async () => {
      await created();
      action()!.click();
      await o.flush();
      const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
      expect(text(dialog.querySelector('h2'))).toBe('Publish Fall 2026?');
      expect(text(dialog)).toContain('players can register until Aug 25, 2026');
    });

    it('a draft league offers Show it in Seasons, a link to the new row, and no Publish button', async () => {
      await created(DRAFT_COED);
      const link = action() as HTMLAnchorElement;
      expect(link.tagName).toBe('A');
      expect(text(link)).toBe('Show it in Seasons');
      expect(link.getAttribute('href')).toBe(`${LEAGUE_URL}#season-fall-2026`);
      expect(link.classList.contains('pointer-coarse:min-h-11')).toBe(true);
      expect(status().querySelector('button')).toBeNull();
    });

    it('swaps Publish season for the link once the season is published elsewhere', async () => {
      await created();
      expect(action()!.tagName).toBe('BUTTON');
      o.subscription(LIST_FOR_ORGANIZER)!.emit([
        {
          ...SEASONS[0],
          seasonId: 'se_new',
          name: 'Fall 2026',
          slug: 'fall-2026',
          status: 'published',
        },
      ]);
      await o.flush();
      expect(text(action())).toBe('Show it in Seasons');
    });

    it('swaps the link for Publish season once the league is published elsewhere', async () => {
      await created(DRAFT_COED);
      expect(action()!.tagName).toBe('A');
      o.subscription(GET_ORGANIZER_CONTEXT)!.emit(COED);
      await o.flush();
      expect(text(action())).toBe('Publish season Fall 2026');
    });

    it('goes with the status when the panel opens again', async () => {
      await created();
      await openPanel();
      expect(action()).toBeNull();
    });

    it('keeps the one status region, with no status inside another and the action inside it', async () => {
      await created();
      const holding = [...document.querySelectorAll('[role="status"]')].filter((element) =>
        element.textContent.includes('created as a draft.'),
      );
      expect(holding).toEqual([status()]);
      expect(document.querySelectorAll('[role="status"] [role="status"]')).toHaveLength(0);
      expect(status().contains(action())).toBe(true);
    });
  });

  describe('Web address availability', () => {
    const IS_AVAILABLE = 'seasons:isSlugAvailable';
    const asked = () => o.convex.subscriptions.filter((s) => s.name === IS_AVAILABLE);
    const latest = () => asked().at(-1)!;
    const availability = () => page.querySelector('#slug-availability');
    const pause = async () => {
      await new Promise((resolve) => setTimeout(resolve, AVAILABILITY_PAUSE_MS + 50));
      await o.flush();
    };

    it('keeps a polite status region in the page, empty until there is an answer', async () => {
      await open();
      expect(availability()?.getAttribute('role')).toBe('status');
      expect(text(availability())).toBe('');
    });

    it('asks with the league id after the pause, and says Available', async () => {
      await open();
      await type('slug', 'spring-2027');
      expect(asked()).toHaveLength(0);
      await pause();
      expect(latest().args).toEqual({ leagueId: COED.leagueId, slug: 'spring-2027' });
      latest().emit(true);
      await o.flush();
      expect(text(availability())).toBe('Available');
      expect(error('slug')).toBeNull();
    });

    it('says the address is taken, without a submit', async () => {
      await open();
      await type('slug', 'spring-2027');
      await pause();
      latest().emit(false);
      await o.flush();
      expect(error('slug')).toBe('spring-2027 is already taken. Choose another web address.');
      expect(page.querySelector('#slug-error strong')?.textContent).toBe('spring-2027');
      expect(input('slug').getAttribute('aria-invalid')).toBe('true');
      expect(text(availability())).toBe('');
      expect(calls()).toEqual([]);
    });

    it('asks at once when the user leaves the field, and shows the answer without waiting for the pause', async () => {
      await open();
      await type('slug', 'spring-2027');
      input('slug').dispatchEvent(new Event('blur'));
      await o.flush();
      expect(asked()).toHaveLength(1);
      latest().emit(false);
      await o.flush();
      expect(error('slug')).toBe('spring-2027 is already taken. Choose another web address.');
    });

    it('checks the address derived from the name before the user touches the field', async () => {
      await open();
      await type('name', 'Fall 2026');
      await pause();
      expect(latest().args).toEqual({ leagueId: COED.leagueId, slug: 'fall-2026' });
      latest().emit(false);
      await o.flush();
      expect(error('slug')).toBe('fall-2026 is already taken. Choose another web address.');
    });

    it('sends no query for an address that fails the format rule, and shows its message only after the field is left', async () => {
      await open();
      await type('slug', 'Bad-Address');
      await pause();
      expect(error('slug')).toBeNull();
      input('slug').dispatchEvent(new Event('blur'));
      await o.flush();
      expect(error('slug')).toBe(SEASON_MESSAGES.slugInvalid);
      await type('slug', 'new');
      await pause();
      expect(asked()).toHaveLength(0);
    });

    it('never shows an answer for an address the field no longer holds', async () => {
      await open();
      await type('slug', 'abc');
      await pause();
      const first = latest();
      await type('slug', 'abcd');
      first.emit(false);
      await o.flush();
      expect(error('slug')).toBeNull();
    });

    it('keeps the status line from one typed value to the next while no error is shown', async () => {
      await open();
      const before = availability()?.className;
      for (const value of ['abc', 'abc-', 'abc-d']) {
        await type('slug', value);
        expect(availability()?.className, value).toBe(before);
      }
    });

    it('shows no taken error while the create is in flight or after it succeeded', async () => {
      await open();
      await fill();
      await pause();
      await submit();
      expect(o.convex.calls).toHaveLength(1);
      latest().emit(false);
      await o.flush();
      expect(error('slug')).toBeNull();
      o.convex.calls[0].resolve({ seasonId: 'sn_new' });
      latest().emit(false);
      await o.flush();
      expect(error('slug')).toBeNull();
    });

    it('keeps the taken message, the same element with the same text, through the flight and the refusal', async () => {
      await open();
      await fill();
      await pause();
      latest().emit(false);
      await o.flush();
      const shown = page.querySelector('#slug-error');
      const message = 'fall-2026 is already taken. Choose another web address.';
      expect(error('slug')).toBe(message);
      await submit();
      expect(o.convex.calls).toHaveLength(1);
      expect(page.querySelector('#slug-error')).toBe(shown);
      expect(error('slug')).toBe(message);
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: SEASON_MESSAGES.slugTaken('fall-2026'),
        }),
      );
      await o.flush();
      expect(page.querySelector('#slug-error')).toBe(shown);
      expect(error('slug')).toBe(message);
    });

    it('keeps Available through the flight', async () => {
      await open();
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
      await open();
      await fill();
      await pause();
      latest().emit(true);
      await o.flush();
      await submit();
      latest().emit(false);
      await o.flush();
      expect(page.querySelector('#slug-error')).toBeNull();
      expect(text(availability())).toBe('Available');
      o.convex.calls[0].resolve({ seasonId: 'sn_new' });
      await o.flush();
      expect(page.querySelector('#slug-error')).toBeNull();
    });

    it('shows no taken message at the moment the page clears the form after a success', async () => {
      await open();
      await fill();
      await pause();
      latest().emit(true);
      await o.flush();
      await submit();
      latest().emit(false);
      await o.flush();
      const clear = Object.getOwnPropertyDescriptor(SeasonForm.prototype, 'clear')!.value as (
        this: SeasonForm,
      ) => void;
      const seen: (string | null)[] = [];
      const spy = vi.spyOn(SeasonForm.prototype, 'clear').mockImplementation(function (
        this: SeasonForm,
      ) {
        seen.push(this.errors.slug());
        clear.call(this);
      });
      try {
        o.convex.calls[0].resolve({ seasonId: 'sn_new' });
        await o.flush();
      } finally {
        spy.mockRestore();
      }
      expect(seen).toEqual([null]);
    });

    it('shows the live answer again once the create is refused as offline', async () => {
      await open();
      await fill();
      await pause();
      latest().emit(true);
      await o.flush();
      await submit();
      latest().emit(false);
      await o.flush();
      expect(page.querySelector('#slug-error')).toBeNull();
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      expect(error('slug')).toBe('fall-2026 is already taken. Choose another web address.');
    });

    it('shows the live answer again once a refusal other than the address ends the hold', async () => {
      await open();
      await fill();
      await pause();
      latest().emit(true);
      await o.flush();
      await submit();
      latest().emit(false);
      await o.flush();
      expect(page.querySelector('#slug-error')).toBeNull();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'name',
          code: 'nameEmpty',
          message: SEASON_MESSAGES.nameEmpty,
        }),
      );
      await o.flush();
      expect(error('slug')).toBe('fall-2026 is already taken. Choose another web address.');
    });

    it('does not use the word slug in any message on the field', async () => {
      await open();
      await submit();
      const messages = [error('slug')!];
      await type('slug', 'Bad-Address');
      input('slug').dispatchEvent(new Event('blur'));
      await o.flush();
      messages.push(error('slug')!);
      await type('slug', 'spring-2027');
      await pause();
      latest().emit(false);
      await o.flush();
      messages.push(error('slug')!);
      for (const message of messages) expect(message).not.toMatch(/slug/i);
    });

    it('does not block the submit while the answer is pending, and still shows the same message when create refuses', async () => {
      await open();
      await fill();
      await pause();
      await submit();
      expect(o.convex.calls).toHaveLength(1);
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'slug',
          code: 'slugTaken',
          message: SEASON_MESSAGES.slugTaken('fall-2026'),
        }),
      );
      await o.flush();
      expect(error('slug')).toBe('fall-2026 is already taken. Choose another web address.');
    });

    it('shows no error and still submits when the check failed', async () => {
      await open();
      await fill();
      await pause();
      latest().fail(new Error('Not reachable'));
      await o.flush();
      expect(error('slug')).toBeNull();
      await submit();
      expect(o.convex.calls).toHaveLength(1);
    });
  });
});
