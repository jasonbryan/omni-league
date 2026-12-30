import { ConvexError } from 'convex/values';
import { ROLE_CHANGE_MESSAGES } from '../../../../convex/lib/roleChange';
import { AdminArea } from './admin-area';
import { AdminStaff } from './admin-staff';
import { adminRoutes, COASTAL, GET_ADMIN_CONTEXT, openAdmin, text } from './testing/admin-harness';

const ROUTES = adminRoutes(AdminArea, [{ path: 'staff', component: AdminStaff }]);
const URL = `/app/organizations/${COASTAL.slug}/staff`;
const LIST_MEMBERS = 'memberships:listForOrganization';
const ASK_AN_OWNER = 'Ask an owner to add or change owners and admins.';

const member = (membershipId: string, name: string, role: string, more: object = {}) => ({
  membershipId,
  name,
  email: `${membershipId}@example.com`,
  role,
  leagueNames: [],
  isYou: false,
  ...more,
});
const ANA = member('mem_ana', 'Ana Ortiz', 'owner');
const LUIS = member('mem_luis', 'Luis Herrera', 'admin');
const MAYA = member('mem_maya', 'Maya Okafor', 'owner', { isYou: true });
const PRIYA = member('mem_priya', 'Priya Natarajan', 'assigned', {
  leagueNames: ['Sunday Reverse Coed 4s'],
  leagueIds: ['lg_4s'],
});
const MEMBERS = [ANA, LUIS, MAYA, PRIYA];
const LEAGUES = [
  { leagueId: 'lg_4s', name: 'Sunday Reverse Coed 4s', slug: 'sunday-4s', status: 'draft' },
];

const invite = (inviteId: string, role: string, expiresAt: number) => ({
  inviteId,
  email: `${inviteId}@example.com`,
  role,
  leagueNames: [],
  expiresAt,
});
const LATER = Date.parse('2099-01-01T00:00:00Z');
const PENDING = [
  invite('new_owner', 'owner', LATER),
  invite('new_admin', 'admin', LATER),
  invite('new_manager', 'assigned', LATER),
  invite('old_admin', 'admin', 0),
];

describe('AdminStaff: owners', () => {
  let o: Awaited<ReturnType<typeof openAdmin>>;

  async function open({
    role = 'owner',
    leagues = LEAGUES,
  }: {
    role?: string;
    leagues?: object[];
  }) {
    o = await openAdmin(ROUTES, URL);
    o.acceptToken();
    o.subscription(GET_ADMIN_CONTEXT)!.emit({ ...COASTAL, role });
    await o.flush();
    const answers: [string, unknown][] = [
      [LIST_MEMBERS, MEMBERS],
      ['invites:listPending', PENDING],
      ['leagues:listForAdmin', leagues],
      ['tournaments:listForOrganization', []],
      ['camps:listForOrganization', []],
      ['trainings:listForOrganization', []],
      ['memberships:staffCount', MEMBERS.length],
      ['invites:pendingCount', PENDING.length],
    ];
    for (const [name, answer] of answers) o.subscription(name)!.emit(answer);
    await o.flush();
  }

  const rowOf = (name: string) =>
    [...o.page.querySelectorAll<HTMLElement>('li')].find((row) =>
      text(row.querySelector('h3'))?.startsWith(name),
    )!;
  const buttonsOf = (name: string) =>
    [...rowOf(name).querySelectorAll('button')].map((button) =>
      text(button)!.replace(/ for .*$/, ''),
    );
  const press = async (root: ParentNode, label: string) => {
    [...root.querySelectorAll('button')].find((button) => text(button)?.startsWith(label))!.click();
    await o.flush();
  };
  const notice = () =>
    o.page.querySelector<HTMLElement>(
      'section[aria-labelledby="members-heading"] [data-slot="alert"]',
    );
  const badgeOf = (name: string) => text(rowOf(name).querySelector('[data-slot="badge"]'));
  const inviteRow = (email: string) =>
    [...o.page.querySelectorAll<HTMLElement>('li')].find((row) => text(row)?.includes(email))!;
  const invitePanel = () => document.querySelector<HTMLElement>('hlm-sheet-content')!;

  it('an owner can give each other member any role they don’t hold, and never changes their own', async () => {
    await open({});
    expect(badgeOf('Ana')).toBe('Owner');
    expect(buttonsOf('Ana')).toEqual(['Make admin', 'Make manager']);
    expect(buttonsOf('Luis')).toEqual(['Make owner', 'Make manager']);
    expect(buttonsOf('Priya')).toEqual([
      'Make admin',
      'Make owner',
      'Change leagues, seasons, and programs',
    ]);
    expect(buttonsOf('Maya')).toEqual([]);
    expect(text(o.page)).not.toContain(ASK_AN_OWNER);
  });

  it('an admin changes only what managers run, and reads whom to ask about owners and admins', async () => {
    await open({ role: 'admin' });
    expect(buttonsOf('Ana')).toEqual([]);
    expect(buttonsOf('Luis')).toEqual([]);
    expect(buttonsOf('Priya')).toEqual(['Change leagues, seasons, and programs']);
    expect(text(o.page)).toContain(ASK_AN_OWNER);
  });

  it('an owner revokes any invite, an admin only a manager’s', async () => {
    await open({});
    for (const { email } of PENDING) {
      expect(inviteRow(email).querySelector('button'), email).not.toBeNull();
    }
    o.subscription(GET_ADMIN_CONTEXT)!.emit({ ...COASTAL, role: 'admin' });
    await o.flush();
    expect(PENDING.filter(({ email }) => inviteRow(email).querySelector('button'))).toEqual([
      PENDING[2],
    ]);
    expect(text(inviteRow('old_admin@example.com'))).toContain('Ask an owner to revoke it');
  });

  it.each([
    { name: 'Priya Natarajan', id: 'mem_priya', from: 'assigned', to: 'admin', leagues: ['lg_4s'] },
    { name: 'Priya Natarajan', id: 'mem_priya', from: 'assigned', to: 'owner', leagues: ['lg_4s'] },
    { name: 'Luis Herrera', id: 'mem_luis', from: 'admin', to: 'owner', leagues: [] },
    { name: 'Ana Ortiz', id: 'mem_ana', from: 'owner', to: 'admin', leagues: [] },
  ])(
    'Undo gives $name, made $to, the role before it: $from',
    async ({ name, id, from, to, leagues }) => {
      await open({});
      await press(rowOf(name), `Make ${to}`);
      const [made] = o.convex.calls;
      expect(made.args).toEqual({
        membershipId: id,
        fromRole: from,
        role: to,
        leagueIds: [],
        programIds: [],
      });
      made.resolve(null);
      await o.flush();
      expect(text(notice())).toContain(`${name} is now an ${to}.`);
      expect(document.activeElement).toBe(notice());
      await press(notice()!, 'Undo');
      const undone = o.convex.calls[1];
      expect(undone.args).toEqual({
        membershipId: id,
        fromRole: to,
        role: from,
        leagueIds: leagues,
        seasonIds: [],
        programIds: [],
      });
      undone.resolve(null);
      await o.flush();
      const again = { owner: 'an owner', admin: 'an admin', assigned: 'a manager' }[from];
      expect(text(notice())).toContain(`${name} is ${again} again.`);
    },
  );

  it('shows Saving… on the pressed button only', async () => {
    await open({});
    await press(rowOf('Priya'), 'Make owner');
    expect(buttonsOf('Priya')).toEqual([
      'Make admin',
      'Saving…',
      'Change leagues, seasons, and programs',
    ]);
  });

  it('an owner made a manager from the form is named by the role they still hold when it is refused', async () => {
    await open({});
    await press(rowOf('Ana'), 'Make manager');
    const form = document.querySelector<HTMLFormElement>('#member-access form')!;
    form.requestSubmit();
    await o.flush();
    expect(o.convex.calls[0].args).toMatchObject({ fromRole: 'owner', role: 'assigned' });
    o.convex.calls[0].reject(new ConvexError({ code: 'assignmentGone' }));
    await o.flush();
    expect(text(form.querySelector('[role="alert"]'))).toContain('Ana Ortiz is still an owner.');
  });

  it('a refused role leaves the row as it was', async () => {
    await open({});
    await press(rowOf('Ana'), 'Make admin');
    o.convex.calls[0].reject(new ConvexError({ code: 'roleChanged' }));
    await o.flush();
    expect(text(notice())).toContain(ROLE_CHANGE_MESSAGES.roleChanged('Ana Ortiz'));
    expect(badgeOf('Ana')).toBe('Owner');
  });

  describe('the invite panel', () => {
    const roles = () => [
      ...invitePanel().querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ];

    it('lets an owner invite a manager, an admin, or an owner, with Manager chosen', async () => {
      await open({});
      await press(o.page, 'Invite staff');
      expect(roles().map(({ id, checked }) => [id, checked])).toEqual([
        ['role-organizer', true],
        ['role-admin', false],
        ['role-owner', false],
      ]);
    });

    it('lets an admin invite a manager only, and says whom to ask for the rest', async () => {
      await open({ role: 'admin' });
      await press(o.page, 'Invite staff');
      expect(roles()).toEqual([]);
      expect(text(invitePanel())).toContain('Ask an owner to invite an owner or an admin.');
      const email = document.querySelector<HTMLInputElement>('#email')!;
      email.value = 'dana@example.com';
      email.dispatchEvent(new Event('input'));
      invitePanel().querySelector<HTMLButtonElement>('button[role="checkbox"]')!.click();
      await o.flush();
      invitePanel().querySelector('form')!.requestSubmit();
      await o.flush();
      expect(o.convex.calls.map(({ args }) => args)).toEqual([
        expect.objectContaining({ email: 'dana@example.com', role: 'assigned' }),
      ]);
    });

    it('with no league or program, tells an admin to create one and has nothing to submit', async () => {
      await open({ role: 'admin', leagues: [] });
      await press(o.page, 'Invite staff');
      expect(text(invitePanel())).toContain(
        'Create a league or program first to invite a manager.',
      );
      expect(invitePanel().querySelector('form, button[type="submit"]')).toBeNull();
      const link = invitePanel().querySelector('a')!;
      expect(link.getAttribute('href')).toBe(
        `/app/organizations/${COASTAL.slug}/leagues#create-league`,
      );
    });

    it('with no league or program, still lets an owner invite an owner or an admin', async () => {
      await open({ leagues: [] });
      await press(o.page, 'Invite staff');
      expect(roles().map(({ id, checked, disabled }) => [id, checked, disabled])).toEqual([
        ['role-organizer', false, true],
        ['role-admin', true, false],
        ['role-owner', false, false],
      ]);
      expect(invitePanel().querySelector('button[type="submit"]')).not.toBeNull();
    });
  });
});
