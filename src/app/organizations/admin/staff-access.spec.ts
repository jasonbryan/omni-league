import { ConvexError } from 'convex/values';
import { ConvexOfflineError } from '../../core/data/convex';
import {
  failureAlert,
  hasNoAccess,
  refusalText,
  staffRoleOf,
  staffSummary,
  type StaffAccess,
} from './staff-access';

const camp = (name: string) => ({ type: 'camp' as const, name, slug: name });
const training = (name: string) => ({ type: 'training' as const, name, slug: name });
const manager = (access: Partial<StaffAccess> = {}): StaffAccess => ({
  role: 'assigned',
  leagueNames: [],
  ...access,
});
const orgWide = (role: 'owner' | 'admin', coaches?: StaffAccess['coaches']): StaffAccess => ({
  ...{ role, leagueNames: [] },
  ...(coaches && { coaches }),
});

describe('staffSummary', () => {
  const summaries: [string, StaffAccess][] = [
    ['Owner', orgWide('owner')],
    ['Admin', orgWide('admin')],
    ['Admin, coach of 1', orgWide('admin', [camp('Fall Camp')])],
    ['Manager of Coed 4s', manager({ leagueNames: ['Coed 4s'] })],
    [
      'Manager of 3 programs',
      manager({ leagueNames: ['Coed 4s'], tournamentNames: ['Open'], campNames: ['Fall Camp'] }),
    ],
    [
      'Manager of 3 programs, coach of 1',
      manager({ leagueNames: ['A', 'B', 'C'], coaches: [camp('Fall Camp')] }),
    ],
    ['Coach of Fall Camp', manager({ coaches: [camp('Fall Camp')] })],
    ['Coach of 2 programs', manager({ coaches: [camp('Fall Camp'), training('Serving')] })],
    [
      'Manager and coach of Fall Camp',
      manager({ campNames: ['Fall Camp'], coaches: [camp('Fall Camp')] }),
    ],
    [
      'Manager and coach of Serving',
      manager({ trainingNames: ['Serving'], coaches: [training('Serving')] }),
    ],
    [
      'Manager of Fall Camp, coach of 1',
      manager({ campNames: ['Fall Camp'], coaches: [training('Fall Camp')] }),
    ],
    ['No access', manager()],
  ];
  it.each(summaries)('says "%s"', (summary, access) => {
    expect(staffSummary(access)).toBe(summary);
  });
});

describe('staffRoleOf', () => {
  it('tells a coach who manages nothing from a manager and from someone with no access', () => {
    expect(staffRoleOf(manager({ coaches: [camp('Fall Camp')] }))).toBe('coach');
    expect(staffRoleOf(manager({ leagueNames: ['A'], coaches: [camp('Fall Camp')] }))).toBe(
      'assigned',
    );
    expect(staffRoleOf(manager())).toBe('assigned');
    expect(hasNoAccess(manager())).toBe(true);
    expect(staffRoleOf(orgWide('admin', [camp('Fall Camp')]))).toBe('admin');
  });
});

describe('what a failed change says', () => {
  const words = { name: 'Dana', title: 'It did not work.', next: 'Save again.' };

  it('gives the server’s reason and what to do next', () => {
    expect(failureAlert(new ConvexError({ code: 'assignmentGone' }), words)).toEqual({
      kind: 'failed',
      title: 'It did not work.',
      description: 'One of the leagues or programs no longer exists. Save again.',
    });
  });

  it('says someone who coaches nothing any more cannot be a coach only', () => {
    expect(refusalText(new ConvexError({ code: 'leaguesEmpty' }), 'Dana')).toBe(
      'Dana no longer coaches anything.',
    );
  });

  it('blames nothing it does not know about', () => {
    expect(failureAlert(new Error('secret'), words)).toEqual({
      kind: 'failed',
      title: 'It did not work.',
      description: 'Nothing has changed for Dana. Reload the page and try again.',
    });
  });

  it('says so while there is no connection', () => {
    expect(failureAlert(new ConvexOfflineError(), words)).toEqual({
      kind: 'offline',
      description: "Nothing has changed for Dana. Try again when you're connected.",
    });
  });
});
