import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import { ConvexOfflineError } from '../../core/data/convex';
import { COASTAL, text } from './testing/admin-harness';
import { CAMPS, LEAGUES, MEMBERS } from './testing/staff-fixtures';
import { clearOverlays, LIST_MEMBERS, openStaff, type StaffPage } from './testing/staff-page';

const SET_ROLE = 'memberships:setRole';
const REMOVE = 'memberships:remove';
const LIST_LEAGUES = 'leagues:listForAdmin';

const [LUIS, MAYA, PRIYA] = MEMBERS;
const JUNIOR_CAMP = { type: 'camp', name: CAMPS[0].name, slug: CAMPS[0].slug };
const CLINIC = { type: 'training', name: 'Tuesday Serving Clinic', slug: 'tuesday-serving-clinic' };
const person = (membershipId: string, name: string, more: object = {}) => ({
  ...{ membershipId, name, email: `${membershipId}@example.com`, role: 'assigned', isYou: false },
  ...{ leagueNames: [], leagueIds: [], programIds: [], ...more },
});
const OWEN = person('mem_owen', 'Owen Pike', { role: 'owner' });
const DANA = person('mem_dana', 'Dana Ruiz', {
  ...{ campNames: [JUNIOR_CAMP.name], programIds: ['pg_junior'], coaches: [JUNIOR_CAMP, CLINIC] },
});
const COLE = person('mem_cole', 'Cole Reyes', { coaches: [CLINIC] });
const NOA = person('mem_noa', 'Noa Lind');
const STAFF = [LUIS, MAYA, PRIYA, OWEN, DANA, COLE, NOA];
const withPriya = (more: object) => STAFF.map((row) => (row === PRIYA ? { ...row, ...more } : row));
const NEEDS_ONE = 'Choose at least one league, tournament, camp, or training program.';
const PRIYA_FROM = {
  ...{ membershipId: 'mem_3', fromRole: 'assigned' },
  fromAssignments: { leagueIds: ['lg_4s', 'lg_2s'], programIds: [] },
};

describe('AdminStaff: the member panel', () => {
  let o: StaffPage;
  afterEach(() => {
    vi.restoreAllMocks();
    clearOverlays();
  });

  type Options = Parameters<typeof openStaff>[0];
  async function open({ members = STAFF, ...options }: Options & { members?: unknown[] } = {}) {
    o = await openStaff({ ...options, lists: { [LIST_MEMBERS]: members, ...options.lists } });
  }
  async function openPanel(id: string, options?: Parameters<typeof open>[0]) {
    await open(options);
    await o.openRow(id);
  }

  const panel = () => o.find('#member-access');
  const dialog = () => o.find('[role="alertdialog"]');
  const radio = (role: string) => o.find<HTMLInputElement>(`#member-role-${role}`);
  const roles = () => [...panel()!.querySelectorAll('hlm-radio-group label')].map((l) => text(l));
  const chosenRole = () =>
    panel()!.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.id;
  const boxes = () => [...panel()!.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')];
  const labelOf = (box: HTMLElement) => text(o.find(`label[for="${box.id}"]`));
  const checked = () =>
    boxes()
      .filter((box) => box.getAttribute('aria-checked') === 'true')
      .map(labelOf);
  const alert = () => panel()!.querySelector<HTMLElement>('[role="alert"][data-slot="alert"]');
  const removeButton = () => o.button('Remove from staff', panel()!);
  const notice = () =>
    o
      .find('#members-heading')!
      .closest('section')!
      .querySelector('[data-slot="save-status"] > div')!;

  async function choose(role: string) {
    const input = radio(role)!;
    input.checked = true;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await o.flush();
  }
  const toggle = async (name: string) => o.press(boxes().find((box) => labelOf(box) === name));
  const save = () => o.press(panel()?.querySelector<HTMLElement>('button[type="submit"]'));
  const cancel = () => o.press(o.button('Cancel', panel()!));

  describe('opening and closing', () => {
    it('opens on the person with their role chosen and their programs checked', async () => {
      await openPanel('mem_3');
      expect(text(panel()!.querySelector('h2'))).toBe('Priya Natarajan');
      expect(text(panel()!.querySelector('h2 + p'))).toBe('priya.natarajan@example.com');
      expect(chosenRole()).toBe('member-role-assigned');
      expect(checked()).toEqual(['Sunday Reverse Coed 4s', 'Thursday Night Coed 2s']);
      expect(o.path()).toBe('?member=mem_3');
    });

    const closers: [string, () => Promise<void>][] = [
      ['Escape', () => o.escape()],
      ['Cancel', () => cancel()],
      ['Close', () => o.press(o.find('button[aria-label="Close"]'))],
      ['Back', () => o.back()],
    ];
    for (const [name, close] of closers) {
      it(`${name} closes it, focus returns to the row, and the address is the list’s again`, async () => {
        await openPanel('mem_3');
        await toggle('Coed 7v7 Rec');
        await close();
        expect(panel()).toBeNull();
        expect(document.activeElement).toBe(o.row('mem_3'));
        expect(o.path()).toBe('');
        expect(o.calls()).toEqual([]);
      });
    }

    it('forgets what was chosen when it closes', async () => {
      await openPanel('mem_3');
      await toggle('Coed 7v7 Rec');
      await cancel();
      await o.openRow('mem_3');
      expect(checked()).toEqual(['Sunday Reverse Coed 4s', 'Thursday Night Coed 2s']);
    });

    it('adds one step to the history, so closing leaves nothing for Forward to repeat but the panel', async () => {
      await openPanel('mem_3');
      await o.back();
      await o.forward();
      expect(text(panel()!.querySelector('h2'))).toBe('Priya Natarajan');
      expect(o.path()).toBe('?member=mem_3');
    });

    it('opened by its address, shows the person once the list answers and gives the row focus on closing', async () => {
      await open({ at: '?member=mem_3', lists: { [LIST_MEMBERS]: undefined } });
      expect(panel()).toBeNull();
      expect(o.path()).toBe('?member=mem_3');
      await o.emit(LIST_MEMBERS, STAFF);
      expect(text(panel()!.querySelector('h2'))).toBe('Priya Natarajan');
      await cancel();
      expect(panel()).toBeNull();
      expect(o.path()).toBe('');
      expect(document.activeElement).toBe(o.row('mem_3'));
    });

    it('an address that names nobody shows the list and goes from the address bar', async () => {
      await open({ at: '?member=mem_nobody' });
      expect(panel()).toBeNull();
      expect(o.row('mem_3')).not.toBeNull();
      expect(o.path()).toBe('');
    });
  });

  describe('the roles to choose from', () => {
    it('gives an owner every role, with Coach only for someone who coaches', async () => {
      await openPanel('mem_3');
      expect(roles()).toEqual(['Owner', 'Admin', 'Manager']);
      await cancel();
      await o.openRow('mem_dana');
      expect(roles()).toEqual(['Owner', 'Admin', 'Manager', 'Coach only']);
    });

    it('gives an admin no Owner or Admin, says one role as text, and says whom to ask', async () => {
      await openPanel('mem_3', { as: 'admin' });
      expect(panel()!.querySelector('input[type="radio"]')).toBeNull();
      expect(text(o.find('#member-role'))).toBe(
        'RoleManagerRuns only the leagues, tournaments, camps, and training programs you choose.Ask an owner to make them an owner or admin.',
      );
      await cancel();
      await o.openRow('mem_dana');
      expect(roles()).toEqual(['Manager', 'Coach only']);
      expect(text(panel())).toContain('Ask an owner to make them an owner or admin.');
    });

    it('opens a coach who manages nothing on Coach only, and no access on Manager with nothing checked', async () => {
      await openPanel('mem_cole');
      expect(chosenRole()).toBe('member-role-coach');
      expect(boxes()).toEqual([]);
      await cancel();
      await o.openRow('mem_noa');
      expect(chosenRole()).toBe('member-role-assigned');
      expect(checked()).toEqual([]);
    });

    it('lists what a coach coaches, each linked to where that changes', async () => {
      await openPanel('mem_dana');
      const links = [...panel()!.querySelectorAll('app-staff-coaching a')];
      expect(links.map((link) => [text(link), link.getAttribute('href')])).toEqual([
        [
          'Junior Beach Volleyball Camp',
          `/app/organizations/${COASTAL.slug}/camps/junior-beach-volleyball-camp#coaches`,
        ],
        [
          'Tuesday Serving Clinic',
          `/app/organizations/${COASTAL.slug}/training/tuesday-serving-clinic#coaches`,
        ],
      ]);
      const coaching = text(panel()!.querySelector('app-staff-coaching'));
      expect(coaching).toMatch(/^Coach of/);
      expect(coaching).toContain('Coaches are added on the page of the camp or training program.');
    });

    it('says nothing about coaching for someone who coaches nothing', async () => {
      await open();
      for (const id of ['mem_1', 'mem_2', 'mem_3', 'mem_noa']) {
        await o.openRow(id);
        expect(text(panel()!.querySelector('app-staff-coaching'))).toBe('');
        expect(text(panel())).not.toContain('Coaches are added');
        await o.escape();
      }
    });

    it('reads as text, with no Save or Remove, on a row the viewer cannot change', async () => {
      const cases: [string, unknown[], string, string][] = [
        ['owner', STAFF, 'mem_2', "You can't change your own role. Another owner can change it."],
        [
          'owner',
          [MAYA, PRIYA],
          'mem_2',
          "You can't change your own role. Make someone else an owner first.",
        ],
        [
          'admin',
          [{ ...LUIS, isYou: true }, OWEN],
          'mem_1',
          "You can't change your own role. Ask an owner to change it.",
        ],
        ['admin', STAFF, 'mem_1', 'Only an owner can change this.'],
        ['admin', STAFF, 'mem_owen', 'Only an owner can change this.'],
      ];
      await open();
      for (const [viewer, members, id, sentence] of cases) {
        await o.emit(LIST_MEMBERS, members);
        await o.emit('organizations:getAdminContext', { ...COASTAL, role: viewer });
        await o.openRow(id);
        expect(text(panel())).toContain(sentence);
        expect(panel()!.querySelector('form, input, [role="checkbox"]')).toBeNull();
        expect(removeButton()).toBeUndefined();
        await o.escape();
      }
    });

    it('lets an admin change and remove managers and coaches', async () => {
      await open({ as: 'admin' });
      for (const id of ['mem_3', 'mem_dana', 'mem_cole']) {
        await o.openRow(id);
        expect(o.button('Save', panel()!)).toBeDefined();
        expect(removeButton()).toBeDefined();
        await cancel();
      }
    });
  });

  describe('saving', () => {
    it('sends one change with the role, the programs, and the ones the page read', async () => {
      await openPanel('mem_3');
      await toggle('Thursday Night Coed 2s');
      await toggle('Fall Break Camp');
      await save();
      expect(o.calls()).toEqual([
        [
          SET_ROLE,
          { ...PRIYA_FROM, role: 'assigned', leagueIds: ['lg_4s'], programIds: ['pg_fall'] },
        ],
      ]);
      expect(text(panel()!.querySelector('button[type="submit"]'))).toBe('Saving…');
      await save();
      await o.escape();
      await cancel();
      expect(panel()).not.toBeNull();
      expect(o.calls()).toHaveLength(1);
    });

    it('sends no programs for a role that needs none', async () => {
      await openPanel('mem_3');
      await choose('admin');
      expect(boxes()).toEqual([]);
      await save();
      expect(o.calls()).toEqual([
        [SET_ROLE, { ...PRIYA_FROM, role: 'admin', leagueIds: [], programIds: [] }],
      ]);
    });

    it('keeps the programs checked while another role is looked at', async () => {
      await openPanel('mem_3');
      await choose('admin');
      await choose('assigned');
      expect(checked()).toEqual(['Sunday Reverse Coed 4s', 'Thursday Night Coed 2s']);
    });

    it('closes and sends nothing when nothing changed', async () => {
      await openPanel('mem_3');
      await toggle('Coed 7v7 Rec');
      await toggle('Coed 7v7 Rec');
      await save();
      expect(panel()).toBeNull();
      expect(o.calls()).toEqual([]);
      expect(document.activeElement).toBe(o.row('mem_3'));
    });

    it('closes on success, says it in the row, and gives the row focus', async () => {
      await openPanel('mem_3');
      await choose('admin');
      await save();
      await o.emit(LIST_MEMBERS, withPriya({ role: 'admin', leagueNames: [], leagueIds: [] }));
      expect(panel()).not.toBeNull();
      expect(text(panel())).not.toContain('Someone else');
      await o.resolve(0);
      expect(panel()).toBeNull();
      expect(o.path()).toBe('');
      expect(document.activeElement).toBe(o.row('mem_3'));
      expect(o.summary('mem_3')).toBe('Admin');
      expect(text(o.row('mem_3').closest('li')!.querySelector('[role="status"]'))).toBe(
        'Priya Natarajan is now an admin.Undo',
      );
    });

    it('Undo puts back the role and the programs, from what was saved', async () => {
      await openPanel('mem_3');
      await choose('admin');
      await save();
      await o.resolve(0);
      await o.press(o.button('Undo'));
      expect(o.calls()[1]).toEqual([
        SET_ROLE,
        {
          ...{ membershipId: 'mem_3', fromRole: 'admin', role: 'assigned' },
          ...{ leagueIds: ['lg_4s', 'lg_2s'], programIds: [] },
          fromAssignments: { leagueIds: [], programIds: [] },
        },
      ]);
      await o.resolve(1);
      expect(text(notice())).toBe('Priya Natarajan is a manager again.');
    });

    it('the reply to an Undo takes focus only from Undo', async () => {
      for (const isElsewhere of [false, true]) {
        await openPanel('mem_3');
        await choose('admin');
        await save();
        await o.resolve(0);
        await o.press(o.button('Undo'));
        if (isElsewhere) o.row('mem_1').focus();
        await o.resolve(1);
        const said = notice().contains(document.activeElement);
        expect([said, document.activeElement === o.row('mem_1')]).toEqual([
          !isElsewhere,
          isElsewhere,
        ]);
        TestBed.resetTestingModule();
        clearOverlays();
      }
    });

    it('a manager who becomes a coach only runs nothing, and Undo gives it back', async () => {
      await openPanel('mem_dana');
      await choose('coach');
      await save();
      expect(o.calls()).toEqual([
        [
          SET_ROLE,
          {
            ...{ membershipId: 'mem_dana', fromRole: 'assigned', role: 'assigned' },
            ...{ leagueIds: [], programIds: [] },
            fromAssignments: { leagueIds: [], programIds: ['pg_junior'] },
          },
        ],
      ]);
      await o.resolve(0);
      expect(text(notice())).toBe('Dana Ruiz is now a coach.Undo');
      await o.press(o.button('Undo'));
      expect(o.calls()[1][1]).toMatchObject({ role: 'assigned', programIds: ['pg_junior'] });
      await o.resolve(1);
      expect(text(notice())).toBe('Dana Ruiz is a manager again.');
    });

    it('an Undo the server refuses says why and goes', async () => {
      await openPanel('mem_3');
      await toggle('Coed 7v7 Rec');
      await save();
      await o.resolve(0);
      expect(text(notice())).toBe("Priya Natarajan's leagues and programs are saved.Undo");
      await o.press(o.button('Undo'));
      await o.reject(1, new ConvexError({ code: 'assignmentsChanged' }));
      expect(text(notice())).toContain(
        "This can't be undone. What Priya Natarajan runs was changed by someone else.",
      );
      expect(o.button('Undo')).toBeUndefined();
    });

    it('opened during its Undo, waits for it and starts from what it restored', async () => {
      for (const isListFirst of [true, false]) {
        await openPanel('mem_3');
        await choose('admin');
        await save();
        await o.emit(LIST_MEMBERS, withPriya({ role: 'admin', leagueNames: [], leagueIds: [] }));
        await o.resolve(0);
        await o.press(o.button('Undo'));
        await o.openRow('mem_3');
        expect(text(panel()!.querySelector('[role="status"]'))).toBe('Undoing the last change…');
        expect(panel()!.querySelector('form')).toBeNull();
        if (isListFirst) await o.emit(LIST_MEMBERS, STAFF);
        else o.subscription(LIST_MEMBERS)!.emit(STAFF);
        await o.resolve(1);
        expect(chosenRole()).toBe('member-role-assigned');
        expect(checked()).toEqual(['Sunday Reverse Coed 4s', 'Thursday Night Coed 2s']);
        expect(text(panel())).not.toContain('Someone else');
        expect(panel()!.contains(document.activeElement)).toBe(true);
        TestBed.resetTestingModule();
        clearOverlays();
      }
    });

    it('opens another person at once during an Undo', async () => {
      await openPanel('mem_3');
      await choose('admin');
      await save();
      await o.resolve(0);
      await o.press(o.button('Undo'));
      await o.openRow('mem_dana');
      expect(chosenRole()).toBe('member-role-assigned');
    });

    it('offers no Undo to someone who had no access, which nobody can be given', async () => {
      await openPanel('mem_noa');
      await toggle('Coed 7v7 Rec');
      await save();
      await o.resolve(0);
      expect(text(notice())).toBe("Noa Lind's leagues and programs are saved.");
    });

    it('sends what someone runs past the lists, which has no check box', async () => {
      await openPanel('mem_3', {
        lists: { [LIST_LEAGUES]: LEAGUES.filter(({ leagueId }) => leagueId !== 'lg_2s') },
      });
      await toggle('Coed 7v7 Rec');
      await save();
      expect(o.calls()[0][1]).toMatchObject({ leagueIds: ['lg_7v7', 'lg_4s', 'lg_2s'] });
    });

    it('checks the only program there is for someone made a manager', async () => {
      await openPanel('mem_1', {
        lists: {
          [LIST_LEAGUES]: [LEAGUES[0]],
          'tournaments:listForOrganization': [],
          'camps:listForOrganization': [],
          'trainings:listForOrganization': [],
        },
      });
      await choose('assigned');
      expect(checked()).toEqual(['Coed 7v7 Rec']);
    });
  });

  describe('a manager with nothing chosen', () => {
    for (const [who, id] of [
      ['with no access', 'mem_noa'],
      ['who only coaches', 'mem_cole'],
    ]) {
      it(`${who}: says so under the check boxes, focuses the first, and sends nothing`, async () => {
        await openPanel(id);
        await choose('assigned');
        await save();
        expect(text(o.find('#member-leagues-error'))).toBe(NEEDS_ONE);
        expect(document.activeElement).toBe(boxes()[0]);
        expect(o.calls()).toEqual([]);
      });
    }
  });

  describe('a change that fails', () => {
    const failures: [string, Error, string][] = [
      [
        'roleChanged',
        new ConvexError({ code: 'roleChanged' }),
        "Priya Natarajan's role was changed by someone else.",
      ],
      [
        'assignmentsChanged',
        new ConvexError({ code: 'assignmentsChanged' }),
        'What Priya Natarajan runs was changed by someone else.',
      ],
      [
        'assignmentGone',
        new ConvexError({ code: 'assignmentGone' }),
        'One of the leagues or programs no longer exists.',
      ],
      ['a server error', new Error('secret'), 'Nothing has changed for Priya Natarajan.'],
      ['no connection', new ConvexOfflineError(), "You're offline. Nothing was sent."],
    ];
    for (const [name, failure, says] of failures) {
      it(`${name}: the panel stays with what was chosen, and its alert takes focus`, async () => {
        await openPanel('mem_3');
        await toggle('Coed 7v7 Rec');
        await save();
        await o.reject(0, failure);
        expect(text(alert())).toContain(says);
        expect(text(panel())).not.toContain('secret');
        expect(document.activeElement).toBe(alert());
        expect(checked()).toEqual([
          'Coed 7v7 Rec',
          'Sunday Reverse Coed 4s',
          'Thursday Night Coed 2s',
        ]);
        await save();
        expect(o.calls()).toHaveLength(2);
      });
    }

    it('someone who coaches nothing any more cannot be a coach only, and the panel says so', async () => {
      await openPanel('mem_dana');
      await choose('coach');
      await save();
      await o.reject(0, new ConvexError({ code: 'leaguesEmpty' }));
      expect(text(alert())).toContain('Dana Ruiz no longer coaches anything.');
      expect(chosenRole()).toBe('member-role-coach');
    });

    it('offline, Save is dimmed but answers with an alert, and sends nothing', async () => {
      await openPanel('mem_3');
      await toggle('Coed 7v7 Rec');
      await o.online(false);
      expect(o.button('Save', panel()!)!.getAttribute('aria-disabled')).toBe('true');
      await save();
      expect(text(alert())).toContain("You're offline.");
      expect(document.activeElement).toBe(alert());
      expect(o.calls()).toEqual([]);
    });
  });

  describe('a change by someone else while the panel is open', () => {
    it('keeps what was chosen, says what they have now, and saves from there', async () => {
      await openPanel('mem_3');
      await toggle('Coed 7v7 Rec');
      await o.emit(
        LIST_MEMBERS,
        withPriya({ leagueNames: ['Coed 7v7 Rec'], leagueIds: ['lg_7v7'] }),
      );
      expect(text(o.find('[data-slot="changed-elsewhere"]'))).toBe(
        'Someone else just changed this. Now: Manager of Coed 7v7 Rec. What you chose is still here, and Save applies it.',
      );
      expect(checked()).toHaveLength(3);
      await save();
      expect(o.calls()[0][1]).toEqual({
        ...{ membershipId: 'mem_3', fromRole: 'assigned', role: 'assigned' },
        ...{ leagueIds: ['lg_7v7', 'lg_4s', 'lg_2s'], programIds: [] },
        fromAssignments: { leagueIds: ['lg_7v7'], programIds: [] },
      });
    });

    it('says nothing when another person changes', async () => {
      await openPanel('mem_3');
      await o.emit(
        LIST_MEMBERS,
        STAFF.map((row) => (row === NOA ? { ...NOA, role: 'admin' } : row)),
      );
      expect(text(o.find('[data-slot="changed-elsewhere"]'))).toBe('');
    });

    describe('that leaves an admin nothing to change', () => {
      const NOW_ADMIN = { role: 'admin', leagueNames: [], leagueIds: [] };
      const SAYS = 'Someone else just changed this. Now: Admin. Only an owner can change this.';
      const news = () => o.find('[data-slot="changed-elsewhere"]')!;
      async function expectReadOnlyWithFocus() {
        expect(text(news())).toBe(SAYS);
        expect(panel()!.querySelector('form')).toBeNull();
        expect(removeButton()).toBeUndefined();
        expect(news().contains(document.activeElement)).toBe(true);
        await o.escape();
        expect(panel()).toBeNull();
        expect(document.activeElement).toBe(o.row('mem_3'));
      }

      it('says so, takes the focus that was in the form, and still closes with Escape', async () => {
        await openPanel('mem_3', { as: 'admin' });
        o.button('Save', panel()!)!.focus();
        await o.emit(LIST_MEMBERS, withPriya(NOW_ADMIN));
        await expectReadOnlyWithFocus();
      });

      it('leaves focus on Close, which is still there', async () => {
        await openPanel('mem_3', { as: 'admin' });
        const close = o.find('button[aria-label="Close"]')!;
        close.focus();
        await o.emit(LIST_MEMBERS, withPriya(NOW_ADMIN));
        expect(text(news())).toBe(SAYS);
        expect(document.activeElement).toBe(close);
      });

      it('closes the question about a removal, and says so in the panel', async () => {
        await openPanel('mem_3', { as: 'admin' });
        await o.press(removeButton());
        await o.emit(LIST_MEMBERS, withPriya(NOW_ADMIN));
        expect(dialog()).toBeNull();
        await expectReadOnlyWithFocus();
      });

      it('says so while the viewer’s own save is on its way, and when that is refused', async () => {
        await openPanel('mem_3', { as: 'admin' });
        await toggle('Coed 7v7 Rec');
        await save();
        await o.emit(LIST_MEMBERS, withPriya(NOW_ADMIN));
        expect(text(news())).toBe(SAYS);
        await o.reject(0, new ConvexError({ code: 'roleChanged' }));
        await expectReadOnlyWithFocus();
      });

      it('gives the choices back when the change is undone', async () => {
        await openPanel('mem_3', { as: 'admin' });
        await toggle('Coed 7v7 Rec');
        await o.emit(LIST_MEMBERS, withPriya(NOW_ADMIN));
        await o.emit(LIST_MEMBERS, STAFF);
        expect(checked()).toHaveLength(3);
        expect(news().contains(document.activeElement)).toBe(true);
      });
    });

    it('says the person is gone, with only Close', async () => {
      await openPanel('mem_3');
      await o.emit(
        LIST_MEMBERS,
        STAFF.filter((row) => row !== PRIYA),
      );
      expect(text(alert())).toContain('Priya Natarajan is no longer on the staff.');
      expect(panel()!.querySelector('form')).toBeNull();
      await o.press(o.button('Close', panel()!));
      expect(panel()).toBeNull();
      expect(o.path()).toBe('');
      expect(document.activeElement).toBe(o.find('#members-heading'));
    });
  });

  describe('Back during a save', () => {
    it('closes the panel, and the result shows on the page', async () => {
      await openPanel('mem_3');
      await choose('admin');
      await save();
      await o.back();
      expect(panel()).toBeNull();
      await o.resolve(0);
      expect(text(notice())).toBe('Priya Natarajan is now an admin.Undo');
    });

    const REFUSED = new ConvexError({ code: 'roleChanged' });
    const pageAlert = () => o.find('main [role="alert"]');

    it('shows a failure on the page with focus, and says to open the person again', async () => {
      await openPanel('mem_3');
      await choose('admin');
      await save();
      await o.back();
      await o.reject(0, REFUSED);
      expect(text(pageAlert())).toBe(
        "Priya Natarajan's access could not be changed. Priya Natarajan's role was changed by someone else. Open Priya Natarajan again to see what they have now.",
      );
      expect(document.activeElement).toBe(pageAlert());
    });

    it('shows a failed removal the same way', async () => {
      await openPanel('mem_3');
      await o.press(removeButton());
      await o.press(o.button('Remove from staff', dialog()!));
      await o.back();
      expect([panel(), dialog()]).toEqual([null, null]);
      await o.reject(0, REFUSED);
      expect(text(pageAlert())).toBe(
        "Priya Natarajan could not be removed. Priya Natarajan's role was changed by someone else. Open Priya Natarajan again to see what they have now.",
      );
      expect(document.activeElement).toBe(pageAlert());
    });

    it('a failure leaves focus on another control, and in the panel of another person', async () => {
      await openPanel('mem_3');
      await choose('admin');
      await save();
      await o.back();
      o.row('mem_1').focus();
      await o.reject(0, REFUSED);
      expect(pageAlert()).not.toBeNull();
      expect(document.activeElement).toBe(o.row('mem_1'));
      await o.openRow('mem_3');
      await choose('admin');
      await save();
      expect(pageAlert()).toBeNull();
      await o.back();
      await o.openRow('mem_dana');
      await o.reject(1, REFUSED);
      expect(pageAlert()).not.toBeNull();
      expect(alert()).toBeNull();
      expect(panel()!.contains(document.activeElement)).toBe(true);
    });

    it('a removal that fails after the person was opened again says so in that panel', async () => {
      await openPanel('mem_3');
      await o.press(removeButton());
      await o.press(o.button('Remove from staff', dialog()!));
      await o.back();
      await o.openRow('mem_3');
      await o.reject(0, REFUSED);
      expect(text(alert())).toContain('Priya Natarajan could not be removed.');
      expect(pageAlert()).toBeNull();
    });
  });

  describe('the lists of leagues and programs', () => {
    it('a list that fails takes away only the choices under Manager', async () => {
      await openPanel('mem_3', { lists: { [LIST_LEAGUES]: undefined } });
      expect(text(panel())).toContain('Loading the leagues.');
      o.subscription(LIST_LEAGUES)!.fail(new Error('secret'));
      await o.flush();
      expect(text(alert())).toBe(
        'The leagues could not be loaded. Check your connection and try again.',
      );
      await choose('admin');
      expect(alert()).toBeNull();
      await save();
      expect(o.calls()[0][1]).toMatchObject({ role: 'admin' });
    });

    it('with nothing to run, says to create a league first', async () => {
      await openPanel('mem_1', {
        lists: {
          [LIST_LEAGUES]: [],
          'tournaments:listForOrganization': [],
          'camps:listForOrganization': [],
          'trainings:listForOrganization': [],
        },
      });
      await choose('assigned');
      expect(text(panel())).toContain('Create a league first to make someone a manager.');
      expect(o.button('Save', panel()!)!.getAttribute('aria-disabled')).toBe('true');
      await save();
      expect(o.calls()).toEqual([]);
    });
  });

  describe('archived programs', () => {
    const OLD = { ...LEAGUES[0], leagueId: 'lg_old', name: 'Old League', status: 'archived' };
    const GONE = { ...OLD, leagueId: 'lg_gone', name: 'Gone League' };
    const OLD_CAMP = { ...CAMPS[0], programId: 'pg_old', name: 'Old Camp', status: 'archived' };
    const lists = {
      [LIST_LEAGUES]: [...LEAGUES, OLD, GONE],
      'camps:listForOrganization': [...CAMPS, OLD_CAMP],
    };
    const members = withPriya({ leagueIds: ['lg_7v7', 'lg_old'], programIds: ['pg_old'] });

    it('are offered only to the manager who has them, marked, and are kept by a save', async () => {
      await openPanel('mem_3', { members, lists });
      expect(checked()).toEqual(['Coed 7v7 Rec', 'Old League (archived)', 'Old Camp (archived)']);
      expect(text(panel())).not.toContain('Gone League');
      await toggle('Coed 7v7 Rec');
      await save();
      expect(o.calls()[0][1]).toMatchObject({ leagueIds: ['lg_old'], programIds: ['pg_old'] });
    });

    it('can be taken away, and stay in reach until that is saved', async () => {
      await openPanel('mem_3', { members, lists });
      await toggle('Old League (archived)');
      expect(boxes().map(labelOf)).toContain('Old League (archived)');
      await save();
      expect(o.calls()[0][1]).toMatchObject({ leagueIds: ['lg_7v7'], programIds: ['pg_old'] });
    });

    it('are not offered to someone made a manager', async () => {
      await openPanel('mem_1', { members, lists });
      await choose('assigned');
      expect(boxes().map(labelOf)).toContain('Coed 7v7 Rec');
      expect(text(panel())).not.toContain('archived');
    });

    it('are not the one program checked for someone made a manager, nor something to run', async () => {
      const onlyArchived = {
        [LIST_LEAGUES]: [OLD],
        'tournaments:listForOrganization': [],
        'camps:listForOrganization': [OLD_CAMP],
        'trainings:listForOrganization': [],
      };
      await openPanel('mem_1', { members, lists: onlyArchived });
      await choose('assigned');
      expect(boxes()).toEqual([]);
      expect(text(panel())).toContain('Create a league first to make someone a manager.');
    });
  });

  describe('removing someone', () => {
    async function askToRemove(id = 'mem_3') {
      await openPanel(id);
      await o.press(removeButton());
    }
    const confirm = () => o.press(o.button('Remove from staff', dialog()!));

    it('names the person and what ends, and what stays of a coach', async () => {
      await askToRemove('mem_dana');
      expect(text(dialog()!.querySelector('h2'))).toBe('Remove Dana Ruiz from the staff?');
      expect(text(dialog())).toContain(
        'Their access ends at once. To bring them back, invite them again.',
      );
      expect(text(dialog())).toContain(
        'Their name stays as a coach of Junior Beach Volleyball Camp and Tuesday Serving Clinic, where you can remove it.',
      );
    });

    it('Cancel and Escape close only the dialog, change nothing, and return focus', async () => {
      await askToRemove();
      expect(text(dialog())).not.toContain('coach');
      await o.press(o.button('Cancel', dialog()!));
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(removeButton());
      await o.press(removeButton());
      await o.escape();
      expect(dialog()).toBeNull();
      expect(panel()).not.toBeNull();
      expect(document.activeElement).toBe(removeButton());
      expect(o.calls()).toEqual([]);
    });

    it('closes the panel, says so above the list, and focuses that, though the row is still there', async () => {
      await askToRemove();
      await confirm();
      expect(o.calls()).toEqual([[REMOVE, { membershipId: 'mem_3', fromRole: 'assigned' }]]);
      expect(text(dialog())).toContain('Removing…');
      await o.resolve(0);
      expect(dialog()).toBeNull();
      expect(panel()).toBeNull();
      expect(o.path()).toBe('');
      expect(text(notice())).toBe('Priya Natarajan is no longer on the staff.');
      expect(notice().contains(document.activeElement)).toBe(true);
      await o.emit(
        LIST_MEMBERS,
        STAFF.filter((row) => row !== PRIYA),
      );
      expect(text(notice())).toBe('Priya Natarajan is no longer on the staff.');
      expect(notice().contains(document.activeElement)).toBe(true);
    });

    it('never calls the viewer’s own removal someone else’s', async () => {
      await askToRemove();
      await confirm();
      await o.emit(
        LIST_MEMBERS,
        STAFF.filter((row) => row !== PRIYA),
      );
      expect(document.body.textContent).not.toContain('Someone else');
      await o.resolve(0);
      expect(text(notice())).toBe('Priya Natarajan is no longer on the staff.');
    });

    it('replaces an earlier Undo for the same person', async () => {
      await openPanel('mem_3');
      await choose('admin');
      await save();
      await o.resolve(0);
      expect(o.button('Undo')).toBeDefined();
      expect(o.path()).toBe('');
      await o.flush();
      await o.openRow('mem_3');
      await o.press(removeButton());
      await confirm();
      await o.resolve(1);
      expect(o.button('Undo')).toBeUndefined();
    });

    it('a refusal stays in the dialog with focus, and the next press sends the role they have now', async () => {
      await askToRemove();
      await confirm();
      await o.emit(LIST_MEMBERS, withPriya({ role: 'admin', leagueNames: [], leagueIds: [] }));
      await o.reject(0, new ConvexError({ code: 'roleChanged' }));
      const failure = dialog()!.querySelector('[role="alert"]');
      expect(text(failure)).toContain("Priya Natarajan's role was changed by someone else.");
      expect(document.activeElement).toBe(failure);
      await confirm();
      expect(o.calls()[1]).toEqual([REMOVE, { membershipId: 'mem_3', fromRole: 'admin' }]);
    });

    it('offline, sends nothing and says so in the dialog', async () => {
      await askToRemove();
      await o.online(false);
      await confirm();
      expect(o.calls()).toEqual([]);
      expect(text(dialog()!.querySelector('[role="alert"]'))).toContain("You're offline.");
    });

    it('closes the dialog when someone else removed the person first', async () => {
      await askToRemove();
      await o.emit(
        LIST_MEMBERS,
        STAFF.filter((row) => row !== PRIYA),
      );
      expect(dialog()).toBeNull();
      expect(text(alert())).toContain('Priya Natarajan is no longer on the staff.');
      expect(document.activeElement).toBe(alert());
    });
  });
});
