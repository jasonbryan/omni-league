import { ConvexError } from 'convex/values';
import { AdminArea } from './admin-area';
import { AdminLeagues } from './admin-leagues';
import {
  adminRoutes,
  COASTAL,
  COASTAL_LOCATIONS,
  GET_ADMIN_CONTEXT,
  LIST_FOR_ADMIN,
  openAdmin,
  text,
} from './testing/admin-harness';
import {
  formShapes,
  INVALID_ATTRIBUTES,
  selectTriggerShape,
  shapeOf,
} from '../../ui/testing/form-shapes';
import { stubSelectBrowserApis } from '../../ui/testing/select-browser-apis';
import {
  chooseOption,
  openSelect,
  selectGroups,
  selectOptions,
} from '../../ui/testing/select-driver';

const ROUTES = adminRoutes(AdminArea, [{ path: 'leagues', component: AdminLeagues }]);
const URL = `/app/organizations/${COASTAL.slug}/leagues`;
const LIST_LEAGUES = 'leagues:listForAdmin';
const CREATE = 'leagues:create';

describe('AdminLeagues: the Division group', () => {
  let o: Awaited<ReturnType<typeof openAdmin>>;
  let page: HTMLElement;

  stubSelectBrowserApis();

  async function open(leagues: unknown[] = []) {
    o = await openAdmin(ROUTES, URL);
    page = o.page;
    o.acceptToken();
    o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
    await o.flush();
    o.subscription(LIST_LEAGUES)!.emit(leagues);
    o.subscription(LIST_FOR_ADMIN)!.emit(COASTAL_LOCATIONS.slice(0, 1));
    await o.flush();
    await reopen();
  }

  async function reopen() {
    [...page.querySelectorAll<HTMLButtonElement>('main button')]
      .find((button) => text(button) === 'Create a league')!
      .click();
    await o.flush();
  }

  const input = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!;
  const form = () => document.querySelector<HTMLFormElement>('#create-league form')!;
  const submitButton = () => form().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const error = (id: string) => text(document.querySelector(`#${id}-error`)) ?? null;
  const settle = () => o.harness.fixture.whenStable();

  const group = (name: string) => {
    const radios = [
      ...document.querySelectorAll<HTMLInputElement>(`fieldset#${name} input[type="radio"]`),
    ];
    return {
      legend: text(document.querySelector(`fieldset#${name} legend`)),
      labels: radios.map((radio) => text(radio.closest('label'))),
      checked: radios.filter((radio) => radio.checked).map((radio) => text(radio.closest('label'))),
    };
  };
  const status = () =>
    text(document.querySelector('#create-league form fieldset [role="status"]:not(.sr-only)'));
  const ageGroup = () => document.querySelector<HTMLButtonElement>('button#age-group')!;
  const ageGroupLabel = () => text(ageGroup());

  async function type(id: string, value: string) {
    input(id).value = value;
    input(id).dispatchEvent(new Event('input'));
    await settle();
  }

  async function leave(id: string) {
    input(id).dispatchEvent(new Event('blur'));
    await settle();
  }

  async function choose(id: string) {
    input(id).click();
    await settle();
  }

  async function submit() {
    submitButton().click();
    await o.flush();
  }

  async function pressRaiseMinimum() {
    [...form().querySelectorAll('button')]
      .find((button) => text(button) === 'Raise the minimum roster size')!
      .click();
    await o.flush();
  }

  describe('the choices', () => {
    it('shows no choices until a sport is chosen, and says why', async () => {
      await open();
      expect(document.querySelector('fieldset#gender')).toBeNull();
      expect(document.querySelector('fieldset#format')).toBeNull();
      expect(text(form())).toContain('Choose a sport to see its formats and levels.');
    });

    it('beach volleyball: Coed, 2v2 to 6v6 with none chosen, Rec to Open with Rec chosen, and Adult', async () => {
      await open();
      await choose('sport-beachVolleyball');
      expect(group('gender')).toEqual({
        legend: 'Gender',
        labels: ['Coed', 'Men', 'Women'],
        checked: ['Coed'],
      });
      expect(group('format')).toEqual({
        legend: 'Format',
        labels: ['2v2', '3v3', '4v4', '5v5', '6v6'],
        checked: [],
      });
      expect(group('level')).toEqual({
        legend: 'Level',
        labels: ['Rec', 'B', 'BB', 'A', 'AA', 'Open'],
        checked: ['Rec'],
      });
      expect(ageGroupLabel()).toBe('Adult');
    });

    it('soccer: 4v4 to 11v11, and Rec, Intermediate, and Competitive', async () => {
      await open();
      await choose('sport-soccer');
      expect(group('format').labels).toEqual([
        '4v4',
        '5v5',
        '6v6',
        '7v7',
        '8v8',
        '9v9',
        '10v10',
        '11v11',
      ]);
      expect(group('level').labels).toEqual(['Rec', 'Intermediate', 'Competitive']);
    });

    it('tells the organizer the division choices show in Find a program', async () => {
      await open();
      const legend = [...form().querySelectorAll('fieldset > legend')].find(
        (candidate) => text(candidate) === 'Division',
      )!;
      expect(text(legend.nextElementSibling)).toBe(
        'Players filter leagues by these on your public page and in Find a program.',
      );
    });

    it('explains Gender, Format, and Level in a hint under each', async () => {
      await open();
      await choose('sport-beachVolleyball');
      expect(text(document.querySelector('#gender-description'))).toBe(
        'Shown as Boys and Girls for youth age groups.',
      );
      expect(text(document.querySelector('#format-description'))).toBe(
        'Players on each side. It sets the minimum roster size of every season of this league.',
      );
      expect(text(document.querySelector('#level-description'))).toBe(
        'Standard levels for beach volleyball.',
      );
    });

    it('a chip is chosen by pressing its label, and its radio shows no text of its own', async () => {
      await open();
      await choose('sport-beachVolleyball');
      const chip = input('format-4').closest('label')!;
      expect(text(input('format-4'))).toBe('');
      chip.click();
      await settle();
      expect(group('format').checked).toEqual(['4v4']);
    });

    it('Age group is the helm select: a combobox named by its label, with Adult chosen', async () => {
      await open();
      await choose('sport-beachVolleyball');
      expect(ageGroup().tagName).toBe('BUTTON');
      expect(ageGroup().hasAttribute('brnSelectTrigger')).toBe(true);
      expect(ageGroup().getAttribute('role')).toBe('combobox');
      expect(text(document.querySelector('label[for="age-group"]'))).toBe('Age group');
      expect(ageGroupLabel()).toBe('Adult');
      expect(document.querySelector('select')).toBeNull();
    });

    it('Age group lists Adult in an Adult group, then 30+ to 60+ and U6 to U19', async () => {
      await open();
      await choose('sport-beachVolleyball');
      await openSelect(ageGroup(), settle);
      expect(selectGroups()).toEqual([
        { name: 'Adult', options: ['Adult', '30+', '35+', '40+', '50+', '55+', '60+'] },
        { name: 'Youth', options: Array.from({ length: 14 }, (_, index) => `U${index + 6}`) },
      ]);
      expect(
        selectOptions()
          .filter((option) => option.getAttribute('aria-selected') === 'true')
          .map((option) => text(option)),
      ).toEqual(['Adult']);
    });
  });

  describe('filling in from the name', () => {
    const NAME = 'Wednesday Women 2s BB';

    it('chooses Women, 2v2, and BB when Name is left, and says so in a status', async () => {
      await open();
      await choose('sport-beachVolleyball');
      await type('name', NAME);
      expect(status()).toBe('');
      await leave('name');
      expect(group('gender').checked).toEqual(['Women']);
      expect(group('format').checked).toEqual(['2v2']);
      expect(group('level').checked).toEqual(['BB']);
      expect(status()).toBe(
        'Gender, format, and level were filled in from the name. Change any that are wrong.',
      );
    });

    it('chooses Women, 7v7, and U10 from a youth name, and names the age group in the status', async () => {
      await open();
      await choose('sport-soccer');
      await type('name', 'U10 Girls 7v7');
      await leave('name');
      expect(group('gender').checked).toEqual(['Women']);
      expect(group('format').checked).toEqual(['7v7']);
      expect(group('level').checked).toEqual(['Rec']);
      expect(ageGroupLabel()).toBe('U10');
      expect(status()).toBe(
        'Gender, format, and age group were filled in from the name. Change any that are wrong.',
      );
    });

    it('reads Under 10s as the U10 age group and not as a format', async () => {
      await open();
      await choose('sport-soccer');
      await type('name', 'Under 10s');
      await leave('name');
      expect(group('format').checked).toEqual([]);
      expect(ageGroupLabel()).toBe('U10');
      expect(status()).toBe('Age group was filled in from the name. Change any that are wrong.');
    });

    it('keeps an age group chosen from the list when the name states another', async () => {
      await open();
      await choose('sport-soccer');
      await chooseOption(ageGroup(), 'u15', settle);
      await type('name', 'U10 Girls');
      await leave('name');
      expect(ageGroupLabel()).toBe('U15');
      expect(status()).toBe('Gender was filled in from the name. Change any that are wrong.');
    });

    it("reads Ladies' in the name as Women", async () => {
      await open();
      await choose('sport-beachVolleyball');
      await type('name', "Ladies' Night 2s");
      await leave('name');
      expect(group('gender').checked).toEqual(['Women']);
      expect(group('format').checked).toEqual(['2v2']);
      expect(group('level').checked).toEqual(['Rec']);
      expect(status()).toBe(
        'Gender and format were filled in from the name. Change any that are wrong.',
      );
    });

    it('keeps a gender chosen by hand, fills the rest, and names only those in the status', async () => {
      await open();
      await choose('sport-beachVolleyball');
      await choose('gender-mens');
      await type('name', NAME);
      await leave('name');
      expect(group('gender').checked).toEqual(['Men']);
      expect(group('format').checked).toEqual(['2v2']);
      expect(status()).toBe(
        'Format and level were filled in from the name. Change any that are wrong.',
      );
    });

    it('drops a choice from the status once the organizer changes it', async () => {
      await open();
      await choose('sport-beachVolleyball');
      await type('name', NAME);
      await leave('name');
      await choose('level-a');
      expect(status()).toBe(
        'Gender and format were filled in from the name. Change any that are wrong.',
      );
    });

    it('fills in once the sport is chosen, when the name was left first', async () => {
      await open();
      await type('name', NAME);
      await leave('name');
      await choose('sport-beachVolleyball');
      expect(group('format').checked).toEqual(['2v2']);
    });

    it('announces the status from a live region that is in the page before it has text', async () => {
      await open();
      await choose('sport-beachVolleyball');
      const region = document.querySelector('#create-league form fieldset [role="status"]');
      expect(region).not.toBeNull();
      expect(text(region)).toBe('');
      await type('name', NAME);
      await leave('name');
      expect(document.querySelector('#create-league form fieldset [role="status"]')).toBe(region);
      expect(text(region)).toContain('filled in from the name');
    });
  });

  describe('changing the sport', () => {
    it('keeps gender and age group, keeps 6v6, and resets BB to Rec for soccer', async () => {
      await open();
      await choose('sport-beachVolleyball');
      await choose('gender-mens');
      await choose('format-6');
      await choose('level-bb');
      await chooseOption(ageGroup(), 'over40', settle);
      await choose('sport-soccer');
      expect(group('gender').checked).toEqual(['Men']);
      expect(group('format').checked).toEqual(['6v6']);
      expect(group('level').checked).toEqual(['Rec']);
      expect(ageGroupLabel()).toBe('40+');
    });

    it('clears the format for softball, which has no 6v6', async () => {
      await open();
      await choose('sport-beachVolleyball');
      await choose('format-6');
      await choose('sport-softball');
      expect(group('format').checked).toEqual([]);
    });
  });

  describe('submitting', () => {
    async function fillRest() {
      await type('name', 'Sunday Night Sand');
      await choose('sport-beachVolleyball');
    }

    it('without a format sends nothing, shows the error under Format, and focuses its first chip', async () => {
      await open();
      await fillRest();
      await submit();
      expect(o.convex.calls).toEqual([]);
      expect(error('format')).toBe('Choose a format. Players filter leagues by it.');
      expect(document.querySelector('fieldset#format')?.getAttribute('aria-describedby')).toBe(
        'format-description format-error',
      );
      expect(input('format-2').getAttribute('aria-describedby')).toBe('format-error');
      expect(input('format-2').hasAttribute('aria-invalid')).toBe(false);
      expect(document.querySelector('#format-error')?.getAttribute('role')).toBe('alert');
      expect(document.activeElement).toBe(input('format-2'));
    });

    it('keeps every field as it was after the refusal', async () => {
      await open();
      await fillRest();
      await choose('gender-womens');
      await choose('level-aa');
      await chooseOption(ageGroup(), 'u12', settle);
      await submit();
      expect(group('gender').checked).toEqual(['Women']);
      expect(group('level').checked).toEqual(['AA']);
      expect(ageGroupLabel()).toBe('U12');
      expect(input('name').value).toBe('Sunday Night Sand');
      expect(group('format').checked).toEqual([]);
    });

    it('clears the error as soon as a format is chosen', async () => {
      await open();
      await fillRest();
      await submit();
      await choose('format-4');
      expect(error('format')).toBeNull();
      expect(document.querySelector('fieldset#format')?.getAttribute('aria-describedby')).toBe(
        'format-description',
      );
    });

    it('sends the chosen division', async () => {
      await open();
      await fillRest();
      await choose('gender-mens');
      await choose('format-6');
      await choose('level-bb');
      await chooseOption(ageGroup(), 'over40', settle);
      await submit();
      expect(o.convex.calls.map((call) => [call.name, call.args])).toEqual([
        [
          CREATE,
          {
            organizationId: COASTAL.organizationId,
            name: 'Sunday Night Sand',
            slug: 'sunday-night-sand',
            sport: 'beachVolleyball',
            locationIds: ['loc_pelican'],
            gender: 'mens',
            playersPerSide: 6,
            level: 'bb',
            ageGroup: 'over40',
          },
        ],
      ]);
    });

    it('shows a server refusal under the field, and keeps what was entered', async () => {
      await open();
      await fillRest();
      await choose('format-4');
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'format',
          code: 'formatInvalid',
          message: 'Choose a format. Players filter leagues by it.',
        }),
      );
      await o.flush();
      expect(error('format')).toBe('Choose a format. Players filter leagues by it.');
      expect(group('format').checked).toEqual(['4v4']);
      expect(document.activeElement).toBe(input('format-2'));
    });

    it('goes back to the defaults after a create', async () => {
      await open();
      await fillRest();
      await choose('gender-mens');
      await choose('format-4');
      await submit();
      o.convex.calls[0].resolve({ leagueId: 'lg_new' });
      await o.flush();
      await reopen();
      expect(document.querySelector('fieldset#gender')).toBeNull();
      await choose('sport-beachVolleyball');
      expect(group('gender').checked).toEqual(['Coed']);
      expect(group('format').checked).toEqual([]);
    });
  });

  describe('the minimum roster size', () => {
    async function withFormat(count: number) {
      await open();
      await type('name', 'Sunday Reverse Coed 4s');
      await choose('sport-beachVolleyball');
      await choose(`format-${count}`);
    }

    it('is behind a button until it is wanted', async () => {
      await withFormat(4);
      expect(document.querySelector('#minimum-roster-size')).toBeNull();
      await pressRaiseMinimum();
      expect(input('minimum-roster-size')).not.toBeNull();
      expect(document.activeElement).toBe(input('minimum-roster-size'));
      expect(text(document.querySelector('label[for="minimum-roster-size"]'))).toBe(
        'Minimum roster size',
      );
    });

    it('shows the error under the field when it is left below the format', async () => {
      await withFormat(4);
      await pressRaiseMinimum();
      await type('minimum-roster-size', '3');
      expect(error('minimum-roster-size')).toBeNull();
      await leave('minimum-roster-size');
      expect(error('minimum-roster-size')).toBe('4v4 needs at least 4 players. Enter 4 or more.');
      expect(input('minimum-roster-size').getAttribute('aria-invalid')).toBe('true');
      expect(input('minimum-roster-size').getAttribute('aria-describedby')).toBe(
        'minimum-roster-size-description minimum-roster-size-error',
      );
      await submit();
      expect(o.convex.calls).toEqual([]);
      expect(document.activeElement).toBe(input('minimum-roster-size'));
    });

    it('sends the number typed, and no minimum when it is blank', async () => {
      await withFormat(4);
      await pressRaiseMinimum();
      await type('minimum-roster-size', '6');
      await submit();
      expect(o.convex.calls[0].args).toMatchObject({ playersPerSide: 4, minimumRosterSize: 6 });
      o.convex.calls[0].resolve({ leagueId: 'lg_new' });
      await o.flush();
      await reopen();
      expect(document.querySelector('#minimum-roster-size')).toBeNull();

      await type('name', 'Second One');
      await choose('sport-beachVolleyball');
      await choose('format-4');
      await pressRaiseMinimum();
      await submit();
      expect(o.convex.calls[1].args).not.toHaveProperty('minimumRosterSize');
    });
  });

  describe('the Leagues list', () => {
    it('shows each league’s division under its name, and none for a league without one', async () => {
      await open([
        {
          leagueId: 'lg_a',
          name: 'Sunday Reverse Coed 4s',
          slug: 'sunday-reverse-coed-4s',
          sportName: 'Beach volleyball',
          sport: 'beachVolleyball',
          status: 'draft',
          locationNames: ['Pelican Shoals Sand Courts'],
          locations: [{ locationId: 'loc_pelican', name: 'Pelican Shoals Sand Courts' }],
          seasonDates: [],
          divisionLabel: 'Coed · 4v4 · BB',
        },
        {
          leagueId: 'lg_b',
          name: 'Old League',
          slug: 'old-league',
          sportName: 'Soccer',
          sport: 'soccer',
          status: 'published',
          locationNames: ['Redfish Flats Fields'],
          locations: [{ locationId: 'loc_redfish', name: 'Redfish Flats Fields' }],
          seasonDates: [],
        },
      ]);
      const rows = [...document.querySelectorAll<HTMLElement>('#leagues-list > li')];
      expect(text(rows[0].querySelector('[data-slot="league-division"]'))).toBe('Coed · 4v4 · BB');
      expect(rows[1].querySelector('[data-slot="league-division"]')).toBeNull();
    });
  });
  describe('the field markup the helm directives draw', () => {
    const fields = () => document.querySelector('app-league-division-fields')!;

    const shapes = (
      errors: { format?: boolean; minimum?: boolean; level?: boolean; ageGroup?: boolean },
      minimumShown = false,
    ) => [
      ...(errors.format ? [shapeOf('field-error', { id: 'format-error' }, 'mt-2')] : []),
      ...(minimumShown
        ? [
            shapeOf(
              'field',
              {
                'data-orientation': 'vertical',
                ...(errors.minimum ? { 'data-matches-spartan-invalid': 'true' } : {}),
              },
              'mt-4',
            ),
            shapeOf('field-label', { for: 'minimum-roster-size' }),
            shapeOf('input', {
              id: 'minimum-roster-size',
              type: 'number',
              inputmode: 'numeric',
              autocomplete: 'off',
              'aria-describedby': errors.minimum
                ? 'minimum-roster-size-description minimum-roster-size-error'
                : 'minimum-roster-size-description',
              ...(errors.minimum ? { 'aria-invalid': 'true', ...INVALID_ATTRIBUTES } : {}),
            }),
            shapeOf('field-description', { id: 'minimum-roster-size-description' }),
            ...(errors.minimum
              ? [shapeOf('field-error', { id: 'minimum-roster-size-error' })]
              : []),
          ]
        : []),
      ...(errors.level ? [shapeOf('field-error', { id: 'level-error' }, 'mt-2')] : []),
      shapeOf('field', {
        'data-orientation': 'vertical',
        ...(errors.ageGroup ? { 'data-matches-spartan-invalid': 'true' } : {}),
      }),
      shapeOf('field-label', { for: 'age-group' }),
      selectTriggerShape(
        'age-group',
        {
          'aria-describedby': errors.ageGroup
            ? 'age-group-description age-group-error'
            : 'age-group-description',
        },
        errors.ageGroup,
      ),
      shapeOf('field-description', { id: 'age-group-description' }),
      ...(errors.ageGroup ? [shapeOf('field-error', { id: 'age-group-error' })] : []),
    ];

    it('draws the same elements, class sets, and attributes when valid', async () => {
      await open();
      await choose('sport-beachVolleyball');
      expect(formShapes(fields())).toEqual(shapes({}));
    });

    it('draws the Format error under its chips after a submit with no format', async () => {
      await open();
      await type('name', 'Sunday Night Sand');
      await choose('sport-beachVolleyball');
      await submit();
      expect(formShapes(fields())).toEqual(shapes({ format: true }));
    });

    it('draws the Level error under its chips when the server refuses the level', async () => {
      await open();
      await type('name', 'Sunday Reverse Coed 4s');
      await choose('sport-beachVolleyball');
      await choose('format-4');
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'level',
          code: 'levelInvalid',
          message: 'Choose one of the levels listed.',
        }),
      );
      await o.flush();
      expect(formShapes(fields())).toEqual(shapes({ level: true }));
    });

    it('draws the Age group trigger invalid, with its error in aria-describedby, when the server refuses it', async () => {
      await open();
      await type('name', 'Sunday Reverse Coed 4s');
      await choose('sport-beachVolleyball');
      await choose('format-4');
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'ageGroup',
          code: 'ageGroupInvalid',
          message: 'Choose an age group from the list.',
        }),
      );
      await o.flush();
      expect(formShapes(fields())).toEqual(shapes({ ageGroup: true }));
      expect(error('age-group')).toBe('Choose an age group from the list.');
    });

    it('draws Minimum roster size as a number field with a numeric keyboard, valid and invalid', async () => {
      await open();
      await type('name', 'Sunday Reverse Coed 4s');
      await choose('sport-beachVolleyball');
      await choose('format-4');
      await pressRaiseMinimum();
      expect(formShapes(fields())).toEqual(shapes({}, true));
      await type('minimum-roster-size', '3');
      await leave('minimum-roster-size');
      expect(formShapes(fields())).toEqual(shapes({ minimum: true }, true));
    });
  });
});
