import type { ProgramType } from '../../../../convex/lib/programs';
import { programStatus, runsOf } from '../../../../convex/lib/programStatus';
import { filterPrograms, filterQueryString, type ProgramFacts } from './program-filters';

// 2027-03-10 has begun everywhere from 12:00 UTC on, and has not ended until 12:00 UTC the next day.
const TODAY = '2027-03-10';
const NOW = Date.parse(`${TODAY}T18:00:00Z`);

const run = (startDate: string, endDate: string) => ({ startDate, endDate });
const NOT_STARTED = run('2027-04-01', '2027-04-02');
const RUNNING = run('2027-03-01', '2027-03-20');
const OVER = run('2027-01-01', '2027-01-02');

describe('programStatus', () => {
  const draft = { type: 'camp', status: 'draft' } as const;
  const archived = { type: 'camp', status: 'archived' } as const;
  const published = { type: 'camp', status: 'published' } as const;
  const league = { type: 'league', status: 'published' } as const;

  it('is Draft while not published, whatever its dates', () => {
    for (const runs of [[], [RUNNING], [OVER], [NOT_STARTED]]) {
      expect(programStatus(draft, runs, NOW)).toBe('draft');
    }
  });

  it('is Archived while archived, whatever its dates', () => {
    for (const runs of [[], [RUNNING], [OVER], [NOT_STARTED]]) {
      expect(programStatus(archived, runs, NOW)).toBe('archived');
    }
  });

  it('is In progress on the first and the last day, and not the day before or after', () => {
    const status = (startDate: string, endDate: string) =>
      programStatus(published, [run(startDate, endDate)], NOW);
    expect(status(TODAY, TODAY)).toBe('inProgress');
    expect(status(TODAY, '2027-03-20')).toBe('inProgress');
    expect(status('2027-03-01', TODAY)).toBe('inProgress');
    expect(status('2027-03-11', '2027-03-20')).toBe('published');
    expect(status('2027-03-01', '2027-03-09')).toBe('ended');
  });

  it('reads the date at UTC-12, so a last day lasts until it has ended everywhere', () => {
    const lastDay = [run(TODAY, TODAY)];
    const at = (instant: string) => programStatus(published, lastDay, Date.parse(instant));
    expect(at('2027-03-10T11:59:59Z')).toBe('published');
    expect(at('2027-03-10T12:00:00Z')).toBe('inProgress');
    expect(at('2027-03-11T11:59:59Z')).toBe('inProgress');
    expect(at('2027-03-11T12:00:00Z')).toBe('ended');
  });

  it('is Published for a program with no dates yet', () => {
    expect(programStatus(published, [], NOW)).toBe('published');
  });

  it('judges a league’s seasons one at a time, and is Published once every one has ended', () => {
    const status = (...runs: ReturnType<typeof run>[]) => programStatus(league, runs, NOW);
    expect(status(OVER, RUNNING, NOT_STARTED)).toBe('inProgress');
    expect(status(OVER, NOT_STARTED)).toBe('published');
    expect(status(OVER, run('2026-09-01', '2026-11-01'))).toBe('published');
  });
});

describe('runsOf', () => {
  it('is one run for a start and an end, and none without them', () => {
    expect(runsOf({ startDate: '2027-01-01', endDate: '2027-01-02' })).toEqual([
      run('2027-01-01', '2027-01-02'),
    ]);
    expect(runsOf({})).toEqual([]);
    expect(runsOf({ startDate: '2027-01-01' })).toEqual([]);
  });
});

const ALPHA = { locationId: 'loc_a', name: 'Alpha Field' };
const BRAVO = { locationId: 'loc_b', name: 'Bravo Beach' };

const program = (
  name: string,
  facts: Partial<ProgramFacts> = {},
): ProgramFacts & { name: string } => ({
  name,
  status: 'published',
  runs: [],
  sport: 'soccer',
  locations: [ALPHA],
  ...facts,
});

const ROWS = [
  program('draft soccer', { status: 'draft' }),
  program('published softball', { sport: 'softball', locations: [BRAVO] }),
  program('running soccer', { runs: [RUNNING], locations: [BRAVO, ALPHA] }),
  program('ended softball', { sport: 'softball', runs: [OVER] }),
];

const NONE = { status: null, sport: null, location: null };

describe('filterPrograms', () => {
  const filtered = (
    params: Partial<Record<keyof typeof NONE, string>> = {},
    rows = ROWS,
    type: ProgramType = 'camp',
  ) => filterPrograms(type, rows, { ...NONE, ...params }, NOW);
  const names = (result: ReturnType<typeof filtered>) => result.matching.map((row) => row.name);

  it('shows every program with its status and a count for each status when nothing is set', () => {
    const result = filtered();
    expect(result.matching.map((row) => row.shownStatus)).toEqual([
      'draft',
      'published',
      'inProgress',
      'ended',
    ]);
    expect(result.counts).toEqual({
      all: 4,
      draft: 1,
      published: 1,
      inProgress: 1,
      ended: 1,
      archived: 0,
    });
    expect(result.isSet).toBe(false);
  });

  it('counts 0 for a status with no program', () => {
    expect(filtered({}, [ROWS[0]]).counts).toEqual({
      all: 1,
      draft: 1,
      published: 0,
      inProgress: 0,
      ended: 0,
      archived: 0,
    });
  });

  it('keeps only the chosen status', () => {
    expect(names(filtered({ status: 'in-progress' }))).toEqual(['running soccer']);
    expect(names(filtered({ status: 'ended' }))).toEqual(['ended softball']);
    expect(filtered({ status: 'draft' }).isSet).toBe(true);
  });

  it.each(['tournament', 'camp', 'training'] as const)('offers a %s Archived last', (type) => {
    expect(filtered({}, ROWS, type).statusChoices.map(({ label }) => label)).toEqual([
      'Draft',
      'Published',
      'In progress',
      'Ended',
      'Archived',
    ]);
  });

  it('counts a league between seasons as Published, and offers and reads no Ended', () => {
    const result = filtered({ status: 'ended' }, ROWS, 'league');
    expect(result.statusChoices.map(({ label }) => label)).toEqual([
      'Draft',
      'Published',
      'In progress',
      'Archived',
    ]);
    expect(result.counts).toMatchObject({ all: 4, published: 2, ended: 0 });
    expect(result.status).toBeUndefined();
    expect(result.isSet).toBe(false);
    expect(result.matching).toHaveLength(4);
    expect(names(filtered({ status: 'published' }, ROWS, 'league'))).toEqual([
      'published softball',
      'ended softball',
    ]);
  });

  it('leaves archived programs out of All and its count, and shows them under Archived', () => {
    const rows = [...ROWS, program('old soccer', { status: 'archived', runs: [OVER] })];
    const all = filtered({}, rows);
    expect(names(all)).not.toContain('old soccer');
    expect(all.counts).toMatchObject({ all: 4, archived: 1, ended: 1 });
    expect(all.total).toBe(5);
    const archived = filtered({ status: 'archived' }, rows);
    expect(names(archived)).toEqual(['old soccer']);
    expect(archived.matching[0]?.shownStatus).toBe('archived');
    expect(archived.isSet).toBe(true);
  });

  it('offers the sports and locations the programs have, in a fixed order', () => {
    const result = filtered();
    expect(result.sportOptions).toEqual([
      { value: 'soccer', label: 'Soccer' },
      { value: 'softball', label: 'Softball' },
    ]);
    expect(result.locationOptions).toEqual([
      { value: 'loc_a', label: 'Alpha Field' },
      { value: 'loc_b', label: 'Bravo Beach' },
    ]);
  });

  it('offers no sport or location choice when the programs share one', () => {
    const result = filtered({ sport: 'soccer', location: 'loc_a' }, [ROWS[0]]);
    expect(result.sportOptions).toEqual([]);
    expect(result.locationOptions).toEqual([]);
    expect(result.isSet).toBe(false);
  });

  it('matches a location if any of the program’s locations is the chosen one', () => {
    expect(names(filtered({ location: 'loc_b' }))).toEqual([
      'published softball',
      'running soccer',
    ]);
  });

  it('needs every filter to match, and counts statuses within the chosen sport and location', () => {
    const result = filtered({ sport: 'softball', location: 'loc_a', status: 'draft' });
    expect(names(result)).toEqual([]);
    expect(result.counts).toEqual({
      all: 1,
      draft: 0,
      published: 0,
      inProgress: 0,
      ended: 1,
      archived: 0,
    });
    expect(names(filtered({ sport: 'softball', location: 'loc_a' }))).toEqual(['ended softball']);
  });

  it('treats an unknown value as not set', () => {
    const result = filtered({ status: 'paused', sport: 'curling', location: 'loc_gone' });
    expect(result.isSet).toBe(false);
    expect(result.status).toBeUndefined();
    expect(result.sport).toBeUndefined();
    expect(result.location).toBeUndefined();
    expect(result.matching).toHaveLength(4);
  });
});

describe('filterQueryString', () => {
  it('keeps only the three filters, encoded', () => {
    expect(filterQueryString({ status: 'draft', sport: null, location: 'a&b' })).toBe(
      'status=draft&location=a%26b',
    );
    expect(filterQueryString(NONE)).toBe('');
  });
});
