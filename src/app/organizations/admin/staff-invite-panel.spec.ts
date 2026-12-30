import { text } from './testing/admin-harness';
import { CAMPS, LEAGUES } from './testing/staff-fixtures';
import { clearOverlays, openStaff, type StaffPage } from './testing/staff-page';

const NO_PROGRAMS = {
  'leagues:listForAdmin': [],
  'tournaments:listForOrganization': [],
  'camps:listForOrganization': [],
  'trainings:listForOrganization': [],
};

describe('AdminStaff: whom the viewer can invite', () => {
  let o: StaffPage;
  afterEach(clearOverlays);

  async function open(options: Parameters<typeof openStaff>[0]) {
    o = await openStaff(options);
    await o.press(o.button('Invite staff'));
  }
  const panel = () => o.find('#invite')!;
  const roles = () => [...panel().querySelectorAll('hlm-radio-group label')].map((l) => text(l));

  it('an owner invites an owner, an admin, or a manager, with Manager chosen', async () => {
    await open({ as: 'owner' });
    expect(roles()).toEqual(['Owner', 'Admin', 'Manager']);
    expect(o.find<HTMLInputElement>('#role-assigned')!.checked).toBe(true);
    expect(text(panel())).toContain(
      'Coaches are added on the page of the camp or training program.',
    );
  });

  it('an admin invites a manager, and reads whom to ask for the rest', async () => {
    await open({ as: 'admin' });
    expect(panel().querySelector('input[type="radio"]')).toBeNull();
    expect(text(o.find('#role h3 + p'))).toBe('Manager');
    expect(text(panel())).toContain('Ask an owner to invite an owner or an admin.');
    const email = o.find<HTMLInputElement>('#email')!;
    email.value = 'jordan@example.com';
    email.dispatchEvent(new Event('input'));
    await o.press(o.find('#league-1'));
    await o.press(o.button('Create invite link', panel()));
    expect(o.calls()[0][1]).toMatchObject({ role: 'assigned', leagueIds: ['lg_7v7'] });
  });

  it('with nothing to run, an admin is told to create a league and has nothing to submit', async () => {
    await open({ as: 'admin', lists: NO_PROGRAMS });
    expect(panel().querySelector('form')).toBeNull();
    expect(text(panel())).toContain('Create a league or program first to invite a manager.');
    expect(panel().querySelector('a')!.getAttribute('href')).toContain('/leagues#create-league');
  });

  describe('archived programs', () => {
    const OLD_LEAGUES = LEAGUES.map((league) => ({ ...league, status: 'archived' }));
    const OLD_CAMP = { ...CAMPS[0], name: 'Old Camp', status: 'archived' };

    it('are not offered', async () => {
      await open({
        lists: {
          'leagues:listForAdmin': [LEAGUES[0], ...OLD_LEAGUES.slice(1)],
          'camps:listForOrganization': [OLD_CAMP, CAMPS[1]],
        },
      });
      const names = ['#leagues', '#camps'].map((group) =>
        [...panel().querySelectorAll(`${group} label`)].map((label) => text(label)),
      );
      expect(names).toEqual([['Coed 7v7 Rec'], ['Fall Break Camp']]);
      expect(text(panel())).not.toContain('archived');
    });

    it('alone are nothing to run', async () => {
      const lists = {
        ...NO_PROGRAMS,
        'leagues:listForAdmin': OLD_LEAGUES,
        'camps:listForOrganization': [OLD_CAMP],
      };
      await open({ as: 'admin', lists });
      expect(text(panel())).toContain('Create a league or program first to invite a manager.');
    });
  });

  it('with nothing to run, an owner still invites an owner or an admin', async () => {
    await open({ as: 'owner', lists: NO_PROGRAMS });
    expect(o.find<HTMLInputElement>('#role-assigned')!.disabled).toBe(true);
    expect(o.find<HTMLInputElement>('#role-owner')!.disabled).toBe(false);
    expect(o.find<HTMLInputElement>('#role-admin')!.checked).toBe(true);
  });
});
