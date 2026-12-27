import { describe, expect, test } from 'vitest';
import type { Doc, Id } from '../_generated/dataModel';
import {
  evaluateTeam,
  isEntryActive,
  teamConfirmationReasons,
  type TeamPriceState,
  type TeamRows,
} from './teamConfirmation';

const entry = (n: number) => `entry_${n}` as Id<'rosterEntries'>;
const entries = (count: number) => Array.from({ length: count }, (_, index) => entry(index + 1));
const assessed = (
  rosterEntryId: Id<'rosterEntries'> | undefined,
  status: Doc<'feeAssessments'>['status'],
) => ({ rosterEntryId, status });

const TEAM_PRICED = { minimumRosterSize: 4, teamPriceCents: 40_000 };
const FREE = { minimumRosterSize: 4 };
const SPLIT = { ...TEAM_PRICED, playerPriceCents: 3_000 };

const rows = (over: Partial<TeamRows>): TeamRows => ({
  season: TEAM_PRICED,
  teamPrice: 'paid',
  rosteredEntryIds: entries(4),
  assessments: entries(4).map((id) => assessed(id, 'carried')),
  paidPlayerPrices: [],
  ...over,
});

describe('evaluateTeam', () => {
  test('confirms a team at the minimum whose entries are carried or hold a prepaid slot', () => {
    const assessments = [
      assessed(entry(1), 'carried'),
      ...[2, 3, 4].map((n) => assessed(entry(n), 'prepaid_slot')),
    ];
    expect(evaluateTeam(rows({ assessments }))).toEqual({ confirmed: true, unpaidEntryCount: 0 });
  });

  test('does not confirm a paid team below the minimum, and a free slot is no player', () => {
    const three = rows({
      rosteredEntryIds: entries(3),
      assessments: [
        ...entries(3).map((id) => assessed(id, 'carried')),
        assessed(undefined, 'prepaid_slot'),
      ],
    });
    expect(evaluateTeam(three)).toEqual({ confirmed: false, unpaidEntryCount: 0 });
  });

  test('counts an entry with no assessment, or a reserved one, as unpaid', () => {
    const assessments = [
      assessed(entry(1), 'carried'),
      assessed(entry(2), 'carried'),
      assessed(entry(3), 'reserved'),
    ];
    expect(evaluateTeam(rows({ assessments }))).toEqual({ confirmed: false, unpaidEntryCount: 2 });
  });

  test('ignores the assessment of an entry that is no longer rostered', () => {
    const assessments = [
      ...entries(3).map((id) => assessed(id, 'carried')),
      assessed(entry(9), 'carried'),
    ];
    expect(evaluateTeam(rows({ assessments }))).toEqual({ confirmed: false, unpaidEntryCount: 1 });
  });

  test.each<TeamPriceState>(['due', 'processing'])(
    'does not confirm a team whose entries are paid while its team price is %s',
    (teamPrice) => {
      expect(evaluateTeam(rows({ teamPrice }))).toEqual({ confirmed: false, unpaidEntryCount: 0 });
    },
  );

  test('confirms a team whose team price is marked paid offline', () => {
    const assessments = entries(4).map((id) => assessed(id, 'billed'));
    expect(evaluateTeam(rows({ teamPrice: 'paid_offline', assessments })).confirmed).toBe(true);
  });

  test('confirms a team in a season with no price once its entries are paid', () => {
    expect(evaluateTeam(rows({ season: FREE, teamPrice: 'none' })).confirmed).toBe(true);
  });

  test('counts an entry whose fee is billed to the organization as paid', () => {
    const assessments = entries(4).map((id) => assessed(id, 'billed'));
    expect(evaluateTeam(rows({ season: FREE, teamPrice: 'none', assessments }))).toEqual({
      confirmed: true,
      unpaidEntryCount: 0,
    });
  });

  test('does not confirm a split-price team on the team payment alone', () => {
    expect(evaluateTeam(rows({ season: SPLIT }))).toEqual({
      confirmed: false,
      unpaidEntryCount: 4,
    });
  });

  test('confirms a split-price team once every rostered player has paid the player price too', () => {
    const paidBy = (count: number) =>
      rows({
        season: SPLIT,
        paidPlayerPrices: entries(count).map((rosterEntryId) => ({ rosterEntryId })),
      });
    expect(evaluateTeam(paidBy(3))).toEqual({ confirmed: false, unpaidEntryCount: 1 });
    expect(evaluateTeam(paidBy(4))).toEqual({ confirmed: true, unpaidEntryCount: 0 });
  });

  test('ignores the paid price of a player who is no longer rostered', () => {
    const paidPlayerPrices = [entry(1), entry(2), entry(3), entry(9)].map((rosterEntryId) => ({
      rosterEntryId,
    }));
    expect(evaluateTeam(rows({ season: SPLIT, paidPlayerPrices }))).toEqual({
      confirmed: false,
      unpaidEntryCount: 1,
    });
  });
});

describe('isEntryActive', () => {
  test.each([
    ['carried', true],
    ['prepaid_slot', true],
    ['billed', true],
    ['reserved', false],
  ] as const)('a rostered player whose place is %s', (status, active) => {
    expect(isEntryActive({ status: 'rostered' }, { status })).toBe(active);
    expect(isEntryActive({ status: 'removed' }, { status })).toBe(false);
  });

  test('not a player whose place nobody has paid for', () => {
    expect(isEntryActive({ status: 'rostered' }, null)).toBe(false);
    expect(isEntryActive({ status: 'rostered' }, undefined)).toBe(false);
  });
});

describe('teamConfirmationReasons', () => {
  const texts = (
    team: Partial<Parameters<typeof teamConfirmationReasons>[0]>,
    teamPrice: TeamPriceState,
  ) =>
    teamConfirmationReasons({ rosterCount: 4, unpaidEntryCount: 0, ...team }, FREE, teamPrice).map(
      ({ text }) => text,
    );

  test('says how many more players the team needs', () => {
    expect(texts({ rosterCount: 3 }, 'paid')).toEqual(['Needs 1 more player']);
    expect(texts({ rosterCount: 2 }, 'paid')).toEqual(['Needs 2 more players']);
  });

  test('puts the players first, then the team price', () => {
    expect(texts({ rosterCount: 2, unpaidEntryCount: 2 }, 'due')).toEqual([
      'Needs 2 more players',
      'Team price due',
    ]);
  });

  test('names the unpaid entries only when the team price is not the reason', () => {
    expect(texts({ unpaidEntryCount: 4 }, 'due')).toEqual(['Team price due']);
    expect(texts({ unpaidEntryCount: 4 }, 'processing')).toEqual(['Team price processing']);
    expect(texts({ unpaidEntryCount: 1 }, 'paid')).toEqual(['Fee due for 1 player']);
    expect(texts({ unpaidEntryCount: 2 }, 'none')).toEqual(['Fees due for 2 players']);
  });

  test('counts every player as unpaid on a team stored before the count was', () => {
    expect(texts({ unpaidEntryCount: undefined }, 'none')).toEqual(['Fees due for 4 players']);
  });

  test('gives no reason for a confirmed team', () => {
    expect(texts({ confirmedAt: 1, rosterCount: 3, unpaidEntryCount: 1 }, 'due')).toEqual([]);
  });

  test('gives "Team price due" for a split-price team whose entries are carried by player payments', () => {
    const { confirmed } = evaluateTeam(rows({ season: SPLIT, teamPrice: 'due' }));
    expect(confirmed).toBe(false);
    expect(texts({ unpaidEntryCount: 0 }, 'due')).toEqual(['Team price due']);
  });
});
