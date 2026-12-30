import {
  publicProgramNames,
  readPublicProgramNames,
  type PublicProgramNames,
  type PublicProgramType,
} from './public-program-names';

const PROGRAMS: [PublicProgramType, string][] = [
  ['tournament', 'Gulf Coast Beach Open'],
  ['camp', 'Junior Beach Volleyball Camp'],
  ['training', 'Tuesday Serving Clinic'],
];
const ORGANIZATION = { slug: 'gulf-coast-sport-social', name: 'Gulf Coast Sport & Social' };

describe.each(PROGRAMS)('the %s names', (type, name) => {
  const PROGRAM = { slug: 'the-program', name };
  const NAMES = { organization: ORGANIZATION, [type]: PROGRAM };
  const ROUTE = { orgSlug: ORGANIZATION.slug, slug: PROGRAM.slug };
  const changed = (state: Record<string, unknown>) => ({ ...NAMES, ...state });

  describe('publicProgramNames', () => {
    it('keeps the slug and the name of the organization and the program under its type, and nothing else', () => {
      const organization = { ...ORGANIZATION, logoUrl: 'https://cdn.example/a.png' };
      const program = { ...PROGRAM, maximumTeams: 16, coachNames: ['Dana'] };
      const state = publicProgramNames(type, organization, program);

      expect(state).toEqual(NAMES);
      expect(Object.keys(state)).toEqual(['organization', type]);
      expect(Object.keys(state.organization)).toEqual(['slug', 'name']);
      expect(Object.keys(state[type] ?? {})).toEqual(['slug', 'name']);
    });
  });

  describe('readPublicProgramNames', () => {
    it('returns the names of a state that matches the route', () => {
      expect(readPublicProgramNames(type, NAMES, ROUTE)).toEqual(NAMES);
    });

    it('returns the names a link wrote with publicProgramNames', () => {
      const state: PublicProgramNames = publicProgramNames(type, ORGANIZATION, PROGRAM);

      expect(readPublicProgramNames(type, state, ROUTE)).toEqual(NAMES);
    });

    it.each<[string, (names: Record<string, unknown>) => unknown]>([
      ['no state', () => undefined],
      ['null', () => null],
      ['a string', () => 'Gulf Coast'],
      ['an empty object', () => ({})],
      ['another page’s state', () => ({ registered: true })],
      ['the league page’s names', (n) => ({ organization: n['organization'], league: PROGRAM })],
      ['no organization', (n) => ({ [type]: n[type] })],
      ['no program', (n) => ({ organization: n['organization'] })],
      ['an undefined program', (n) => ({ ...n, [type]: undefined })],
      [
        'an organization name that is not text',
        () => changed({ organization: { ...ORGANIZATION, name: 4 } }),
      ],
      [
        'an organization slug that is null',
        () => changed({ organization: { ...ORGANIZATION, slug: null } }),
      ],
      ['a program name that is not text', () => changed({ [type]: { ...PROGRAM, name: ['a'] } })],
      ['an empty program name', () => changed({ [type]: { ...PROGRAM, name: '' } })],
      ['a number for a program slug', () => changed({ [type]: { ...PROGRAM, slug: 1 } })],
    ])('falls back to the plain skeleton for %s', (_, break_) => {
      expect(readPublicProgramNames(type, break_(NAMES), ROUTE)).toBeUndefined();
    });

    it.each([
      ['organization', { ...ROUTE, orgSlug: 'lakeshore-sand-league' }],
      ['program', { ...ROUTE, slug: 'winter-doubles-classic' }],
    ])('falls back to the plain skeleton when the %s slug is not the route’s', (_, route) => {
      expect(readPublicProgramNames(type, NAMES, route)).toBeUndefined();
    });

    it.each(PROGRAMS.filter(([otherType]) => otherType !== type))(
      'reads nothing from the %s key of another program’s state',
      (otherType) => {
        const state = { organization: ORGANIZATION, [otherType]: PROGRAM };

        expect(readPublicProgramNames(type, state, ROUTE)).toBeUndefined();
      },
    );
  });
});
