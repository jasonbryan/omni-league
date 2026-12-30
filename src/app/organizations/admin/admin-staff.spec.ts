import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { ConvexError } from 'convex/values';
import { INVITE_MESSAGES, INVITE_RESTORE_WINDOW_MS } from '../../../../convex/lib/inviteInput';
import { ConvexOfflineError } from '../../core/data/convex';
import { expectSkeletonBoxes } from '../../ui/testing/skeleton-boxes';
import { AdminArea } from './admin-area';
import { AdminStaff } from './admin-staff';
import { DESTRUCTIVE_BUTTON, OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import {
  adminRoutes,
  COASTAL,
  GET_ADMIN_CONTEXT,
  openAdmin,
  text,
  expectPageAndShellSubscriptions,
} from './testing/admin-harness';
import {
  fieldShape,
  formShapes,
  inputShape,
  shapeOf,
  type FormShape,
} from '../../ui/testing/form-shapes';
import { STICKY_FOOTER_CLEARANCE } from './sticky-footer';
import { expectPendingSpinner } from '../../ui/testing/spinner';
import { expectBadge } from '../../ui/testing/badge';
import { expectBar } from '../../shell/testing/bar-title';
import { expectBareCards } from '../../ui/testing/card';
import { describeOfflineTab, loadingStatus } from './testing/offline-tab';

const ROUTES = adminRoutes(AdminArea, [{ path: 'staff', component: AdminStaff }]);
const URL = `/app/organizations/${COASTAL.slug}/staff`;
const LIST_MEMBERS = 'memberships:listForOrganization';
const LIST_PENDING = 'invites:listPending';
const LIST_LEAGUES = 'leagues:listForAdmin';
const LIST_TOURNAMENTS = 'tournaments:listForOrganization';
const LIST_CAMPS = 'camps:listForOrganization';
const LIST_TRAINING = 'trainings:listForOrganization';
const STAFF_COUNT = 'memberships:staffCount';
const PENDING_COUNT = 'invites:pendingCount';
const CREATE = 'invites:create';
const REVOKE = 'invites:revoke';
const RESTORE = 'invites:restore';
const tokens = (value: string) => value.split(' ').sort();

const NOW = Date.UTC(2026, 9, 11, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

const MEMBERS = [
  {
    membershipId: 'mem_1',
    name: 'Luis Herrera',
    email: 'luis.herrera@example.com',
    role: 'admin',
    leagueNames: [],
    isYou: false,
  },
  {
    membershipId: 'mem_2',
    name: 'Maya Okafor',
    email: 'maya.okafor@example.com',
    role: 'admin',
    leagueNames: [],
    isYou: true,
  },
  {
    membershipId: 'mem_3',
    name: 'Priya Natarajan',
    email: 'priya.natarajan@example.com',
    role: 'assigned',
    leagueNames: ['Sunday Reverse Coed 4s', 'Thursday Night Coed 2s'],
    isYou: false,
  },
];

const PENDING = [
  {
    inviteId: 'inv_dana',
    email: 'dana.whitlock@example.com',
    role: 'assigned',
    leagueNames: ['Wednesday Coed Slow-Pitch'],
    expiresAt: NOW + 12 * DAY,
  },
  {
    inviteId: 'inv_castillo',
    email: 'r.castillo@example.com',
    role: 'assigned',
    leagueNames: ['Coed 7v7 Rec'],
    expiresAt: NOW - 9 * DAY,
  },
];

const LEAGUES = [
  {
    leagueId: 'lg_7v7',
    name: 'Coed 7v7 Rec',
    slug: 'coed-7v7-rec',
    sportName: 'Soccer',
    status: 'published',
    locationNames: ['A'],
  },
  {
    leagueId: 'lg_4s',
    name: 'Sunday Reverse Coed 4s',
    slug: 'sunday-reverse-coed-4s',
    sportName: 'Beach volleyball',
    status: 'draft',
    locationNames: ['B'],
  },
  {
    leagueId: 'lg_2s',
    name: 'Thursday Night Coed 2s',
    slug: 'thursday-night-coed-2s',
    sportName: 'Beach volleyball',
    status: 'draft',
    locationNames: ['B'],
  },
  {
    leagueId: 'lg_slow',
    name: 'Wednesday Coed Slow-Pitch',
    slug: 'wednesday-coed-slow-pitch',
    sportName: 'Softball',
    status: 'draft',
    locationNames: ['C'],
  },
];

const TOURNAMENTS = [
  {
    tournamentId: 'tn_gulf',
    programId: 'pg_gulf',
    name: 'Gulf Coast Beach Open',
    slug: 'gulf-coast-beach-open',
    startDate: '2027-01-16',
    endDate: '2027-01-17',
    status: 'published',
  },
  {
    tournamentId: 'tn_winter',
    programId: 'pg_winter',
    name: 'Winter Doubles Classic',
    slug: 'winter-doubles-classic',
    startDate: '2027-02-06',
    endDate: '2027-02-06',
    status: 'draft',
  },
];

const CAMPS = [
  {
    campId: 'cp_junior',
    programId: 'pg_junior',
    name: 'Junior Beach Volleyball Camp',
    slug: 'junior-beach-volleyball-camp',
    minimumAge: 9,
    maximumAge: 14,
    status: 'draft',
  },
  {
    campId: 'cp_fall',
    programId: 'pg_fall',
    name: 'Fall Break Camp',
    slug: 'fall-break-camp',
    minimumAge: 10,
    maximumAge: 16,
    status: 'draft',
  },
];

const TRAINING = [
  {
    trainingId: 'tr_serving',
    programId: 'pg_serving',
    name: 'Tuesday Serving Clinic',
    slug: 'tuesday-serving-clinic',
    coachNames: ['Dana Ruiz'],
    status: 'draft',
  },
  {
    trainingId: 'tr_passing',
    programId: 'pg_passing',
    name: 'Adult Passing Clinic',
    slug: 'adult-passing-clinic',
    coachNames: ['Lee Park'],
    minimumAge: 16,
    status: 'draft',
  },
];

const TOKEN = 'vT3kq9Xo-PwGYsFI6eyKfmW2cGdPZEabYr7_hN1uLcA';

describe('AdminStaff', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;
  let timeoutsFaked: boolean;

  beforeEach(() => {
    timeoutsFaked = false;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    // Restored first: a spy made on a faked timer would otherwise put the fake back.
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function open(
    lists: {
      members?: unknown[];
      pending?: unknown[];
      leagues?: unknown[];
      tournaments?: unknown[] | 'pending';
      camps?: unknown[] | 'pending';
      training?: unknown[] | 'pending';
    } = {},
  ) {
    o = await openAdmin(ROUTES, URL);
    if (timeoutsFaked) {
      // The harness flush waits on a real setTimeout, which a faked one never fires.
      o.flush = async () => {
        await o.harness.fixture.whenStable();
        await vi.advanceTimersByTimeAsync(0);
        await o.harness.fixture.whenStable();
      };
    }
    page = o.page;
    o.acceptToken();
    o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
    await o.flush();
    if (lists.members) o.subscription(LIST_MEMBERS)!.emit(lists.members);
    if (lists.pending) o.subscription(LIST_PENDING)!.emit(lists.pending);
    if (lists.leagues) o.subscription(LIST_LEAGUES)!.emit(lists.leagues);
    if (lists.tournaments !== 'pending') {
      o.subscription(LIST_TOURNAMENTS)!.emit(lists.tournaments ?? []);
    }
    if (lists.camps !== 'pending') o.subscription(LIST_CAMPS)!.emit(lists.camps ?? []);
    if (lists.training !== 'pending') o.subscription(LIST_TRAINING)!.emit(lists.training ?? []);
    await o.flush();
  }
  const main = () => document.querySelector<HTMLElement>('main#main')!;
  async function openFull() {
    await open({ members: MEMBERS, pending: PENDING, leagues: LEAGUES });
    for (const sub of o.convex.activeSubscriptions) {
      if (sub.name === STAFF_COUNT) sub.emit(MEMBERS.length);
      if (sub.name === PENDING_COUNT) sub.emit(PENDING.length);
    }
    await o.flush();
  }

  const panel = () => document.querySelector<HTMLElement>('#invite')!;
  const inviteButton = () =>
    [...page.querySelectorAll('button')].find((button) => text(button) === 'Invite staff')!;
  const closeButton = () =>
    panel()
      .closest('hlm-sheet-content')!
      .querySelector<HTMLButtonElement>('button[aria-label="Close"]')!;

  async function pressInvite() {
    inviteButton().click();
    await o.flush();
  }

  async function openForm(lists?: Parameters<typeof open>[0]) {
    await open(lists);
    await pressInvite();
  }

  async function openFullForm() {
    await openFull();
    await pressInvite();
  }

  const input = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!;
  const form = () => document.querySelector<HTMLFormElement>('#invite form')!;
  const submitButton = () => form().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const members = () => [...document.querySelectorAll<HTMLElement>('#members-list > li')];
  const pending = () => [...document.querySelectorAll<HTMLElement>('#pending-list > li')];
  const error = (id: string) => text(document.querySelector(`#${id}-error`)) ?? null;
  const calls = () => o.convex.calls.map((c) => [c.name, c.args]);
  const league = (n: number) => document.querySelector<HTMLButtonElement>(`#league-${n}`)!;
  const pendingSection = () =>
    document.querySelector('section[aria-labelledby="pending-heading"]')!;

  async function type(id: string, value: string) {
    const element = input(id);
    element.value = value;
    element.dispatchEvent(new Event('input'));
    await o.harness.fixture.whenStable();
  }

  async function chooseRole(id: 'role-organizer' | 'role-admin') {
    const radio = input(id);
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
    await o.harness.fixture.whenStable();
  }

  async function toggleLeague(n: number) {
    league(n).click();
    await o.harness.fixture.whenStable();
  }

  async function submit() {
    submitButton().click();
    await o.flush();
  }

  async function fill() {
    await type('email', 'Jordan.Mills@Example.com ');
    await toggleLeague(4);
  }

  async function createInvite() {
    await fill();
    await submit();
    o.convex.calls[0].resolve({ inviteId: 'inv_new', token: TOKEN, expiresAt: NOW + 14 * DAY });
    await o.flush();
  }

  const heading = () => document.querySelector<HTMLElement>('#invite-link-heading');
  const linkBox = () => document.querySelector<HTMLTextAreaElement>('#invite-link')!;
  const copyButton = () =>
    [...document.querySelectorAll<HTMLButtonElement>('#invite button')].find((b) =>
      /Cop(y link|ied)/.test(b.textContent ?? ''),
    )!;
  const copyStatus = () => document.querySelector<HTMLElement>('#copy-status')!;
  const expectedLink = () => `${window.location.origin}/invites/accept#${TOKEN}`;

  it('carries the directive that keeps a mouse press from losing the click', async () => {
    await openFullForm();
    expect(submitButton().hasAttribute('appMousePressKeepsFocus')).toBe(true);
  });

  describe('the page (states 1 and 2)', () => {
    it('asks the staff, pending, and league lists with the organization id, only after the context says ready', async () => {
      await open();
      expectPageAndShellSubscriptions(o.convex, [
        [GET_ADMIN_CONTEXT, { slug: COASTAL.slug }],
        [LIST_MEMBERS, { organizationId: COASTAL.organizationId }],
        [LIST_PENDING, { organizationId: COASTAL.organizationId }],
        [LIST_LEAGUES, { organizationId: COASTAL.organizationId }],
        [LIST_TOURNAMENTS, { organizationId: COASTAL.organizationId }],
        [LIST_CAMPS, { organizationId: COASTAL.organizationId }],
        [LIST_TRAINING, { organizationId: COASTAL.organizationId }],
        [STAFF_COUNT, { organizationId: COASTAL.organizationId }],
        [PENDING_COUNT, { organizationId: COASTAL.organizationId }],
      ]);
    });

    it('has the organization, the h1, the sentence, and the title', async () => {
      await openFull();
      const main = document.querySelector('main')!;
      expect(text(main.querySelector('p.text-sm.font-medium'))).toBe('Coastal Bend Rec Club');
      expect(document.querySelectorAll('h1')).toHaveLength(1);
      expect(text(main.querySelector('h1'))).toBe('Staff');
      expect(text(main.querySelector('h1 + p'))).toBe(
        'Owners manage everything here. Admins manage all but Stripe, platform bills, owners, and admins. Managers run the leagues, seasons, tournaments, camps, and training programs you assign them. Coaches see the camps and training programs they coach, and are added on each program’s page.',
      );
      expect(TestBed.inject(Title).getTitle()).toBe('Staff | Coastal Bend Rec Club | Omni League');
      expectBar(page, 'Staff');
    });

    it('lists each member with name, "(you)", email, and role, a manager with their leagues', async () => {
      await openFull();
      expect(members().map((li) => text(li.querySelector('h3')))).toEqual([
        'Luis Herrera',
        'Maya Okafor (you)',
        'Priya Natarajan',
      ]);
      expect(members().map((li) => text(li.querySelector('p')))).toEqual([
        'luis.herrera@example.com',
        'maya.okafor@example.com',
        'priya.natarajan@example.com',
      ]);
      const badge = (li: HTMLElement) => text(li.querySelector('[data-slot="badge"]'));
      expect(members().map(badge)).toEqual(['Admin', 'Admin', 'Manager']);
      expect(text(members()[2].querySelectorAll('p')[1])).toBe(
        'Manager for Sunday Reverse Coed 4s, Thursday Night Coed 2s',
      );
      expectBadge(members()[0].querySelector('[data-slot="badge"]'), 'secondary', 'default');
      expect(text(members()[0].querySelector('[aria-hidden="true"]'))).toBe('LH');
    });

    it('lists each pending invite with email, role and leagues, and its expiry, and a Revoke button', async () => {
      await openFull();
      expect(pending().map((li) => text(li.querySelector('h3')))).toEqual([
        'dana.whitlock@example.com',
        'r.castillo@example.com',
      ]);
      const first = pending()[0];
      expect(text(first.querySelectorAll('p')[0])).toBe('Manager for Wednesday Coed Slow-Pitch');
      expect(text(first.querySelectorAll('p')[1])).toBe('Expires Oct 23, 2026');
      const revoke = first.querySelector<HTMLButtonElement>('button')!;
      expect(text(revoke)).toBe('Revoke the invite to dana.whitlock@example.com');
      expect(revoke.querySelector('.sr-only')?.textContent).toBe(
        ' the invite to dana.whitlock@example.com',
      );
      expect(tokens(revoke.className)).toEqual(tokens(DESTRUCTIVE_BUTTON));
      expect(revoke.getAttribute('type')).toBe('button');
      expect(first.querySelector('a')).toBeNull();
    });

    it('an invite only to coach names each program, linked to its coaches, and no Manager', async () => {
      const coaches = [
        { type: 'camp', name: 'Junior Camp', slug: 'junior-camp' },
        { type: 'training', name: 'Serving Clinic', slug: 'serving-clinic' },
      ];
      await open({ members: MEMBERS, pending: [{ ...PENDING[0], leagueNames: [], coaches }] });
      const [row] = pending();
      expect([...row.querySelectorAll('p')].map(text)).toEqual([
        'Coach · Junior Camp, Serving Clinic',
        'Expires Oct 23, 2026',
      ]);
      expect([...row.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual([
        '/app/organizations/coastal-bend-rec-club/camps/junior-camp#coaches',
        '/app/organizations/coastal-bend-rec-club/training/serving-clinic#coaches',
      ]);
      expect(row.querySelector('button')).not.toBeNull();
    });

    it('an invite to manage and to coach shows both', async () => {
      const coaches = [{ type: 'camp', name: 'Junior Camp', slug: 'junior-camp' }];
      await open({ members: MEMBERS, pending: [{ ...PENDING[0], coaches }] });
      expect([...pending()[0].querySelectorAll('p')].slice(0, 2).map(text)).toEqual([
        'Manager for Wednesday Coed Slow-Pitch',
        'Coach · Junior Camp',
      ]);
    });

    it('a member with nothing assigned says so, with no Manager badge', async () => {
      await open({ members: [{ ...MEMBERS[2], leagueNames: [] }] });
      const [row] = members();
      expect(row.querySelector('[data-slot="badge"]')).toBeNull();
      expect(text(row.querySelectorAll('p')[1])).toBe('Nothing assigned');
    });

    it('an admin invite reads "Admin"', async () => {
      await open({
        members: MEMBERS,
        pending: [{ ...PENDING[0], role: 'admin', leagueNames: [] }],
        leagues: LEAGUES,
      });
      expect(text(pending()[0].querySelectorAll('p')[0])).toBe('Admin');
    });

    it('tracks each member row by its membership, so members with no email keep their own rows', async () => {
      const first = { ...MEMBERS[0], membershipId: 'mem_gone_1', name: 'First Gone', email: '' };
      const second = { ...MEMBERS[1], membershipId: 'mem_gone_2', name: 'Second Gone', email: '' };
      await open({ members: [first, second] });
      const [firstRow, secondRow] = members();
      expect(members().map((li) => text(li.querySelector('h3')))).toEqual([
        'First Gone',
        'Second Gone (you)',
      ]);
      o.subscription(LIST_MEMBERS)!.emit([second, first]);
      await o.flush();
      expect(members()[0]).toBe(secondRow);
      expect(members()[1]).toBe(firstRow);
    });

    it('an invite whose expiry has passed stays listed as "Expired <date>", in words and an icon, with the hint and Revoke', async () => {
      await openFull();
      const expired = pending()[1];
      const line = expired.querySelectorAll('p')[1];
      expect(text(line)).toBe('Expired Oct 2, 2026');
      expect(line.classList.contains('text-destructive')).toBe(true);
      expect(line.querySelector('ng-icon')).not.toBeNull();
      expect(text(expired.querySelectorAll('p')[2])).toBe(
        'Revoke it to invite this address again.',
      );
      expect(expired.querySelector('button')).not.toBeNull();
      expect(text(pending()[0])).not.toContain('Expired');
    });

    it('treats the moment of expiry as expired', async () => {
      await open({
        members: MEMBERS,
        pending: [{ ...PENDING[0], expiresAt: NOW }],
        leagues: LEAGUES,
      });
      expect(text(pending()[0])).toContain('Expired Oct 11, 2026');
    });

    describe('while the page stays open', () => {
      const MINUTE = 60 * 1000;

      beforeEach(() => {
        timeoutsFaked = true;
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        vi.setSystemTime(NOW);
      });

      async function minutesPass(minutes: number) {
        await vi.advanceTimersByTimeAsync(minutes * MINUTE);
        await o.flush();
      }

      it('an invite that expires turns from "Expires <date>" to "Expired <date>" with the hint', async () => {
        await open({
          members: MEMBERS,
          pending: [{ ...PENDING[0], expiresAt: NOW + 5 * MINUTE }],
          leagues: LEAGUES,
        });
        expect(text(pending()[0])).toContain('Expires Oct 11, 2026');
        await minutesPass(4);
        expect(text(pending()[0])).toContain('Expires Oct 11, 2026');
        await minutesPass(1);
        expect(text(pending()[0])).toContain('Expired Oct 11, 2026');
        expect(text(pending()[0])).not.toContain('Expires');
        expect(text(pending()[0])).toContain('Revoke it to invite this address again.');
      });

      it('each invite turns at its own expiry', async () => {
        await open({
          members: MEMBERS,
          pending: [
            { ...PENDING[0], expiresAt: NOW + 2 * MINUTE },
            { ...PENDING[1], expiresAt: NOW + 4 * MINUTE },
          ],
          leagues: LEAGUES,
        });
        await minutesPass(2);
        expect(pending().map((li) => text(li)?.includes('Expired'))).toEqual([true, false]);
        await minutesPass(2);
        expect(pending().map((li) => text(li)?.includes('Expired'))).toEqual([true, true]);
      });

      it('an invite that expired before the list arrived reads as expired at once', async () => {
        await open({ members: MEMBERS });
        await minutesPass(10);
        o.subscription(LIST_PENDING)!.emit([{ ...PENDING[0], expiresAt: NOW + 5 * MINUTE }]);
        await o.flush();
        expect(text(pending()[0])).toContain('Expired');
      });
    });

    it('no pending invites (state 2): the empty state', async () => {
      await open({ members: MEMBERS, pending: [], leagues: LEAGUES });
      const section = pendingSection();
      expect(text(section.querySelector('p.font-medium'))).toBe('No pending invites');
      expect(text(section)).toContain(
        'Invites you create wait here until they’re accepted or revoked.',
      );
      expect(section.querySelector('ul')).toBeNull();
    });

    it('loading: every placeholder is drawn through the skeleton, each with its own radius', async () => {
      await open();
      expectSkeletonBoxes(document.querySelector('main')!, {
        'rounded-full': 3,
        'rounded-lg': 3,
        'rounded-md': 12,
      });
    });

    it('loading: placeholders and polite statuses', async () => {
      await open();
      const membersSection = document.querySelector('section[aria-labelledby="members-heading"]')!;
      expect(text(membersSection.querySelector('[role="status"]'))).toBe('Loading the staff.');
      expect(text(pendingSection().querySelector('[role="status"]'))).toBe(
        'Loading the pending invites.',
      );
      expect(membersSection.querySelector('ul')).toBeNull();
      expect(pendingSection().querySelector('ul')).toBeNull();
      expect(document.querySelector('form')).toBeNull();
    });

    it('a failed list shows the destructive alert, never the error message', async () => {
      await open({ leagues: LEAGUES });
      o.subscription(LIST_MEMBERS)!.fail(new Error('Server Error: secret'));
      o.subscription(LIST_PENDING)!.fail(new Error('Server Error: secret'));
      await o.flush();
      const alerts = [...document.querySelectorAll('[role="alert"]')].map((a) => text(a));
      expect(alerts).toEqual([
        'The staff could not be loaded. Check your connection and try again.',
        'The pending invites could not be loaded. Check your connection and try again.',
      ]);
      expect(document.body.textContent).not.toContain('secret');
    });

    it('lists an invite created elsewhere at once (the list is live)', async () => {
      await openFull();
      o.subscription(LIST_PENDING)!.emit([
        ...PENDING,
        { ...PENDING[0], inviteId: 'inv_x', email: 'x@example.com' },
      ]);
      await o.flush();
      expect(pending()).toHaveLength(3);
    });
  });

  describe('past 200 rows', () => {
    const MEMBERS_NOTE = (shown: number, total: number) =>
      `Showing the ${shown} added first, of ${total} members.`;
    const INVITES_NOTE = (shown: number, total: number) =>
      `Showing the first ${shown} of ${total} pending invites.`;
    const membersSection = () =>
      document.querySelector('section[aria-labelledby="members-heading"]')!;
    const manyMembers = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        ...MEMBERS[0],
        membershipId: `mem_${i}`,
        name: `Staff ${i}`,
        email: `staff-${i}@example.com`,
      }));
    const manyPending = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        ...PENDING[0],
        inviteId: `inv_${i}`,
        email: `invitee-${i}@example.com`,
      }));
    // The admin shell asks for the same staff count, so the name matches two subscriptions.
    const emitCount = (name: string, value: number) => {
      for (const sub of o.convex.activeSubscriptions) if (sub.name === name) sub.emit(value);
    };
    const failCount = (name: string) => {
      for (const sub of o.convex.activeSubscriptions)
        if (sub.name === name) sub.fail(new Error('Server Error: secret'));
    };
    const noteOf = (section: Element) => {
      const last = section.lastElementChild;
      return last?.tagName === 'P' && last.previousElementSibling?.tagName === 'UL'
        ? text(last)
        : undefined;
    };
    async function openWith(counts: { staff?: number; pending?: number }, lists = {}) {
      await open({ leagues: LEAGUES, ...lists });
      if (counts.staff !== undefined) emitCount(STAFF_COUNT, counts.staff);
      if (counts.pending !== undefined) emitCount(PENDING_COUNT, counts.pending);
      await o.flush();
    }

    it('ends the Members section with the cut and the total after the list', async () => {
      await openWith({ staff: 214 }, { members: manyMembers(200) });
      expect(members()).toHaveLength(200);
      expect(noteOf(membersSection())).toBe(MEMBERS_NOTE(200, 214));
    });

    it('ends the Pending invites section with the cut and the total after the list', async () => {
      await openWith({ pending: 201 }, { pending: manyPending(200) });
      expect(pending()).toHaveLength(200);
      expect(noteOf(pendingSection())).toBe(INVITES_NOTE(200, 201));
    });

    it('uses the rows shown, never a fixed 200', async () => {
      await openWith({ staff: 5, pending: 4 }, { members: MEMBERS, pending: PENDING });
      expect(noteOf(membersSection())).toBe(MEMBERS_NOTE(3, 5));
      expect(noteOf(pendingSection())).toBe(INVITES_NOTE(2, 4));
    });

    it('shows no note when a count equals its rows', async () => {
      await openWith({ staff: 3, pending: 2 }, { members: MEMBERS, pending: PENDING });
      expect(noteOf(membersSection())).toBeUndefined();
      expect(noteOf(pendingSection())).toBeUndefined();
      expect(document.body.textContent).not.toContain('Showing');
    });

    it('shows no note when a count is below its 200 rows', async () => {
      await openWith(
        { staff: 199, pending: 199 },
        { members: manyMembers(200), pending: manyPending(200) },
      );
      expect(document.body.textContent).not.toContain('Showing');
    });

    it('shows the empty state and no note for no invites with a count of 0', async () => {
      await openWith({ pending: 0 }, { pending: [] });
      expect(text(pendingSection())).toContain('No pending invites');
      expect(document.body.textContent).not.toContain('Showing');
    });

    it('shows the empty state and no note, never "first 0", for no invites with a count of 1', async () => {
      await openWith({ pending: 1 }, { pending: [] });
      expect(text(pendingSection())).toContain('No pending invites');
      expect(document.body.textContent).not.toContain('Showing');
      expect(document.body.textContent).not.toContain('first 0');
    });

    it('shows each list with no note and no error text while its count is loading', async () => {
      await openWith({}, { members: manyMembers(200), pending: manyPending(200) });
      expect(members()).toHaveLength(200);
      expect(pending()).toHaveLength(200);
      expect(document.body.textContent).not.toContain('Showing');
      expect(document.querySelectorAll('[role="alert"]')).toHaveLength(0);
    });

    it('shows each list with no note and no error text when its count failed', async () => {
      await openWith({}, { members: manyMembers(200), pending: manyPending(200) });
      failCount(STAFF_COUNT);
      failCount(PENDING_COUNT);
      await o.flush();
      expect(members()).toHaveLength(200);
      expect(pending()).toHaveLength(200);
      expect(document.body.textContent).not.toContain('Showing');
      expect(document.querySelectorAll('[role="alert"]')).toHaveLength(0);
      expect(document.body.textContent).not.toContain('secret');
    });

    it('leaves the lists loading and the failed-list alert as they were', async () => {
      await openWith({ staff: 214, pending: 201 });
      expect(text(membersSection())).toContain('Loading the staff.');
      expect(text(pendingSection())).toContain('Loading the pending invites.');
      expect(document.body.textContent).not.toContain('Showing');
      o.subscription(LIST_MEMBERS)!.fail(new Error('Server Error: secret'));
      o.subscription(LIST_PENDING)!.fail(new Error('Server Error: secret'));
      await o.flush();
      expect(document.body.textContent).not.toContain('Showing');
    });

    it('follows the count as it changes', async () => {
      await openWith({ pending: 201 }, { pending: manyPending(200) });
      expect(noteOf(pendingSection())).toBe(INVITES_NOTE(200, 201));
      emitCount(PENDING_COUNT, 200);
      await o.flush();
      expect(noteOf(pendingSection())).toBeUndefined();
      emitCount(PENDING_COUNT, 201);
      await o.flush();
      expect(noteOf(pendingSection())).toBe(INVITES_NOTE(200, 201));
    });

    it('follows the member count as it changes', async () => {
      await openWith({ staff: 214 }, { members: manyMembers(200) });
      emitCount(STAFF_COUNT, 200);
      await o.flush();
      expect(noteOf(membersSection())).toBeUndefined();
      emitCount(STAFF_COUNT, 201);
      await o.flush();
      expect(noteOf(membersSection())).toBe(MEMBERS_NOTE(200, 201));
    });
  });

  describe('the invite panel', () => {
    it('keeps the lists full width, with no form until Invite staff opens one', async () => {
      await openFull();
      expect(document.querySelector('form')).toBeNull();
      expect(page.querySelector('main [class*="lg:col-span-2"]')).toBeNull();
      expect(inviteButton().getAttribute('aria-haspopup')).toBe('dialog');
      expect(tokens(inviteButton().className)).toEqual(tokens(PRIMARY_BUTTON));
      await pressInvite();
      expect(text(panel().querySelector('h2'))).toBe('Invite staff');
      expect(document.activeElement).toBe(input('email'));
      expect(page.querySelector('form')).toBeNull();
    });

    it('closes on Close and returns focus to Invite staff', async () => {
      await openFullForm();
      closeButton().click();
      await o.flush();
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(inviteButton());
    });

    it('keeps the link to copy until Done, which closes the panel and returns focus', async () => {
      await openFullForm();
      await createInvite();
      expect(linkBox().value).toBe(expectedLink());
      [...panel().querySelectorAll('button')].find((button) => text(button) === 'Done')!.click();
      await o.flush();
      expect(panel()).toBeNull();
      expect(document.body.textContent).not.toContain(TOKEN);
      expect(document.activeElement).toBe(inviteButton());
    });

    it('stays open while the link is being created', async () => {
      await openFullForm();
      await fill();
      await submit();
      closeButton().click();
      await o.flush();
      expect(input('email').value).toBe('Jordan.Mills@Example.com');
    });

    describe('opened while the leagues are still loading', () => {
      const section = () =>
        panel().querySelector<HTMLElement>('app-staff-invite-panel > div[tabindex="-1"]')!;

      // jsdom has no scrollIntoView, which the jump calls on the target once it renders.
      const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
      beforeEach(() => {
        Element.prototype.scrollIntoView = vi.fn();
        // jsdom has no layout, and the dialog drops the tabindex of an element with no box.
        vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([
          {},
        ] as unknown as DOMRectList);
      });
      afterEach(() => {
        if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original);
        else delete (Element.prototype as Partial<Element>).scrollIntoView;
      });

      async function openLoading() {
        await openForm({ members: MEMBERS, pending: PENDING });
        expect(document.querySelector('#invite form')).toBeNull();
        expect(text(panel().querySelector('[role="status"]'))).toBe('Loading the leagues.');
        expect(document.activeElement).toBe(section());
      }

      async function leaguesArrive() {
        o.subscription(LIST_LEAGUES)!.emit(LEAGUES);
        await o.flush();
        expect(input('email')).not.toBeNull();
      }

      it('focuses Email as soon as the form appears, and keeps it when the leagues change', async () => {
        await openLoading();
        await leaguesArrive();
        expect(document.activeElement).toBe(input('email'));
        await type('email', 'jordan@example.com');
        o.subscription(LIST_LEAGUES)!.emit([...LEAGUES]);
        await o.flush();
        expect(document.activeElement).toBe(input('email'));
        expect(input('email').value).toBe('jordan@example.com');
      });

      it('the leagues fail: the alert takes focus, and the form that replaces it gives focus to the section', async () => {
        await openLoading();
        o.subscription(LIST_LEAGUES)!.fail(new Error('Server Error: secret'));
        await o.flush();
        const alert = document.querySelector<HTMLElement>('#invite [role="alert"]')!;
        expect(text(alert)).toBe(
          'The leagues could not be loaded. Check your connection and try again.',
        );
        expect(document.activeElement).toBe(alert);
        await leaguesArrive();
        expect(document.activeElement).toBe(section());
      });

      it('a later choice keeps focus where the user put it', async () => {
        await openLoading();
        closeButton().focus();
        await leaguesArrive();
        expect(document.activeElement).toBe(closeButton());
      });

      it('a scroll keeps the form from taking focus', async () => {
        await openLoading();
        panel().dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
        await leaguesArrive();
        expect(document.activeElement).toBe(section());
      });
    });
  });

  describe('cards', () => {
    it('draws the members and pending panels as bare helm cards', async () => {
      await openFull();
      expectBareCards(page.querySelector('main')!, ['overflow-hidden', 'overflow-hidden']);
    });
  });

  describe('the form (states 1, 3, and 4)', () => {
    it('is a labelled section and form with the mockup attributes', async () => {
      await openFullForm();
      const section = document.querySelector('#invite')!;
      expect(section.tagName).toBe('SECTION');
      expect(section.getAttribute('aria-labelledby')).toBe('invite-heading');
      expect(text(section.querySelector('#invite-heading'))).toBe('Invite staff');
      expect(form().getAttribute('aria-labelledby')).toBe('invite-heading');
      expect(form().getAttribute('aria-describedby')).toBe('invite-note');
      expect(form().hasAttribute('novalidate')).toBe(true);
      expect(text(document.querySelector('#invite-note'))).toBe(
        'Omni League doesn’t email invites yet. You’ll get a link to send them yourself.',
      );
      expect(text(submitButton())).toBe('Create invite link');
      expect(tokens(submitButton().className).filter((c) => c !== 'w-full')).toEqual(
        tokens(PRIMARY_BUTTON),
      );
    });

    it('Email: type=email, autocomplete off, no spellcheck or capitalization, with its description', async () => {
      await openFullForm();
      const email = input('email');
      expect(text(document.querySelector('label[for="email"]'))).toBe('Email');
      expect(email.type).toBe('email');
      expect(email.getAttribute('autocomplete')).toBe('off');
      expect(email.getAttribute('spellcheck')).toBe('false');
      expect(email.getAttribute('autocapitalize')).toBe('none');
      expect(email.required).toBe(true);
      expect(email.getAttribute('aria-describedby')).toBe('email-description');
      expect(text(document.querySelector('#email-description'))).toBe(
        'Only an account with this email address can accept the invite.',
      );
    });

    it('Role: a fieldset with Manager chosen first, each radio with its description', async () => {
      await openFullForm();
      const role = document.querySelector('fieldset#role')!;
      expect(text(role.querySelector('legend'))).toBe('Role');
      expect(input('role-organizer').checked).toBe(true);
      expect(input('role-admin').checked).toBe(false);
      expect(input('role-organizer').getAttribute('name')).toBe('role');
      expect(text(document.querySelector('label[for="role-organizer"]'))).toBe('Manager');
      expect(text(document.querySelector('#role-organizer-description'))).toBe(
        'Runs only the leagues and seasons you choose.',
      );
      expect(text(document.querySelector('label[for="role-admin"]'))).toBe('Admin');
      expect(text(document.querySelector('#role-admin-description'))).toBe(
        'Manages everything in Coastal Bend Rec Club but Stripe, platform bills, owners, and admins.',
      );
      expect(text(document.querySelector('label[for="role-owner"]'))).toBe('Owner');
      expect(input('role-owner').checked).toBe(false);
      expect(text(document.querySelector('#role-owner-description'))).toBe(
        'Manages everything in Coastal Bend Rec Club, including Stripe, platform bills, owners, and admins.',
      );
      expect(input('role-organizer').getAttribute('aria-describedby')).toBe(
        'role-organizer-description',
      );
    });

    it('Role: one radiogroup named by its legend, with a brn-radio per option holding one native radio', async () => {
      await openFullForm();
      const role = document.querySelector('fieldset#role')!;
      const groups = role.querySelectorAll('[role="radiogroup"]');
      expect(groups).toHaveLength(1);
      const legend = role.querySelector('legend')!;
      expect(legend.id).not.toBe('');
      expect(groups[0].getAttribute('aria-labelledby')).toBe(legend.id);
      expect(groups[0].hasAttribute('aria-invalid')).toBe(false);
      const radios = [...groups[0].querySelectorAll('brn-radio')];
      expect(radios.map((radio) => radio.id)).toEqual([
        'role-organizer-radio',
        'role-admin-radio',
        'role-owner-radio',
      ]);
      expect(radios.map((radio) => radio.querySelectorAll('input[type="radio"]').length)).toEqual([
        1, 1, 1,
      ]);
      expect(radios.map((radio) => radio.querySelector('input')!.id)).toEqual([
        'role-organizer',
        'role-admin',
        'role-owner',
      ]);
    });

    it('Role: the unavailable Manager is disabled in its radio, and Admin is not', async () => {
      await openForm({ members: MEMBERS, pending: PENDING, leagues: [] });
      expect(document.querySelector('#role-organizer-radio')!.getAttribute('data-disabled')).toBe(
        'true',
      );
      expect(document.querySelector('#role-admin-radio')!.getAttribute('data-disabled')).toBe(
        'false',
      );
    });

    it('Leagues: a fieldset listing every league, drafts included, in list order', async () => {
      await openFullForm();
      const group = document.querySelector('fieldset#leagues')!;
      expect(text(group.querySelector('legend'))).toBe('Leagues');
      expect(text(group.querySelector('#leagues-description'))).toBe('Choose one or more.');
      const labels = [...group.querySelectorAll('label')].map((l) => text(l));
      expect(labels).toEqual(LEAGUES.map((l) => l.name));
      expect(league(1).getAttribute('role')).toBe('checkbox');
      expect(league(1).getAttribute('aria-checked')).toBe('false');
    });

    it('choosing Admin removes the Leagues group, and Manager brings it back with the earlier choices (state 3)', async () => {
      await openFullForm();
      await toggleLeague(2);
      await toggleLeague(4);
      await chooseRole('role-admin');
      expect(document.querySelector('fieldset#leagues')).toBeNull();
      expect(input('role-admin').checked).toBe(true);
      await chooseRole('role-organizer');
      expect(document.querySelector('fieldset#leagues')).not.toBeNull();
      expect(league(1).getAttribute('aria-checked')).toBe('false');
      expect(league(2).getAttribute('aria-checked')).toBe('true');
      expect(league(3).getAttribute('aria-checked')).toBe('false');
      expect(league(4).getAttribute('aria-checked')).toBe('true');
    });

    it('no leagues: Manager is unavailable with the message under the Role group, and Admin is chosen', async () => {
      await openForm({ members: MEMBERS, pending: PENDING, leagues: [] });
      const role = document.querySelector('fieldset#role')!;
      expect(input('role-organizer').disabled).toBe(true);
      expect(input('role-organizer').checked).toBe(false);
      expect(input('role-admin').checked).toBe(true);
      expect(input('role-admin').disabled).toBe(false);
      const message = role.querySelector('#role-unavailable')!;
      expect(text(message)).toBe('Create a league or program first to invite a manager.');
      expect(input('role-organizer').getAttribute('aria-describedby')).toBe(
        'role-organizer-description role-unavailable',
      );
      expect(document.querySelector('fieldset#leagues')).toBeNull();
    });

    it('no leagues: an admin can still be invited, with no leagues', async () => {
      await openForm({ members: MEMBERS, pending: PENDING, leagues: [] });
      await type('email', 'boss@example.com');
      await submit();
      expect(calls()).toEqual([
        [
          CREATE,
          {
            organizationId: COASTAL.organizationId,
            email: 'boss@example.com',
            role: 'admin',
            leagueIds: [],
          },
        ],
      ]);
    });

    it('a failed league list shows the destructive alert in place of the form', async () => {
      await openForm({ members: MEMBERS, pending: PENDING });
      o.subscription(LIST_LEAGUES)!.fail(new Error('Server Error: secret'));
      await o.flush();
      expect(text(document.querySelector('#invite [role="alert"]'))).toBe(
        'The leagues could not be loaded. Check your connection and try again.',
      );
      expect(document.querySelector('#invite form')).toBeNull();
    });
  });

  describe('the field markup the helm directives draw', () => {
    const horizontal = (invalid = false) => ({
      ...fieldShape(false, 'horizontal'),
      attributes: {
        ...fieldShape(false, 'horizontal').attributes,
        ...(invalid ? { 'data-matches-spartan-invalid': 'true' } : {}),
      },
    });

    const radio = (id: string, labelClasses = ''): FormShape[] => [
      horizontal(),
      shapeOf('field-content'),
      shapeOf('field-label', { for: id }, labelClasses),
      shapeOf('field-description', { id: `${id}-description` }),
    ];

    const shapes = (errors: { email?: boolean; leagues?: boolean }, leagueCount = 4) => [
      shapeOf('field-group', {}, STICKY_FOOTER_CLEARANCE),
      fieldShape(!!errors.email),
      shapeOf('field-label', { for: 'email' }),
      inputShape(
        'email',
        {
          type: 'email',
          autocomplete: 'off',
          'aria-describedby': errors.email ? 'email-description email-error' : 'email-description',
        },
        !!errors.email,
      ),
      shapeOf('field-description', { id: 'email-description' }),
      ...(errors.email ? [shapeOf('field-error', { id: 'email-error' })] : []),
      shapeOf('field-set', { id: 'role' }),
      shapeOf('field-legend', { id: 'role-legend', 'data-variant': 'label' }),
      ...radio('role-organizer'),
      ...radio('role-admin'),
      ...radio('role-owner'),
      shapeOf('field-set', {
        id: 'leagues',
        'aria-describedby': errors.leagues
          ? 'leagues-description leagues-error'
          : 'leagues-description',
        ...(errors.leagues ? { 'data-invalid': 'true' } : {}),
      }),
      shapeOf(
        'field-legend',
        { 'data-variant': 'label' },
        errors.leagues ? 'text-destructive' : '',
      ),
      shapeOf('field-description', { id: 'leagues-description' }, '-mt-1.5'),
      ...Array.from({ length: leagueCount }, (_, i) => [
        horizontal(!!errors.leagues),
        shapeOf('field-content'),
        shapeOf('field-label', { for: `league-${i + 1}` }),
      ]).flat(),
      ...(errors.leagues ? [shapeOf('field-error', { id: 'leagues-error' })] : []),
    ];

    it('draws the same elements, class sets, and attributes when valid', async () => {
      await openFullForm();
      expect(formShapes(form())).toEqual(shapes({}));
    });

    it('marks Email and Leagues invalid and ties each error to its field after an empty submit', async () => {
      await openFullForm();
      await submit();
      expect(formShapes(form())).toEqual(shapes({ email: true, leagues: true }));
    });

    it('marks only Email when the server says the account is already staff', async () => {
      await openFullForm();
      await fill();
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'email',
          code: 'alreadyMember',
          message: INVITE_MESSAGES.alreadyMember('jordan.mills@example.com'),
        }),
      );
      await o.flush();
      expect(formShapes(form())).toEqual(shapes({ email: true }));
    });

    it('dims the Manager label while no league exists, and shows why', async () => {
      await openForm({ members: MEMBERS, pending: PENDING, leagues: [] });
      expect(formShapes(form()).slice(5)).toEqual([
        shapeOf('field-set', { id: 'role' }),
        shapeOf('field-legend', { id: 'role-legend', 'data-variant': 'label' }),
        ...radio('role-organizer', 'opacity-50'),
        ...radio('role-admin'),
        ...radio('role-owner'),
        shapeOf('field-description', { id: 'role-unavailable' }),
      ]);
    });

    it('draws the invite link with a vertical field, the helm label, and the textarea', async () => {
      await openFullForm();
      await createInvite();
      const link = document.querySelector('#invite')!;
      expect(formShapes(link)).toEqual([
        shapeOf('field', { 'data-orientation': 'vertical' }, 'mt-5'),
        shapeOf('field-label', { for: 'invite-link' }),
        shapeOf(
          'textarea',
          { id: 'invite-link', readonly: '', 'aria-describedby': 'copy-status' },
          'resize-none font-mono break-all',
        ),
      ]);
      expect(linkBox().getAttribute('spellcheck')).toBe('false');
    });
  });

  describe('validation (state 5)', () => {
    it('an empty email shows "Enter their email address." on Email, focuses it, and sends nothing', async () => {
      await openFullForm();
      await submit();
      expect(error('email')).toBe('Enter their email address.');
      expect(document.activeElement).toBe(input('email'));
      expect(input('email').getAttribute('aria-invalid')).toBe('true');
      expect(input('email').getAttribute('aria-describedby')).toBe('email-description email-error');
      expect(document.querySelector('#email-error')!.getAttribute('role')).toBe('alert');
      expect(calls()).toEqual([]);
    });

    it('a malformed email shows the format message', async () => {
      await openFullForm();
      for (const bad of ['dana', 'dana@', '@example.com', 'a b@example.com']) {
        await type('email', bad);
        await submit();
        expect(error('email'), bad).toBe('Enter an email address like name@example.com.');
        expect(document.activeElement).toBe(input('email'));
      }
      expect(calls()).toEqual([]);
    });

    it('a manager with no league shows "Choose at least one league or season." and focuses the first league when Email is valid', async () => {
      await openFullForm();
      await type('email', 'dana@example.com');
      await submit();
      expect(error('leagues')).toBe('Choose at least one league or season.');
      expect(document.activeElement).toBe(league(1));
      expect(error('email')).toBeNull();
      expect(calls()).toEqual([]);
    });

    it('with Email also invalid, focus goes to Email and both errors show', async () => {
      await openFullForm();
      await submit();
      expect(error('email')).toBe('Enter their email address.');
      expect(error('leagues')).toBe('Choose at least one league or season.');
      expect(document.activeElement).toBe(input('email'));
    });

    it('Admin needs no league', async () => {
      await openFullForm();
      await chooseRole('role-admin');
      await type('email', 'dana@example.com');
      await submit();
      expect(error('leagues')).toBeNull();
      expect(calls()).toHaveLength(1);
    });

    it('an error clears once its field is valid', async () => {
      await openFullForm();
      await submit();
      await type('email', 'fine@example.com');
      expect(error('email')).toBeNull();
      await toggleLeague(1);
      expect(error('leagues')).toBeNull();
      await toggleLeague(1);
      expect(error('leagues')).toBeNull();
    });
  });

  describe('checking a field when the user leaves it', () => {
    async function leave(id: string) {
      input(id).dispatchEvent(new Event('blur'));
      await o.harness.fixture.whenStable();
    }

    async function leaveLeagues(n: number, to: HTMLElement | null) {
      league(n).dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: to }));
      await o.harness.fixture.whenStable();
    }

    it('shows the error with aria-invalid and aria-describedby once a changed Email is left', async () => {
      await openFullForm();
      await type('email', 'dana');
      await leave('email');
      expect(error('email')).toBe('Enter an email address like name@example.com.');
      expect(input('email').getAttribute('aria-invalid')).toBe('true');
      expect(input('email').getAttribute('aria-describedby')).toBe('email-description email-error');
    });

    it('shows nothing while the user types an invalid partial value', async () => {
      await openFullForm();
      await type('email', 'dana');
      expect(error('email')).toBeNull();
      expect(input('email').hasAttribute('aria-invalid')).toBe(false);
    });

    it('shows nothing when focus passes through a field that was never changed; a submit still shows it', async () => {
      await openFullForm();
      await leave('email');
      await leaveLeagues(1, null);
      expect(error('email')).toBeNull();
      expect(error('leagues')).toBeNull();
      await submit();
      expect(error('email')).toBe('Enter their email address.');
      expect(error('leagues')).toBe('Choose at least one league or season.');
    });

    it('clears the error on the keystroke that makes the value valid', async () => {
      await openFullForm();
      await type('email', 'dana');
      await leave('email');
      await type('email', 'dana@example.com');
      expect(error('email')).toBeNull();
      expect(input('email').hasAttribute('aria-invalid')).toBe(false);
    });

    it('checks the leagues when focus leaves the group after a change, not while it moves within', async () => {
      await openFullForm();
      await toggleLeague(1);
      await toggleLeague(1);
      await leaveLeagues(1, league(2));
      expect(error('leagues')).toBeNull();
      await leaveLeagues(2, null);
      expect(error('leagues')).toBe('Choose at least one league or season.');
      await toggleLeague(3);
      expect(error('leagues')).toBeNull();
    });

    it('"Invite someone else" returns a form that shows nothing as focus passes through', async () => {
      await openFullForm();
      await createInvite();
      const another = [...document.querySelectorAll<HTMLButtonElement>('#invite button')].find(
        (b) => b.textContent?.includes('Invite someone else'),
      );
      another!.click();
      await o.flush();
      await leave('email');
      await leaveLeagues(1, null);
      expect(error('email')).toBeNull();
      expect(error('leagues')).toBeNull();
    });
  });

  describe('tournaments', () => {
    const tournament = (n: number) =>
      document.querySelector<HTMLButtonElement>(`#tournament-${n}`)!;
    const openWithTournaments = (tournaments: unknown[] = TOURNAMENTS) =>
      openForm({ members: MEMBERS, pending: PENDING, leagues: LEAGUES, tournaments });
    const labels = (group: Element) => [...group.querySelectorAll('label')].map((l) => text(l));

    it('names tournaments in the role description and the picker, the leagues first', async () => {
      await openWithTournaments();
      expect(text(document.querySelector('#role-organizer-description'))).toBe(
        'Runs only the leagues, seasons, and tournaments you choose.',
      );
      const leagues = document.querySelector('fieldset#leagues')!;
      const tournaments = document.querySelector('fieldset#tournaments')!;
      expect(text(leagues.querySelector('legend'))).toBe('Leagues');
      expect(text(tournaments.querySelector('legend'))).toBe('Tournaments');
      expect(labels(tournaments)).toEqual(TOURNAMENTS.map((t) => t.name));
      expect(
        leagues.compareDocumentPosition(tournaments) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(text(leagues.querySelector('#leagues-description'))).toBe(
        'Choose one or more leagues, seasons, or tournaments.',
      );
      expect(tournaments.querySelector('#leagues-description')).toBeNull();
      expect(tournament(1).getAttribute('role')).toBe('checkbox');
      expect(tournament(1).getAttribute('aria-checked')).toBe('false');
    });

    it('draws no Tournaments group, and keeps the league wording, when the organization has none', async () => {
      await openWithTournaments([]);
      expect(document.querySelector('fieldset#tournaments')).toBeNull();
      expect(text(document.querySelector('#role-organizer-description'))).toBe(
        'Runs only the leagues and seasons you choose.',
      );
      expect(text(document.querySelector('#leagues-description'))).toBe('Choose one or more.');
    });

    it('draws the Tournaments group alone, with the Manager role available, when there is no league', async () => {
      await openForm({ members: MEMBERS, pending: PENDING, leagues: [], tournaments: TOURNAMENTS });
      expect(document.querySelector('fieldset#leagues')).toBeNull();
      expect(document.querySelector('fieldset#tournaments')).not.toBeNull();
      expect(input('role-organizer').disabled).toBe(false);
      expect(input('role-organizer').checked).toBe(true);
      expect(document.querySelector('#role-unavailable')).toBeNull();
      expect(text(document.querySelector('#role-organizer-description'))).toBe(
        'Runs only the tournaments you choose.',
      );
      expect(text(document.querySelector('#leagues-description'))).toBe('Choose one or more.');
    });

    it('lists the tournaments in name order, whatever order the server sends', async () => {
      await openWithTournaments([TOURNAMENTS[1], TOURNAMENTS[0]]);
      expect(labels(document.querySelector('fieldset#tournaments')!)).toEqual(
        TOURNAMENTS.map((t) => t.name),
      );
    });

    it('with neither a league nor a tournament, says to create one first', async () => {
      await openForm({ members: MEMBERS, pending: PENDING, leagues: [], tournaments: [] });
      expect(text(document.querySelector('#role-unavailable'))).toBe(
        'Create a league or program first to invite a manager.',
      );
    });

    it('waits for the tournaments before it draws the form, so nothing moves when they arrive', async () => {
      await openForm({
        members: MEMBERS,
        pending: PENDING,
        leagues: LEAGUES,
        tournaments: 'pending',
      });
      expect(document.querySelector('#invite form')).toBeNull();
      expect(text(document.querySelector('#invite [role="status"]'))).toBe('Loading the leagues.');
      o.subscription(LIST_TOURNAMENTS)!.emit(TOURNAMENTS);
      await o.flush();
      expect(document.querySelector('#invite form')).not.toBeNull();
    });

    it('a failed tournament list shows its own alert in place of the form', async () => {
      await openForm({
        members: MEMBERS,
        pending: PENDING,
        leagues: LEAGUES,
        tournaments: 'pending',
      });
      o.subscription(LIST_TOURNAMENTS)!.fail(new Error('Server Error: secret'));
      await o.flush();
      expect(text(document.querySelector('#invite [role="alert"]'))).toBe(
        'The tournaments could not be loaded. Check your connection and try again.',
      );
      expect(document.querySelector('#email')).toBeNull();
    });

    it('sends the chosen tournaments as programIds with the chosen leagues, in list order', async () => {
      await openWithTournaments();
      await type('email', 'jordan@example.com');
      await toggleLeague(2);
      document.querySelector<HTMLButtonElement>('#tournament-2')!.click();
      tournament(1).click();
      await o.harness.fixture.whenStable();
      await submit();
      expect(calls()).toEqual([
        [
          CREATE,
          {
            organizationId: COASTAL.organizationId,
            email: 'jordan@example.com',
            role: 'assigned',
            leagueIds: ['lg_4s'],
            programIds: ['pg_gulf', 'pg_winter'],
          },
        ],
      ]);
    });

    it('a tournament alone is a valid choice, and sends no league', async () => {
      await openWithTournaments();
      await type('email', 'jordan@example.com');
      tournament(1).click();
      await o.harness.fixture.whenStable();
      await submit();
      expect(calls()[0][1]).toMatchObject({ leagueIds: [], programIds: ['pg_gulf'] });
    });

    it('a season alone is a valid choice, and sends no league', async () => {
      await openWithTournaments();
      await type('email', 'jordan@example.com');
      document.querySelector<HTMLButtonElement>('#invite button[aria-expanded]')!.click();
      await o.flush();
      o.subscription('seasons:listForOrganizer')!.emit([
        { seasonId: 'se_fall', name: 'Fall 2027' },
      ]);
      await o.flush();
      document.querySelector<HTMLButtonElement>('#league-1-season-1')!.click();
      await o.flush();
      await submit();
      expect(calls()[0][1]).toMatchObject({
        role: 'assigned',
        leagueIds: [],
        seasonIds: ['se_fall'],
        programIds: [],
      });
    });

    it('sends programIds only when the organization has tournaments', async () => {
      await openWithTournaments([]);
      await type('email', 'jordan@example.com');
      await toggleLeague(1);
      await submit();
      expect('programIds' in (calls()[0][1] as object)).toBe(false);
    });

    it('an admin invite sends no tournaments, whatever was checked before', async () => {
      await openWithTournaments();
      tournament(1).click();
      await chooseRole('role-admin');
      await type('email', 'boss@example.com');
      await submit();
      expect(calls()[0][1]).toEqual({
        organizationId: COASTAL.organizationId,
        email: 'boss@example.com',
        role: 'admin',
        leagueIds: [],
      });
    });

    it('with nothing chosen, says to choose a league or tournament, under the last group, and focuses the first box', async () => {
      await openWithTournaments();
      await type('email', 'dana@example.com');
      await submit();
      expect(error('leagues')).toBe('Choose at least one league, season, or tournament.');
      expect(document.querySelector('fieldset#tournaments #leagues-error')).not.toBeNull();
      for (const group of ['leagues', 'tournaments']) {
        const fieldset = document.querySelector(`fieldset#${group}`)!;
        expect(fieldset.getAttribute('aria-describedby')).toContain('leagues-error');
        expect(fieldset.getAttribute('data-invalid')).toBe('true');
      }
      expect(document.activeElement).toBe(league(1));
      expect(calls()).toEqual([]);
    });

    it('with nothing chosen and only tournaments to choose from, focuses the first tournament', async () => {
      await openForm({ members: MEMBERS, pending: PENDING, leagues: [], tournaments: TOURNAMENTS });
      await type('email', 'dana@example.com');
      await submit();
      expect(error('leagues')).toBe('Choose at least one league, season, or tournament.');
      expect(document.activeElement).toBe(tournament(1));
    });

    it('checks the pair of groups when focus leaves them, not while it moves from one to the other', async () => {
      await openWithTournaments();
      tournament(1).click();
      tournament(1).click();
      await o.harness.fixture.whenStable();
      tournament(1).dispatchEvent(
        new FocusEvent('focusout', { bubbles: true, relatedTarget: league(1) }),
      );
      await o.harness.fixture.whenStable();
      expect(error('leagues')).toBeNull();
      league(1).dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
      await o.harness.fixture.whenStable();
      expect(error('leagues')).toBe('Choose at least one league, season, or tournament.');
      tournament(2).click();
      await o.harness.fixture.whenStable();
      expect(error('leagues')).toBeNull();
    });

    it('"Invite someone else" returns the form with no tournament chosen', async () => {
      await openWithTournaments();
      await type('email', 'jordan@example.com');
      tournament(1).click();
      await o.harness.fixture.whenStable();
      await submit();
      o.convex.calls[0].resolve({ inviteId: 'inv_new', token: TOKEN, expiresAt: NOW + 14 * DAY });
      await o.flush();
      [...document.querySelectorAll<HTMLButtonElement>('#invite button')]
        .find((b) => b.textContent?.includes('Invite someone else'))!
        .click();
      await o.flush();
      expect(tournament(1).getAttribute('aria-checked')).toBe('false');
    });

    it('names a member’s and a pending invite’s tournaments after their leagues and seasons', async () => {
      await openForm({
        members: [
          ...MEMBERS,
          {
            membershipId: 'mem_4',
            name: 'Tomas Rivera',
            email: 'tomas@example.com',
            role: 'assigned',
            leagueNames: [],
            tournamentNames: ['Gulf Coast Beach Open'],
            isYou: false,
          },
        ],
        pending: [
          {
            ...PENDING[0],
            leagueNames: ['Wednesday Coed Slow-Pitch'],
            tournamentNames: ['Winter Doubles Classic'],
          },
          {
            ...PENDING[1],
            leagueNames: [],
            seasons: [{ name: 'Fall 2027', leagueName: 'Coed 7v7 Rec' }],
            tournamentNames: ['Gulf Coast Beach Open'],
          },
        ],
        leagues: LEAGUES,
      });
      expect(text(members()[3].querySelectorAll('p')[1])).toBe('Manager for Gulf Coast Beach Open');
      expect(text(pending()[0].querySelectorAll('p')[0])).toBe(
        'Manager for Wednesday Coed Slow-Pitch, Winter Doubles Classic',
      );
      expect(text(pending()[1].querySelectorAll('p')[0])).toBe(
        'Manager for Fall 2027 · Coed 7v7 Rec, Gulf Coast Beach Open',
      );
    });
  });

  describe('camps', () => {
    const camp = (n: number) => document.querySelector<HTMLButtonElement>(`#camp-${n}`)!;
    const openWithCamps = (camps: unknown[] = CAMPS, tournaments: unknown[] = []) =>
      openForm({ members: MEMBERS, pending: PENDING, leagues: LEAGUES, tournaments, camps });
    const labels = (group: Element) => [...group.querySelectorAll('label')].map((l) => text(l));

    it('lists the camps under their own heading in name order, after the leagues and the tournaments', async () => {
      await openWithCamps(CAMPS, TOURNAMENTS);
      const camps = document.querySelector('fieldset#camps')!;
      expect(text(camps.querySelector('legend'))).toBe('Camps');
      expect(labels(camps)).toEqual(['Fall Break Camp', 'Junior Beach Volleyball Camp']);
      expect(
        document.querySelector('fieldset#tournaments')!.compareDocumentPosition(camps) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(text(document.querySelector('#role-organizer-description'))).toBe(
        'Runs only the leagues, seasons, tournaments, and camps you choose.',
      );
      expect(text(document.querySelector('#leagues-description'))).toBe(
        'Choose one or more leagues, seasons, tournaments, or camps.',
      );
      expect(camps.querySelector('#leagues-description')).toBeNull();
      expect(camp(1).getAttribute('role')).toBe('checkbox');
      expect(camp(1).getAttribute('aria-checked')).toBe('false');
    });

    it('draws no Camps group, and keeps the earlier wording, when the organization has none', async () => {
      await openWithCamps([], TOURNAMENTS);
      expect(document.querySelector('fieldset#camps')).toBeNull();
      expect(text(document.querySelector('#role-organizer-description'))).toBe(
        'Runs only the leagues, seasons, and tournaments you choose.',
      );
    });

    it('draws the Camps group alone, with the Manager role available, when there is no league', async () => {
      await openForm({ members: MEMBERS, pending: PENDING, leagues: [], camps: CAMPS });
      expect(document.querySelector('fieldset#leagues')).toBeNull();
      expect(input('role-organizer').disabled).toBe(false);
      expect(input('role-organizer').checked).toBe(true);
      expect(document.querySelector('#role-unavailable')).toBeNull();
      expect(text(document.querySelector('#role-organizer-description'))).toBe(
        'Runs only the camps you choose.',
      );
    });

    it('waits for the camps before it draws the form, so nothing moves when they arrive', async () => {
      await openForm({ members: MEMBERS, pending: PENDING, leagues: LEAGUES, camps: 'pending' });
      expect(document.querySelector('#invite form')).toBeNull();
      expect(text(document.querySelector('#invite [role="status"]'))).toBe('Loading the leagues.');
      o.subscription(LIST_CAMPS)!.emit(CAMPS);
      await o.flush();
      expect(document.querySelector('#invite form')).not.toBeNull();
    });

    it('a failed camp list shows its own alert in place of the form', async () => {
      await openForm({ members: MEMBERS, pending: PENDING, leagues: LEAGUES, camps: 'pending' });
      o.subscription(LIST_CAMPS)!.fail(new Error('Server Error: secret'));
      await o.flush();
      expect(text(document.querySelector('#invite [role="alert"]'))).toBe(
        'The camps could not be loaded. Check your connection and try again.',
      );
      expect(document.querySelector('#email')).toBeNull();
    });

    it('sends the chosen tournaments and camps together as programIds, tournaments first, each in list order', async () => {
      await openWithCamps(CAMPS, TOURNAMENTS);
      await type('email', 'jordan@example.com');
      camp(2).click();
      camp(1).click();
      document.querySelector<HTMLButtonElement>('#tournament-1')!.click();
      await o.harness.fixture.whenStable();
      await submit();
      expect(calls()).toEqual([
        [
          CREATE,
          {
            organizationId: COASTAL.organizationId,
            email: 'jordan@example.com',
            role: 'assigned',
            leagueIds: [],
            programIds: ['pg_gulf', 'pg_fall', 'pg_junior'],
          },
        ],
      ]);
    });

    it('a camp alone is a valid choice, and sends no league', async () => {
      await openWithCamps();
      await type('email', 'jordan@example.com');
      camp(1).click();
      await o.harness.fixture.whenStable();
      await submit();
      expect(calls()[0][1]).toMatchObject({ leagueIds: [], programIds: ['pg_fall'] });
    });

    it('sends programIds only when the organization has tournaments or camps', async () => {
      await openWithCamps([]);
      await type('email', 'jordan@example.com');
      await toggleLeague(1);
      await submit();
      expect('programIds' in (calls()[0][1] as object)).toBe(false);
    });

    it('an admin invite sends no camps, whatever was checked before', async () => {
      await openWithCamps();
      camp(1).click();
      await chooseRole('role-admin');
      await type('email', 'boss@example.com');
      await submit();
      expect(calls()[0][1]).toEqual({
        organizationId: COASTAL.organizationId,
        email: 'boss@example.com',
        role: 'admin',
        leagueIds: [],
      });
    });

    it('with nothing chosen, names the leagues and camps on offer, under the last group', async () => {
      await openWithCamps();
      await type('email', 'dana@example.com');
      await submit();
      expect(error('leagues')).toBe('Choose at least one league, season, or camp.');
      expect(document.querySelector('fieldset#camps #leagues-error')).not.toBeNull();
      expect(document.activeElement).toBe(league(1));
      expect(calls()).toEqual([]);
    });

    it('with nothing chosen and every kind on offer, names all three', async () => {
      await openWithCamps(CAMPS, TOURNAMENTS);
      await type('email', 'dana@example.com');
      await submit();
      expect(error('leagues')).toBe('Choose at least one league, season, tournament, or camp.');
    });

    it('"Invite someone else" returns the form with no camp chosen', async () => {
      await openWithCamps();
      await type('email', 'jordan@example.com');
      camp(1).click();
      await o.harness.fixture.whenStable();
      await submit();
      o.convex.calls[0].resolve({ inviteId: 'inv_new', token: TOKEN, expiresAt: NOW + 14 * DAY });
      await o.flush();
      [...document.querySelectorAll<HTMLButtonElement>('#invite button')]
        .find((b) => b.textContent?.includes('Invite someone else'))!
        .click();
      await o.flush();
      expect(camp(1).getAttribute('aria-checked')).toBe('false');
    });

    it('names a member’s and a pending invite’s camps after their leagues and tournaments', async () => {
      await openForm({
        members: [
          ...MEMBERS,
          {
            membershipId: 'mem_4',
            name: 'Tomas Rivera',
            email: 'tomas@example.com',
            role: 'assigned',
            leagueNames: [],
            tournamentNames: ['Gulf Coast Beach Open'],
            campNames: ['Fall Break Camp'],
            isYou: false,
          },
        ],
        pending: [
          {
            ...PENDING[0],
            leagueNames: ['Wednesday Coed Slow-Pitch'],
            campNames: ['Junior Beach Volleyball Camp'],
          },
          { ...PENDING[1], leagueNames: [], campNames: ['Fall Break Camp'] },
        ],
        leagues: LEAGUES,
      });
      expect(text(members()[3].querySelectorAll('p')[1])).toBe(
        'Manager for Gulf Coast Beach Open, Fall Break Camp',
      );
      expect(text(pending()[0].querySelectorAll('p')[0])).toBe(
        'Manager for Wednesday Coed Slow-Pitch, Junior Beach Volleyball Camp',
      );
      expect(text(pending()[1].querySelectorAll('p')[0])).toBe('Manager for Fall Break Camp');
    });
  });

  describe('training programs', () => {
    const training = (n: number) => document.querySelector<HTMLButtonElement>(`#training-${n}`)!;
    const camp = (n: number) => document.querySelector<HTMLButtonElement>(`#camp-${n}`)!;
    const openWithTraining = (
      programs: unknown[] = TRAINING,
      extra: { tournaments?: unknown[]; camps?: unknown[] } = {},
    ) =>
      openForm({
        members: MEMBERS,
        pending: PENDING,
        leagues: LEAGUES,
        ...extra,
        training: programs,
      });
    const labels = (group: Element) => [...group.querySelectorAll('label')].map((l) => text(l));

    it('lists the training programs under their own heading in name order, after the leagues, tournaments, and camps', async () => {
      await openWithTraining(TRAINING, { tournaments: TOURNAMENTS, camps: CAMPS });
      const group = document.querySelector('fieldset#training')!;
      expect(text(group.querySelector('legend'))).toBe('Training programs');
      expect(labels(group)).toEqual(['Adult Passing Clinic', 'Tuesday Serving Clinic']);
      expect(
        document.querySelector('fieldset#camps')!.compareDocumentPosition(group) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(text(document.querySelector('#role-organizer-description'))).toBe(
        'Runs only the leagues, seasons, tournaments, camps, and training programs you choose.',
      );
      expect(text(document.querySelector('#leagues-description'))).toBe(
        'Choose one or more leagues, seasons, tournaments, camps, or training programs.',
      );
      expect(training(1).getAttribute('role')).toBe('checkbox');
      expect(training(1).getAttribute('aria-checked')).toBe('false');
    });

    it('draws no Training programs group, and keeps the earlier wording, when the organization has none', async () => {
      await openWithTraining([], { tournaments: TOURNAMENTS });
      expect(document.querySelector('fieldset#training')).toBeNull();
      expect(text(document.querySelector('#role-organizer-description'))).toBe(
        'Runs only the leagues, seasons, and tournaments you choose.',
      );
    });

    it('draws the group alone, with the Manager role available, when there is no league', async () => {
      await openForm({ members: MEMBERS, pending: PENDING, leagues: [], training: TRAINING });
      expect(document.querySelector('fieldset#leagues')).toBeNull();
      expect(input('role-organizer').disabled).toBe(false);
      expect(input('role-organizer').checked).toBe(true);
      expect(text(document.querySelector('#role-organizer-description'))).toBe(
        'Runs only the training programs you choose.',
      );
    });

    it('waits for the training programs before it draws the form, so nothing moves when they arrive', async () => {
      await openForm({ members: MEMBERS, pending: PENDING, leagues: LEAGUES, training: 'pending' });
      expect(document.querySelector('#invite form')).toBeNull();
      o.subscription(LIST_TRAINING)!.emit(TRAINING);
      await o.flush();
      expect(document.querySelector('#invite form')).not.toBeNull();
    });

    it('a failed list shows its own alert in place of the form', async () => {
      await openForm({ members: MEMBERS, pending: PENDING, leagues: LEAGUES, training: 'pending' });
      o.subscription(LIST_TRAINING)!.fail(new Error('Server Error: secret'));
      await o.flush();
      expect(text(document.querySelector('#invite [role="alert"]'))).toBe(
        'The training programs could not be loaded. Check your connection and try again.',
      );
      expect(document.querySelector('#email')).toBeNull();
    });

    it('sends the chosen programs together as programIds, tournaments, then camps, then training, each in list order', async () => {
      await openWithTraining(TRAINING, { tournaments: TOURNAMENTS, camps: CAMPS });
      await type('email', 'jordan@example.com');
      training(2).click();
      training(1).click();
      camp(1).click();
      document.querySelector<HTMLButtonElement>('#tournament-1')!.click();
      await o.harness.fixture.whenStable();
      await submit();
      expect(calls()).toEqual([
        [
          CREATE,
          {
            organizationId: COASTAL.organizationId,
            email: 'jordan@example.com',
            role: 'assigned',
            leagueIds: [],
            programIds: ['pg_gulf', 'pg_fall', 'pg_passing', 'pg_serving'],
          },
        ],
      ]);
    });

    it('a training program alone is a valid choice, and sends no league', async () => {
      await openWithTraining();
      await type('email', 'jordan@example.com');
      training(1).click();
      await o.harness.fixture.whenStable();
      await submit();
      expect(calls()[0][1]).toMatchObject({ leagueIds: [], programIds: ['pg_passing'] });
    });

    it('with nothing chosen, names the leagues and training programs on offer', async () => {
      await openWithTraining();
      await type('email', 'dana@example.com');
      await submit();
      expect(error('leagues')).toBe('Choose at least one league, season, or training program.');
      expect(document.querySelector('fieldset#training #leagues-error')).not.toBeNull();
      expect(calls()).toEqual([]);
    });

    it('an admin invite sends no training programs, whatever was checked before', async () => {
      await openWithTraining();
      training(1).click();
      await chooseRole('role-admin');
      await type('email', 'boss@example.com');
      await submit();
      expect(calls()[0][1]).toEqual({
        organizationId: COASTAL.organizationId,
        email: 'boss@example.com',
        role: 'admin',
        leagueIds: [],
      });
    });

    it('"Invite someone else" returns the form with no training program chosen', async () => {
      await openWithTraining();
      await type('email', 'jordan@example.com');
      training(1).click();
      await o.harness.fixture.whenStable();
      await submit();
      o.convex.calls[0].resolve({ inviteId: 'inv_new', token: TOKEN, expiresAt: NOW + 14 * DAY });
      await o.flush();
      [...document.querySelectorAll<HTMLButtonElement>('#invite button')]
        .find((b) => b.textContent?.includes('Invite someone else'))!
        .click();
      await o.flush();
      expect(training(1).getAttribute('aria-checked')).toBe('false');
    });

    it('names a member’s and a pending invite’s training programs after their other programs', async () => {
      await openForm({
        members: [
          ...MEMBERS,
          {
            membershipId: 'mem_4',
            name: 'Tomas Rivera',
            email: 'tomas@example.com',
            role: 'assigned',
            leagueNames: [],
            campNames: ['Fall Break Camp'],
            trainingNames: ['Tuesday Serving Clinic'],
            isYou: false,
          },
        ],
        pending: [
          {
            ...PENDING[0],
            leagueNames: ['Wednesday Coed Slow-Pitch'],
            trainingNames: ['Adult Passing Clinic'],
          },
        ],
        leagues: LEAGUES,
      });
      expect(text(members()[3].querySelectorAll('p')[1])).toBe(
        'Manager for Fall Break Camp, Tuesday Serving Clinic',
      );
      expect(text(pending()[0].querySelectorAll('p')[0])).toBe(
        'Manager for Wednesday Coed Slow-Pitch, Adult Passing Clinic',
      );
    });
  });

  describe('creating the invite (states 7 and 8)', () => {
    it('sends the organization id, the normalised email, the role, and the chosen league ids in list order; while in flight the button says so', async () => {
      await openFullForm();
      await type('email', '  Jordan.Mills@Example.com ');
      await toggleLeague(4);
      await toggleLeague(2);
      await submit();
      expect(calls()).toEqual([
        [
          CREATE,
          {
            organizationId: COASTAL.organizationId,
            email: 'jordan.mills@example.com',
            role: 'assigned',
            leagueIds: ['lg_4s', 'lg_slow'],
          },
        ],
      ]);
      expect(o.convex.calls[0].kind).toBe('action');
      expect(text(submitButton())).toBe('Creating invite link…');
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
      expect(submitButton().disabled).toBe(false);
      expectPendingSpinner(submitButton());
      expect(text(document.querySelector('#invite form p[role="status"].sr-only'))).toBe(
        'Creating the invite link.',
      );
      await submit();
      expect(o.convex.calls).toHaveLength(1);
    });

    it('an admin invite sends no leagues, whatever was checked before', async () => {
      await openFullForm();
      await toggleLeague(1);
      await chooseRole('role-admin');
      await type('email', 'boss@example.com');
      await submit();
      expect(calls()[0][1]).toEqual({
        organizationId: COASTAL.organizationId,
        email: 'boss@example.com',
        role: 'admin',
        leagueIds: [],
      });
    });

    it('on success the form panel becomes the link panel: heading "Invite link ready" with focus, the sentence, the note, and the whole link in a read-only text area', async () => {
      await openFullForm();
      await createInvite();
      expect(document.querySelector('#invite form')).toBeNull();
      const section = document.querySelector('#invite')!;
      expect(text(heading())).toBe('Invite link ready');
      expect(heading()!.getAttribute('tabindex')).toBe('-1');
      expect(document.activeElement).toBe(heading());
      expect(text(section.querySelector('p.text-sm'))).toBe(
        'Send this link to jordan.mills@example.com yourself, by email or text. It works until Oct 25, 2026.',
      );
      expect(text(section.querySelector('strong'))).toBe('jordan.mills@example.com');
      const note = section.querySelector('[data-slot="alert"]')!;
      expect(note.getAttribute('role')).toBe('note');
      expect(text(note)).toBe(
        'This is the only time the link is shown. If it’s lost, revoke the invite and create a new one.',
      );
      expect(text(document.querySelector('label[for="invite-link"]'))).toBe('Invite link');
      expect(linkBox().readOnly).toBe(true);
      expect(linkBox().value).toBe(expectedLink());
      expect(linkBox().getAttribute('aria-describedby')).toBe('copy-status');
      expect(linkBox().getAttribute('spellcheck')).toBe('false');
      expect(text(copyButton())).toBe('Copy link');
      expect(copyButton().getAttribute('aria-describedby')).toBe('copy-status');
      expect(copyStatus().getAttribute('role')).toBe('status');
      expect(text(copyStatus())).toBe('');
    });

    it('the invite is listed as pending without a link, once the live list has it', async () => {
      await openFullForm();
      await createInvite();
      o.subscription(LIST_PENDING)!.emit([
        ...PENDING,
        {
          inviteId: 'inv_new',
          email: 'jordan.mills@example.com',
          role: 'assigned',
          leagueNames: ['Wednesday Coed Slow-Pitch'],
          expiresAt: NOW + 14 * DAY,
        },
      ]);
      await o.flush();
      expect(pending()).toHaveLength(3);
      expect(text(pending()[2].querySelector('h3'))).toBe('jordan.mills@example.com');
      expect(pendingSection().querySelector('textarea, a[href*="invites"]')).toBeNull();
      expect(pendingSection().textContent).not.toContain(TOKEN);
      expect(members()).toHaveLength(3);
    });

    it('the token reaches no attribute and no text: it is only the text area’s value', async () => {
      await openFullForm();
      await createInvite();
      expect(document.querySelector('main')!.innerHTML).not.toContain(TOKEN);
      expect(document.querySelector('main')!.textContent).not.toContain(TOKEN);
      expect(linkBox().value).toContain(TOKEN);
    });

    it('"Invite someone else" returns the empty form with focus on Email, and the link is gone from the page', async () => {
      await openFullForm();
      await createInvite();
      const again = [...document.querySelectorAll<HTMLButtonElement>('#invite button')].find((b) =>
        text(b)?.includes('Invite someone else'),
      )!;
      again.click();
      await o.flush();
      expect(document.querySelector('#invite-link')).toBeNull();
      expect(document.body.textContent).not.toContain(TOKEN);
      expect(input('email').value).toBe('');
      expect(input('role-organizer').checked).toBe(true);
      expect(league(4).getAttribute('aria-checked')).toBe('false');
      expect(document.activeElement).toBe(input('email'));
    });

    it('a page opened afterwards shows no link or token anywhere', async () => {
      await openFullForm();
      await createInvite();
      TestBed.resetTestingModule();
      await openFullForm();
      expect(document.querySelector('textarea')).toBeNull();
      expect(document.body.textContent).not.toContain(TOKEN);
      expect(document.body.textContent).not.toContain('/invites/accept');
    });
  });

  describe('copying the link (states 9 and 10)', () => {
    function stubClipboard(writeText: unknown) {
      Object.defineProperty(window.navigator, 'clipboard', {
        value: writeText === undefined ? undefined : { writeText },
        configurable: true,
      });
    }
    afterEach(() => stubClipboard(undefined));

    it('writes the whole link to the clipboard, the button says "Copied", and the status says "Link copied."', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      stubClipboard(writeText);
      await openFullForm();
      await createInvite();
      copyButton().focus();
      copyButton().click();
      await o.flush();
      expect(writeText).toHaveBeenCalledExactlyOnceWith(expectedLink());
      expect(text(copyButton())).toBe('Copied');
      expect(text(copyStatus())).toBe('Link copied.');
      expect(copyStatus().getAttribute('role')).toBe('status');
      expect(copyStatus().querySelector('ng-icon')).not.toBeNull();
      expect(document.activeElement).toBe(copyButton());
      expect(linkBox().value).toBe(expectedLink());
    });

    it('a rejected write shows "Couldn\'t copy. Select the link and copy it.", keeps the button text, and keeps the link visible', async () => {
      stubClipboard(vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError')));
      await openFullForm();
      await createInvite();
      copyButton().click();
      await o.flush();
      expect(text(copyStatus())).toBe('Couldn’t copy. Select the link and copy it.');
      expect(copyStatus().getAttribute('role')).toBe('status');
      expect(text(copyButton())).toBe('Copy link');
      expect(linkBox().value).toBe(expectedLink());
    });

    it('a missing clipboard shows the same message', async () => {
      stubClipboard(undefined);
      await openFullForm();
      await createInvite();
      copyButton().click();
      await o.flush();
      expect(text(copyStatus())).toBe('Couldn’t copy. Select the link and copy it.');
      expect(text(copyButton())).toBe('Copy link');
      expect(linkBox().value).toBe(expectedLink());
    });

    it('a copy that works after a blocked one replaces the message', async () => {
      const writeText = vi
        .fn()
        .mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
        .mockResolvedValue(undefined);
      stubClipboard(writeText);
      await openFullForm();
      await createInvite();
      copyButton().click();
      await o.flush();
      copyButton().click();
      await o.flush();
      expect(text(copyStatus())).toBe('Link copied.');
      expect(text(copyButton())).toBe('Copied');
    });
  });

  describe('refusals and failures (states 6 and 7)', () => {
    it('already a member: the message under Email, focus on Email, the values kept', async () => {
      await openFullForm();
      await fill();
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'email',
          code: 'alreadyMember',
          message: INVITE_MESSAGES.alreadyMember('jordan.mills@example.com'),
        }),
      );
      await o.flush();
      expect(error('email')).toBe('jordan.mills@example.com is already on your staff.');
      expect(document.activeElement).toBe(input('email'));
      expect(input('email').getAttribute('aria-invalid')).toBe('true');
      expect(input('email').value).toBe('Jordan.Mills@Example.com');
      expect(league(4).getAttribute('aria-checked')).toBe('true');
      await type('email', 'someone.else@example.com');
      expect(error('email')).toBeNull();
    });

    it('already invited: the message names revoking first', async () => {
      await openFullForm();
      await fill();
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'email',
          code: 'alreadyInvited',
          message: INVITE_MESSAGES.alreadyInvited('jordan.mills@example.com'),
        }),
      );
      await o.flush();
      expect(error('email')).toBe(
        'jordan.mills@example.com already has a pending invite. To send a new link, revoke that invite first.',
      );
      expect(document.querySelector('textarea')).toBeNull();
    });

    it('any other failure shows the form alert and focuses it, keeping the values', async () => {
      await openFullForm();
      await fill();
      await submit();
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      const alert = form().querySelector<HTMLElement>('[role="alert"][data-slot="alert"]')!;
      expect(text(alert)).toBe(
        'The invite could not be created. Check your connection and try again.',
      );
      expect(document.body.textContent).not.toContain('secret');
      expect(document.activeElement).toBe(alert);
      expect(input('email').value).toBe('Jordan.Mills@Example.com');
      expect(text(submitButton())).toBe('Create invite link');
    });

    it('titles the failure alert with its heading above its description', async () => {
      await openFullForm();
      await fill();
      await submit();
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      const alert = form().querySelector<HTMLElement>('[data-slot="alert"]')!;
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        'The invite could not be created.',
      );
      expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(
        'Check your connection and try again.',
      );
    });

    describe('offline', () => {
      async function goOffline() {
        vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
        window.dispatchEvent(new Event('offline'));
        TestBed.tick();
        await o.harness.fixture.whenStable();
      }

      it('the button looks disabled but stays focusable, and a press shows the offline alert and sends nothing', async () => {
        await openFullForm();
        await fill();
        await goOffline();
        expect(submitButton().getAttribute('aria-disabled')).toBe('true');
        expect(submitButton().classList.contains('opacity-50')).toBe(true);
        expect(submitButton().hasAttribute('disabled')).toBe(false);
        await submit();
        expect(o.convex.calls).toEqual([]);
        const box = form().querySelector<HTMLElement>('[data-slot="alert"]')!;
        expect(text(box)).toBe(
          "You're offline. Nothing was sent. Your details are still here. Try again when you're connected.",
        );
        expect(document.activeElement).toBe(box);
        expect(input('email').value).toBe('Jordan.Mills@Example.com');
      });

      it('a refusal from the adapter at call time shows the offline alert', async () => {
        await openFullForm();
        await fill();
        await submit();
        o.convex.calls[0].reject(new ConvexOfflineError());
        await o.flush();
        expect(text(form().querySelector('[data-slot="alert"]'))).toBe(
          "You're offline. Nothing was sent. Your details are still here. Try again when you're connected.",
        );
      });
    });
  });

  describe('Revoke (state 11)', () => {
    const revokeButton = (n: number) => pending()[n].querySelector<HTMLButtonElement>('button')!;
    const statusBox = () => pendingSection().querySelector<HTMLElement>('[data-slot="alert"]');

    async function press(n: number) {
      revokeButton(n).click();
      await o.flush();
    }

    it('acts at once with no confirmation: one call with the invite id', async () => {
      const confirm = vi.spyOn(window, 'confirm');
      await openFull();
      await press(0);
      expect(calls()).toEqual([[REVOKE, { inviteId: 'inv_dana' }]]);
      expect(o.convex.calls[0].kind).toBe('mutation');
      expect(confirm).not.toHaveBeenCalled();
      expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull();
    });

    it('on success a status above the list says the invite is revoked, and focus moves to it', async () => {
      await openFull();
      await press(0);
      o.convex.calls[0].resolve(null);
      o.subscription(LIST_PENDING)!.emit([PENDING[1]]);
      await o.flush();
      const box = statusBox()!;
      expect(box.getAttribute('role')).toBe('status');
      expect(text(box.querySelector('[data-slot="alert-title"]'))).toBe(
        'Invite to dana.whitlock@example.com revoked.',
      );
      expect(text(box.querySelector('[data-slot="alert-description"]'))).toBe(
        'Its link no longer works. You can invite this address again. Undo revoking the invite to dana.whitlock@example.com',
      );
      expect(document.activeElement).toBe(box);
      const list = pendingSection().querySelector('ul')!;
      expect(box.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(pending().map((li) => text(li.querySelector('h3')))).toEqual([
        'r.castillo@example.com',
      ]);
    });

    it('the status is above the empty state after the last invite is revoked', async () => {
      await open({ members: MEMBERS, pending: [PENDING[0]], leagues: LEAGUES });
      await press(0);
      o.convex.calls[0].resolve(null);
      o.subscription(LIST_PENDING)!.emit([]);
      await o.flush();
      expect(text(statusBox())).toContain('Invite to dana.whitlock@example.com revoked.');
      expect(text(pendingSection())).toContain('No pending invites');
    });

    it('the address can be invited again after it was revoked', async () => {
      await openFull();
      await press(0);
      o.convex.calls[0].resolve(null);
      o.subscription(LIST_PENDING)!.emit([PENDING[1]]);
      await o.flush();
      await pressInvite();
      await type('email', 'dana.whitlock@example.com');
      await toggleLeague(4);
      await submit();
      expect(o.convex.calls[1].name).toBe(CREATE);
    });

    it('a second revoke replaces the first status', async () => {
      await openFull();
      await press(0);
      o.convex.calls[0].resolve(null);
      await o.flush();
      await press(1);
      o.convex.calls[1].resolve(null);
      await o.flush();
      expect(pendingSection().querySelectorAll('[data-slot="alert"]')).toHaveLength(1);
      expect(text(statusBox())).toContain('Invite to r.castillo@example.com revoked.');
    });

    it('a server error on revoke says so above the list without blaming the connection, focuses it, and keeps the invite', async () => {
      await openFull();
      await press(0);
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      const box = statusBox()!;
      expect(box.getAttribute('role')).toBe('alert');
      expect(text(box)).toBe(
        'The invite could not be revoked. The invite is unchanged. Reload the page and try again.',
      );
      expect(document.body.textContent).not.toContain('secret');
      expect(document.body.textContent).not.toContain('Check your connection and try again.');
      expect(document.activeElement).toBe(box);
      expect(pending()).toHaveLength(2);
    });

    it('a refusal on revoke shows the server’s reason', async () => {
      await openFull();
      await press(0);
      o.convex.calls[0].reject(
        new ConvexError({ code: 'notPending', message: INVITE_MESSAGES.revokeNotPending }),
      );
      await o.flush();
      const box = statusBox()!;
      expect(box.getAttribute('role')).toBe('alert');
      expect(text(box.querySelector('[data-slot="alert-title"]'))).toBe(
        'Invite to dana.whitlock@example.com could not be revoked.',
      );
      expect(text(box.querySelector('[data-slot="alert-description"]'))).toBe(
        INVITE_MESSAGES.revokeNotPending,
      );
      expect(document.activeElement).toBe(box);
    });

    it('while a revoke is in flight its button reads "Revoking…" and every Revoke is aria-disabled', async () => {
      await openFull();
      await press(0);
      expect(text(revokeButton(0))).toBe('Revoking…');
      expect(revokeButton(0).getAttribute('aria-disabled')).toBe('true');
      expect(revokeButton(0).hasAttribute('disabled')).toBe(false);
      expectPendingSpinner(revokeButton(0));
      expect(revokeButton(0).classList.contains('opacity-50')).toBe(false);
      expect(text(revokeButton(1))).toBe('Revoke the invite to r.castillo@example.com');
      expect(revokeButton(1).getAttribute('aria-disabled')).toBe('true');
      expect(revokeButton(1).classList.contains('opacity-50')).toBe(true);
      await press(1);
      expect(o.convex.calls).toHaveLength(1);
      o.convex.calls[0].resolve(null);
      o.subscription(LIST_PENDING)!.emit([PENDING[1]]);
      await o.flush();
      expect(revokeButton(0).getAttribute('aria-disabled')).toBeNull();
      expect(revokeButton(0).classList.contains('opacity-50')).toBe(false);
    });

    it('a failed revoke moves focus from the pressed Revoke, which is still on the page, to the status', async () => {
      await openFull();
      revokeButton(0).focus();
      await press(0);
      expect(document.activeElement).toBe(revokeButton(0));
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      expect(document.activeElement).toBe(statusBox());
    });

    const revokeReplies: [string, () => void][] = [
      ['success', () => o.convex.calls[0].resolve(null)],
      ['offline', () => o.convex.calls[0].reject(new ConvexOfflineError())],
      ['a server error', () => o.convex.calls[0].reject(new Error('Server Error: secret'))],
      [
        'a refusal',
        () =>
          o.convex.calls[0].reject(
            new ConvexError({ code: 'notPending', message: INVITE_MESSAGES.revokeNotPending }),
          ),
      ],
    ];

    describe('a user who opens the invite panel while the revoke is in flight keeps focus there', () => {
      for (const [name, reply] of revokeReplies) {
        it(name, async () => {
          await openFull();
          await press(0);
          await pressInvite();
          const email = input('email');
          email.focus();
          reply();
          await o.flush();
          expect(statusBox()).not.toBeNull();
          expect(document.activeElement).toBe(email);
        });
      }
    });

    describe('focus after the reply to a Revoke follows what the user pressed or focused last', () => {
      const description = () => document.querySelector<HTMLElement>('h1 + p')!;
      const pressWithoutFocus = async () => {
        main().focus();
        await press(0);
        expect(document.activeElement).toBe(main());
      };

      for (const [name, reply] of revokeReplies) {
        describe(name, () => {
          it('takes focus when Revoke was clicked without taking it and nothing else was pressed', async () => {
            await openFull();
            await pressWithoutFocus();
            reply();
            await o.flush();
            expect(document.activeElement).toBe(statusBox());
          });

          it('leaves focus on <main> after a click on plain text in the page without focus', async () => {
            await openFull();
            await pressWithoutFocus();
            description().click();
            reply();
            await o.flush();
            expect(statusBox()).not.toBeNull();
            expect(document.activeElement).toBe(main());
          });

          it('leaves focus on <body> after the pressed Revoke lost focus to it', async () => {
            await openFull();
            revokeButton(0).focus();
            await press(0);
            revokeButton(0).blur();
            await o.flush();
            expect(document.activeElement).toBe(document.body);
            reply();
            await o.flush();
            expect(statusBox()).not.toBeNull();
            expect(document.activeElement).toBe(document.body);
          });

          it('leaves focus on <body> after a click on plain text outside the page, as in WebKit', async () => {
            await openFull();
            await pressWithoutFocus();
            const outside = document.createElement('p');
            document.body.append(outside);
            try {
              outside.click();
              main().blur();
              await o.flush();
              expect(document.activeElement).toBe(document.body);
              reply();
              await o.flush();
              expect(statusBox()).not.toBeNull();
              expect(document.activeElement).toBe(document.body);
            } finally {
              outside.remove();
            }
          });
        });
      }
    });

    it('a press while offline shows the offline alert and sends nothing', async () => {
      await openFull();
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      await o.harness.fixture.whenStable();
      expect(revokeButton(0).getAttribute('aria-disabled')).toBe('true');
      expect(revokeButton(0).hasAttribute('disabled')).toBe(false);
      await press(0);
      expect(o.convex.calls).toEqual([]);
      expect(text(statusBox())).toBe(
        "You're offline. Nothing was sent. The invite is unchanged. Try again when you're connected.",
      );
      expect(pending()).toHaveLength(2);
    });

    it('a second press while one is in flight sends nothing more', async () => {
      await openFull();
      await press(0);
      await press(0);
      expect(o.convex.calls).toHaveLength(1);
    });
  });

  describe('Undo a revoke', () => {
    const DANA = 'dana.whitlock@example.com';
    const statusBox = () => pendingSection().querySelector<HTMLElement>('[data-slot="alert"]');
    const undoButton = () =>
      [...pendingSection().querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        text(b)?.startsWith('Undo'),
      );
    const revokeButton = (n: number) => pending()[n].querySelector<HTMLButtonElement>('button')!;

    async function revokeDana(rest: unknown[] = [PENDING[1]]) {
      await openFull();
      revokeButton(0).click();
      await o.flush();
      o.convex.calls[0].resolve(null);
      o.subscription(LIST_PENDING)!.emit(rest);
      await o.flush();
    }

    async function pressUndo() {
      undoButton()!.click();
      await o.flush();
    }

    const undoReplies: [string, () => void][] = [
      ['success', () => o.convex.calls[1].resolve(null)],
      ['offline', () => o.convex.calls[1].reject(new ConvexOfflineError())],
      ['a server error', () => o.convex.calls[1].reject(new Error('Server Error: secret'))],
      [
        'a refusal',
        () =>
          o.convex.calls[1].reject(
            new ConvexError({ code: 'notRevoked', message: INVITE_MESSAGES.restoreNotRevoked }),
          ),
      ],
    ];

    async function goOffline() {
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      await o.harness.fixture.whenStable();
    }

    it('the revoked status carries an Undo button, a helm outline button named for the invite', async () => {
      await revokeDana();
      const undo = undoButton()!;
      expect(statusBox()!.contains(undo)).toBe(true);
      expect(undo.getAttribute('type')).toBe('button');
      expect(text(undo)).toBe(`Undo revoking the invite to ${DANA}`);
      expect(undo.querySelector('.sr-only')?.textContent).toBe(` revoking the invite to ${DANA}`);
      expect(tokens(undo.className)).toEqual(expect.arrayContaining(tokens(OUTLINE_BUTTON)));
      expect(text(statusBox()!.querySelector('[data-slot="alert-description"]'))).toContain(
        'Its link no longer works. You can invite this address again.',
      );
    });

    it('a failed revoke offers no Undo', async () => {
      await openFull();
      revokeButton(0).click();
      await o.flush();
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      expect(undoButton()).toBeUndefined();
    });

    it('Undo sends one mutation with the invite id and shows its pending state at once', async () => {
      await revokeDana();
      await pressUndo();
      expect(calls()[1]).toEqual([RESTORE, { inviteId: 'inv_dana' }]);
      expect(o.convex.calls[1].kind).toBe('mutation');
      const pendingUndo = undoButton()!;
      expect(text(pendingUndo)).toBe('Undoing…');
      expect(pendingUndo.getAttribute('aria-disabled')).toBe('true');
      expect(pendingUndo.hasAttribute('disabled')).toBe(false);
      expectPendingSpinner(pendingUndo);
      await pressUndo();
      expect(o.convex.calls).toHaveLength(2);
    });

    it('on success the status reads restored, the row returns, and the status takes focus', async () => {
      await revokeDana();
      await pressUndo();
      o.convex.calls[1].resolve(null);
      o.subscription(LIST_PENDING)!.emit(PENDING);
      await o.flush();
      const box = statusBox()!;
      expect(box.getAttribute('role')).toBe('status');
      expect(text(box.querySelector('[data-slot="alert-title"]'))).toBe(
        `Invite to ${DANA} restored.`,
      );
      expect(text(box.querySelector('[data-slot="alert-description"]'))).toBe(
        'Its link works again.',
      );
      expect(text(box)).toBe(`Invite to ${DANA} restored. Its link works again.`);
      expect(document.activeElement).toBe(box);
      expect(undoButton()).toBeUndefined();
      expect(pending().map((li) => text(li.querySelector('h3')))).toEqual([
        DANA,
        'r.castillo@example.com',
      ]);
    });

    describe('a refusal from the server says why, keeps the invite revoked, and offers no more Undo', () => {
      const refusals: [string, unknown, string][] = [
        [
          'the 10 minutes have passed',
          { code: 'windowPassed', message: INVITE_MESSAGES.restoreWindowPassed },
          'You can undo a revoke for 10 minutes. That time has passed. Invite this address again.',
        ],
        [
          'the invite had expired',
          { code: 'expired', message: INVITE_MESSAGES.restoreExpired },
          'This invite had expired, so its link cannot work again. Invite this address again.',
        ],
        [
          'another pending invite to the address exists',
          {
            field: 'email',
            code: 'alreadyInvited',
            message: INVITE_MESSAGES.alreadyInvited(DANA),
          },
          `${DANA} already has a newer pending invite, so the old link stays revoked.`,
        ],
        [
          'the address is now a member',
          { field: 'email', code: 'alreadyMember', message: INVITE_MESSAGES.alreadyMember(DANA) },
          `${DANA} is already on your staff.`,
        ],
        [
          'the invite is no longer revoked',
          { code: 'notRevoked', message: INVITE_MESSAGES.restoreNotRevoked },
          INVITE_MESSAGES.restoreNotRevoked,
        ],
        [
          'a league is gone',
          { code: 'leaguesGone', message: INVITE_MESSAGES.restoreLeaguesGone },
          'A league, season, or program on this invite no longer exists. Invite this address again with the leagues, seasons, and programs you want.',
        ],
      ];
      for (const [name, data, description] of refusals) {
        it(name, async () => {
          await revokeDana();
          await pressUndo();
          o.convex.calls[1].reject(new ConvexError(data as never));
          await o.flush();
          const box = statusBox()!;
          expect(box.getAttribute('role')).toBe('alert');
          expect(text(box.querySelector('[data-slot="alert-title"]'))).toBe(
            `Invite to ${DANA} could not be restored.`,
          );
          expect(text(box.querySelector('[data-slot="alert-description"]'))).toBe(description);
          expect(document.activeElement).toBe(box);
          expect(undoButton()).toBeUndefined();
          expect(pending()).toHaveLength(1);
        });
      }
    });

    it('a server error that gives no reason ends the offer: the alert does not blame the connection, focuses itself, and drops Undo', async () => {
      await revokeDana();
      await pressUndo();
      o.convex.calls[1].reject(new Error('Server Error: secret'));
      await o.flush();
      const box = statusBox()!;
      expect(box.getAttribute('role')).toBe('alert');
      expect(text(box.querySelector('[data-slot="alert-title"]'))).toBe(
        'The invite could not be restored.',
      );
      expect(text(box.querySelector('[data-slot="alert-description"]'))).toBe(
        'The invite stays revoked. Reload the page, then invite this address again.',
      );
      expect(document.body.textContent).not.toContain('secret');
      expect(document.body.textContent).not.toContain('Check your connection');
      expect(document.activeElement).toBe(box);
      expect(undoButton()).toBeUndefined();
      expect(o.convex.calls).toHaveLength(2);
    });

    it('offline, Undo is aria-disabled and a press sends nothing and shows the offline alert', async () => {
      await revokeDana();
      await goOffline();
      expect(undoButton()!.getAttribute('aria-disabled')).toBe('true');
      expect(undoButton()!.hasAttribute('disabled')).toBe(false);
      await pressUndo();
      expect(o.convex.calls).toHaveLength(1);
      const box = statusBox()!;
      expect(box.getAttribute('role')).toBe('alert');
      expect(text(box.querySelector('[data-slot="alert-title"]'))).toBe(
        "You're offline. Nothing was sent.",
      );
      expect(text(box.querySelector('[data-slot="alert-description"]'))).toContain(
        'The invite is still revoked.',
      );
      expect(document.activeElement).toBe(box);
      expect(undoButton()).toBeDefined();
    });

    it('a refusal from the adapter at call time shows the offline alert', async () => {
      await revokeDana();
      await pressUndo();
      o.convex.calls[1].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(statusBox()!.querySelector('[data-slot="alert-title"]'))).toBe(
        "You're offline. Nothing was sent.",
      );
    });

    describe('the 10-minute window', () => {
      const MINUTE = 60 * 1000;

      beforeEach(() => {
        timeoutsFaked = true;
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        vi.setSystemTime(NOW);
      });

      async function minutesPass(minutes: number) {
        await vi.advanceTimersByTimeAsync(minutes * MINUTE);
        await o.flush();
      }
      const windowPasses = () => minutesPass(INVITE_RESTORE_WINDOW_MS / MINUTE);

      it('starts when the revoke succeeds, not before', async () => {
        await openFull();
        revokeButton(0).click();
        await o.flush();
        const before = vi.getTimerCount();
        o.convex.calls[0].resolve(null);
        await o.flush();
        expect(vi.getTimerCount()).toBe(before + 1);
      });

      it('takes Undo away when it passes, and the revoked status stays', async () => {
        await revokeDana();
        expect(undoButton()).toBeDefined();
        await windowPasses();
        expect(undoButton()).toBeUndefined();
        expect(text(statusBox()!.querySelector('[data-slot="alert-title"]'))).toBe(
          `Invite to ${DANA} revoked.`,
        );
        expect(text(statusBox())).toBe(
          `Invite to ${DANA} revoked. Its link no longer works. You can invite this address again.`,
        );
      });

      it('moves focus to the status when Undo had it', async () => {
        await revokeDana();
        undoButton()!.focus();
        expect(document.activeElement).toBe(undoButton());
        await windowPasses();
        expect(document.activeElement).toBe(statusBox());
      });

      it('leaves focus where it is when Undo did not have it', async () => {
        await revokeDana();
        await pressInvite();
        const email = input('email');
        email.focus();
        await windowPasses();
        expect(document.activeElement).toBe(email);
      });

      it('takes Undo away from the offline alert too', async () => {
        await revokeDana();
        await goOffline();
        await pressUndo();
        expect(undoButton()).toBeDefined();
        await windowPasses();
        expect(undoButton()).toBeUndefined();
        const box = statusBox()!;
        expect(box.getAttribute('role')).toBe('alert');
        expect(text(box.querySelector('[data-slot="alert-title"]'))).toBe(
          `Invite to ${DANA} could not be restored.`,
        );
        expect(text(box.querySelector('[data-slot="alert-description"]'))).toBe(
          INVITE_MESSAGES.restoreWindowPassed,
        );
        expect(text(box)).not.toContain('connected');
      });

      it('moves focus to the replacing alert when the offline alert had it', async () => {
        await revokeDana();
        await goOffline();
        await pressUndo();
        expect(document.activeElement).toBe(statusBox());
        await windowPasses();
        expect(document.activeElement).toBe(statusBox());
      });

      it('leaves the offline alert alone while an Undo is in flight', async () => {
        await revokeDana();
        await goOffline();
        await pressUndo();
        vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
        window.dispatchEvent(new Event('online'));
        TestBed.tick();
        await o.flush();
        await pressUndo();
        expect(text(undoButton())).toBe('Undoing…');
        await windowPasses();
        expect(text(undoButton())).toBe('Undoing…');
      });

      it('restarts with the next revoke: the first window ends nothing, and the second ends at its own time', async () => {
        await revokeDana(PENDING);
        await minutesPass(4);
        revokeButton(1).click();
        await o.flush();
        o.convex.calls[1].resolve(null);
        await o.flush();
        expect(text(statusBox()!.querySelector('[data-slot="alert-title"]'))).toBe(
          'Invite to r.castillo@example.com revoked.',
        );
        await minutesPass(6);
        expect(undoButton()).toBeDefined();
        await minutesPass(3);
        expect(undoButton()).toBeDefined();
        await minutesPass(1);
        expect(undoButton()).toBeUndefined();
      });

      it('leaves focus on Undoing… when the window passes while an Undo is in flight', async () => {
        await revokeDana();
        await pressUndo();
        undoButton()!.focus();
        const working = undoButton();
        await windowPasses();
        expect(undoButton()).toBe(working);
        expect(document.activeElement).toBe(working);
      });

      describe('an Undo in flight when the window passes', () => {
        async function undoInFlightPastTheWindow() {
          await revokeDana();
          await pressUndo();
          await windowPasses();
        }
        const description = () =>
          text(statusBox()!.querySelector('[data-slot="alert-description"]'));

        it('and then fails as offline ends on the window-passed refusal, with no Undo and no wait to offer', async () => {
          await undoInFlightPastTheWindow();
          o.convex.calls[1].reject(new ConvexOfflineError());
          await o.flush();
          const box = statusBox()!;
          expect(text(box.querySelector('[data-slot="alert-title"]'))).toBe(
            `Invite to ${DANA} could not be restored.`,
          );
          expect(description()).toBe(INVITE_MESSAGES.restoreWindowPassed);
          expect(text(box)).not.toContain('connected');
          expect(undoButton()).toBeUndefined();
          expect(document.activeElement).toBe(box);
        });

        it('and then succeeds says restored, and focuses the status', async () => {
          await undoInFlightPastTheWindow();
          o.convex.calls[1].resolve(null);
          o.subscription(LIST_PENDING)!.emit(PENDING);
          await o.flush();
          expect(text(statusBox())).toBe(`Invite to ${DANA} restored. Its link works again.`);
          expect(document.activeElement).toBe(statusBox());
        });

        it('and then fails with a server error says so without Undo, and focuses the status', async () => {
          await undoInFlightPastTheWindow();
          o.convex.calls[1].reject(new Error('Server Error: secret'));
          await o.flush();
          expect(description()).toBe(
            'The invite stays revoked. Reload the page, then invite this address again.',
          );
          expect(undoButton()).toBeUndefined();
          expect(document.activeElement).toBe(statusBox());
        });

        it('and then is refused says the reason, without Undo, and focuses the status', async () => {
          await undoInFlightPastTheWindow();
          o.convex.calls[1].reject(
            new ConvexError({ code: 'notRevoked', message: INVITE_MESSAGES.restoreNotRevoked }),
          );
          await o.flush();
          expect(description()).toBe(INVITE_MESSAGES.restoreNotRevoked);
          expect(undoButton()).toBeUndefined();
          expect(document.activeElement).toBe(statusBox());
        });
      });

      it('a failed Undo moves focus from Undoing…, which is in the status, to the replacing alert', async () => {
        await revokeDana();
        undoButton()!.focus();
        await pressUndo();
        expect(document.activeElement).toBe(undoButton());
        o.convex.calls[1].reject(new Error('Server Error: secret'));
        await o.flush();
        expect(document.activeElement).toBe(statusBox());
      });

      describe('a user who opens the invite panel while an Undo is in flight keeps focus there', () => {
        for (const [name, reply] of undoReplies) {
          for (const windowPassed of [false, true]) {
            it(`${name}, with the window ${windowPassed ? 'passed' : 'open'}`, async () => {
              await revokeDana();
              await pressUndo();
              await pressInvite();
              const email = input('email');
              email.focus();
              if (windowPassed) await windowPasses();
              reply();
              await o.flush();
              expect(statusBox()).not.toBeNull();
              expect(document.activeElement).toBe(email);
            });
          }
        }
      });

      it('keeps the button while an Undo is in flight, and the answer replaces the status', async () => {
        await revokeDana();
        await pressUndo();
        await windowPasses();
        expect(text(undoButton())).toBe('Undoing…');
        o.convex.calls[1].reject(
          new ConvexError({ code: 'windowPassed', message: INVITE_MESSAGES.restoreWindowPassed }),
        );
        await o.flush();
        expect(text(statusBox()!.querySelector('[data-slot="alert-description"]'))).toBe(
          INVITE_MESSAGES.restoreWindowPassed,
        );
        expect(undoButton()).toBeUndefined();
      });

      it('stops with the page', async () => {
        const started = vi.spyOn(window, 'setTimeout');
        await revokeDana();
        const call = started.mock.calls.findIndex(
          ([, delay]) => delay === INVITE_RESTORE_WINDOW_MS,
        );
        expect(call).toBeGreaterThanOrEqual(0);
        const cleared = vi.spyOn(window, 'clearTimeout');
        await o.harness.navigateByUrl('/app');
        expect(cleared).toHaveBeenCalledWith(started.mock.results[call].value);
      });
    });

    describe('focus after the reply to an Undo follows what the user pressed or focused last', () => {
      for (const [name, reply] of undoReplies) {
        it(`stays on <main> after a click on plain text, with ${name}`, async () => {
          await revokeDana();
          main().focus();
          await pressUndo();
          document.querySelector<HTMLElement>('h1 + p')!.click();
          reply();
          await o.flush();
          expect(statusBox()).not.toBeNull();
          expect(document.activeElement).toBe(main());
        });
      }
    });

    describe('Revoke while an Undo is in flight', () => {
      it('shows every Revoke as aria-disabled with the helm dimming, and a press sends nothing', async () => {
        await revokeDana(PENDING);
        await pressUndo();
        for (const n of [0, 1]) {
          expect(revokeButton(n).getAttribute('aria-disabled')).toBe('true');
          expect(revokeButton(n).hasAttribute('disabled')).toBe(false);
          expect(revokeButton(n).classList.contains('opacity-50')).toBe(true);
        }
        revokeButton(1).click();
        await o.flush();
        expect(o.convex.calls).toHaveLength(2);
        o.convex.calls[1].resolve(null);
        await o.flush();
        expect(revokeButton(0).getAttribute('aria-disabled')).toBeNull();
        expect(revokeButton(0).classList.contains('opacity-50')).toBe(false);
      });
    });

    it('the status leaves with the next press, and Undo with it', async () => {
      await revokeDana();
      revokeButton(0).click();
      await o.flush();
      expect(undoButton()).toBeUndefined();
      expect(statusBox()).toBeNull();
      o.convex.calls[1].resolve(null);
      await o.flush();
      expect(text(statusBox())).toContain('Invite to r.castillo@example.com revoked.');
      expect(undoButton()).toBeDefined();
    });

    it('leaving the page drops the status and its Undo', async () => {
      await revokeDana();
      await o.harness.navigateByUrl('/app');
      await o.harness.navigateByUrl(URL);
      page = o.harness.routeNativeElement!;
      o.subscription(GET_ADMIN_CONTEXT)?.emit(COASTAL);
      await o.flush();
      o.subscription(LIST_PENDING)?.emit([PENDING[1]]);
      await o.flush();
      expect(pending()).toHaveLength(1);
      expect(statusBox()).toBeNull();
      expect(undoButton()).toBeUndefined();
    });
  });
});

describeOfflineTab('AdminStaff offline', {
  routes: ROUTES,
  url: URL,
  current: 'Staff',
  title: 'Staff | Coastal Bend Rec Club | Omni League',
  bar: 'Staff',
  retryHref: URL,
  loading: loadingStatus('Loading the staff.'),
  answers: {
    [LIST_MEMBERS]: MEMBERS,
    [LIST_PENDING]: PENDING,
    [STAFF_COUNT]: MEMBERS.length,
    [PENDING_COUNT]: PENDING.length,
    [LIST_LEAGUES]: LEAGUES,
    [LIST_TOURNAMENTS]: [],
    [LIST_CAMPS]: [],
    [LIST_TRAINING]: [],
  },
});
