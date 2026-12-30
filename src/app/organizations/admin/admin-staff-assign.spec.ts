import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import { ROLE_CHANGE_MESSAGES } from '../../../../convex/lib/roleChange';
import { ConvexOfflineError } from '../../core/data/convex';
import { expectPendingSpinner } from '../../ui/testing/spinner';
import { AdminArea } from './admin-area';
import { AdminStaff } from './admin-staff';
import { OUTLINE_BUTTON } from './button-classes';
import { adminRoutes, COASTAL, GET_ADMIN_CONTEXT, openAdmin, text } from './testing/admin-harness';

const ROUTES = adminRoutes(AdminArea, [{ path: 'staff', component: AdminStaff }]);
const URL = `/app/organizations/${COASTAL.slug}/staff`;
const LIST_MEMBERS = 'memberships:listForOrganization';
const LIST_LEAGUES = 'leagues:listForAdmin';
const LIST_TOURNAMENTS = 'tournaments:listForOrganization';
const LIST_CAMPS = 'camps:listForOrganization';
const LIST_TRAINING = 'trainings:listForOrganization';
const SET_ROLE = 'memberships:setRole';
const tokens = (value: string) => value.split(' ').sort();

const DANA = {
  membershipId: 'mem_dana',
  name: 'Dana Whitlock',
  email: 'dana.whitlock@example.com',
  role: 'assigned',
  leagueNames: ['Coed 7v7 Rec'],
  leagueIds: ['lg_7v7'],
  isYou: false,
};
const LUIS = {
  membershipId: 'mem_luis',
  name: 'Luis Herrera',
  email: 'luis.herrera@example.com',
  role: 'admin',
  leagueNames: [],
  isYou: false,
};
const MAYA = {
  membershipId: 'mem_maya',
  name: 'Maya Okafor',
  email: 'maya.okafor@example.com',
  role: 'admin',
  leagueNames: [],
  isYou: true,
};
const PRIYA = {
  membershipId: 'mem_priya',
  name: 'Priya Natarajan',
  email: 'priya.natarajan@example.com',
  role: 'assigned',
  leagueNames: ['Sunday Reverse Coed 4s'],
  leagueIds: ['lg_4s'],
  tournamentNames: ['Gulf Coast Beach Open'],
  programIds: ['pg_gulf'],
  isYou: false,
};
const MEMBERS = [DANA, LUIS, MAYA, PRIYA];

const LEAGUES = [
  { leagueId: 'lg_7v7', name: 'Coed 7v7 Rec', slug: 'coed-7v7-rec', status: 'published' },
  { leagueId: 'lg_4s', name: 'Sunday Reverse Coed 4s', slug: 'sunday-4s', status: 'draft' },
];
const TOURNAMENTS = [
  { tournamentId: 'tn_gulf', programId: 'pg_gulf', name: 'Gulf Coast Beach Open', slug: 'gulf' },
];
const CAMPS = [
  { campId: 'cp_junior', programId: 'pg_junior', name: 'Junior Camp', slug: 'junior-camp' },
];
const EMPTY_MESSAGE = 'Choose at least one league, season, tournament, or camp.';

const PRIYA_CHANGED = {
  ...PRIYA,
  leagueNames: ['Coed 7v7 Rec', 'Sunday Reverse Coed 4s'],
  leagueIds: ['lg_7v7', 'lg_4s'],
  tournamentNames: undefined,
  programIds: undefined,
};
const PRIYA_ADMIN = {
  membershipId: PRIYA.membershipId,
  name: PRIYA.name,
  email: PRIYA.email,
  role: 'admin',
  leagueNames: [],
  isYou: false,
};
const withPriya = (priya: object) => MEMBERS.map((row) => (row === PRIYA ? priya : row));

const SAVE_ARGS = {
  membershipId: 'mem_priya',
  fromRole: 'assigned',
  role: 'assigned',
  leagueIds: ['lg_7v7', 'lg_4s'],
  seasonIds: [],
  programIds: [],
  fromAssignments: { leagueIds: ['lg_4s'], seasonIds: [], programIds: ['pg_gulf'] },
};
const UNDO_ARGS = {
  membershipId: 'mem_priya',
  fromRole: 'assigned',
  role: 'assigned',
  leagueIds: ['lg_4s'],
  seasonIds: [],
  programIds: ['pg_gulf'],
  fromAssignments: { leagueIds: ['lg_7v7', 'lg_4s'], seasonIds: [], programIds: [] },
};

const SAVED_TITLE = "Priya Natarajan's leagues, seasons, and programs are saved.";
const FORM_ALERT_TITLE = 'The leagues, seasons, and programs could not be saved.';
const CHANGED_MESSAGE = ROLE_CHANGE_MESSAGES.assignmentsChanged('Priya Natarajan');
const FAILED_MESSAGE =
  "Priya Natarajan's leagues, seasons, and programs are unchanged. Reload the page and try again.";

interface Lists {
  members?: unknown[];
  leagues?: unknown[] | 'pending';
  tournaments?: unknown[] | 'pending';
  camps?: unknown[] | 'pending';
  training?: unknown[] | 'pending';
}

describe('AdminStaff: Change leagues, seasons, and programs', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function open(lists: Lists = {}) {
    o = await openAdmin(ROUTES, URL);
    page = o.page;
    o.acceptToken();
    o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
    await o.flush();
    const members = lists.members ?? MEMBERS;
    o.subscription(LIST_MEMBERS)!.emit(members);
    o.subscription('invites:listPending')!.emit([]);
    const answers: [string, unknown[] | 'pending'][] = [
      [LIST_LEAGUES, lists.leagues ?? LEAGUES],
      [LIST_TOURNAMENTS, lists.tournaments ?? TOURNAMENTS],
      [LIST_CAMPS, lists.camps ?? CAMPS],
      [LIST_TRAINING, lists.training ?? []],
    ];
    for (const [name, answer] of answers) {
      if (answer !== 'pending') o.subscription(name)!.emit(answer);
    }
    o.subscription('memberships:staffCount')!.emit(members.length);
    o.subscription('invites:pendingCount')!.emit(0);
    await o.flush();
  }

  const membersSection = () =>
    page.querySelector<HTMLElement>('section[aria-labelledby="members-heading"]')!;
  const rowOf = (name: string) =>
    [...page.querySelectorAll<HTMLElement>('#members-list > li')].find((li) =>
      text(li.querySelector('h3'))?.startsWith(name),
    )!;
  const buttonIn = (name: string, label: string) =>
    [...rowOf(name).querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      text(b)?.startsWith(label),
    );
  const changeButton = (name: string) => buttonIn(name, 'Change leagues, seasons, and programs');
  const adminButton = (name: string) => buttonIn(name, 'Make admin');
  const organizerButton = (name: string) => buttonIn(name, 'Make manager');
  const form = () => document.querySelector<HTMLFormElement>('#member-access form');
  const panelHeading = () => text(document.querySelector('#member-access-heading')) ?? null;
  const sheet = () => document.querySelector('hlm-sheet-content');
  const closeButton = () => sheet()!.querySelector<HTMLButtonElement>('[aria-label="Close"]')!;
  const buttonOfForm = (label: string) =>
    [...form()!.querySelectorAll<HTMLButtonElement>('button')].find((b) => text(b) === label);
  const saveButton = () => form()!.querySelector<HTMLButtonElement>('button[type="submit"]');
  const cancelButton = () => buttonOfForm('Cancel');
  const box = (label: string) => {
    const tag = [...form()!.querySelectorAll<HTMLLabelElement>('label')].find(
      (l) => text(l) === label,
    )!;
    return document.querySelector<HTMLButtonElement>(`#${tag.htmlFor}`)!;
  };
  const checked = (label: string) => box(label).getAttribute('aria-checked') === 'true';
  const boxes = () => [...form()!.querySelectorAll<HTMLButtonElement>('button[role="checkbox"]')];
  const groupsError = () => text(form()?.querySelector('[data-slot="field-error"]')) ?? null;
  const formAlert = () => form()!.querySelector<HTMLElement>('[data-slot="alert"]');
  const statusBox = () =>
    [...membersSection().querySelectorAll<HTMLElement>('[data-slot="alert"]')].find(
      (alert) => !alert.closest('form'),
    );
  const statusTitle = () => text(statusBox()?.querySelector('[data-slot="alert-title"]')) ?? null;
  const statusMessage = () =>
    text(statusBox()?.querySelector('[data-slot="alert-description"]')) ?? null;
  const undoButton = () =>
    [...membersSection().querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      text(b)?.startsWith('Undo'),
    );
  const assignmentsOf = (name: string) =>
    text(rowOf(name).querySelector('[data-slot="badge"] + span')) ?? null;
  const calls = () => o.convex.calls.map((c) => [c.name, c.args]);

  async function pressChange(name: string) {
    changeButton(name)!.click();
    await o.flush();
  }

  async function check(label: string) {
    box(label).click();
    await o.flush();
  }

  async function save() {
    saveButton()!.click();
    await o.flush();
  }

  async function pressCancel() {
    cancelButton()!.click();
    await o.flush();
  }

  async function pressUndo() {
    undoButton()!.click();
    await o.flush();
  }

  async function emitMembers(members: unknown[]) {
    o.subscription(LIST_MEMBERS)!.emit(members);
    await o.flush();
  }

  async function goOffline() {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    TestBed.tick();
    await o.harness.fixture.whenStable();
  }

  async function changeAndSave(lists: Lists = {}) {
    await open(lists);
    await pressChange('Priya');
    await check('Coed 7v7 Rec');
    await check('Gulf Coast Beach Open');
    saveButton()!.focus();
    await save();
  }

  async function changePriya() {
    await changeAndSave();
    o.subscription(LIST_MEMBERS)!.emit(withPriya(PRIYA_CHANGED));
    o.convex.calls[0].resolve(null);
    await o.flush();
  }

  const expectDimmed = (button: HTMLButtonElement | undefined) => {
    expect(button!.getAttribute('aria-disabled')).toBe('true');
    expect(button!.hasAttribute('disabled')).toBe(false);
    expect(button!.classList.contains('opacity-50')).toBe(true);
  };
  const expectActive = (button: HTMLButtonElement | undefined) => {
    expect(button!.getAttribute('aria-disabled')).toBeNull();
    expect(button!.classList.contains('opacity-50')).toBe(false);
  };

  describe('a coach', () => {
    const base = '/app/organizations/coastal-bend-rec-club';
    const JUNIOR = { type: 'camp', name: 'Junior Camp', slug: 'junior-camp' };
    const CLINIC = { type: 'training', name: 'Serving Clinic', slug: 'serving-clinic' };
    const SAM = {
      ...{ membershipId: 'mem_sam', name: 'Sam Ortiz', email: 'sam@example.com' },
      ...{ role: 'assigned', leagueNames: [], isYou: false, coaches: [JUNIOR, CLINIC] },
    };
    const MANAGES_JUNIOR = { ...SAM, campNames: ['Junior Camp'], programIds: ['pg_junior'] };
    const coached = (name: string) => rowOf(name).querySelector('[data-slot="member-coaches"]');
    const badges = (name: string) =>
      [...rowOf(name).querySelectorAll('[data-slot="badge"]')].map(text);

    it('shows what they coach, linked to its Coaches section, and no manager’s badge', async () => {
      await open({ members: [SAM] });
      expect(text(coached('Sam'))).toBe('Coach · Junior Camp, Serving Clinic');
      const links = [...coached('Sam')!.querySelectorAll('a')];
      expect(links.map((link) => link.getAttribute('href'))).toEqual([
        `${base}/camps/junior-camp#coaches`,
        `${base}/training/serving-clinic#coaches`,
      ]);
      expect(badges('Sam')).toEqual(['Coach']);
    });

    it('who manages the same camp shows both, and so does an admin who coaches', async () => {
      await open({ members: [MANAGES_JUNIOR, { ...LUIS, coaches: [JUNIOR] }] });
      expect(badges('Sam')).toEqual(['Manager', 'Coach']);
      expect(assignmentsOf('Sam')).toBe('for Junior Camp');
      expect(text(coached('Sam'))).toBe('Coach · Junior Camp, Serving Clinic');
      expect(badges('Luis')).toEqual(['Admin', 'Coach']);
    });

    it('can be left with nothing to manage, and Undo gives the camp back', async () => {
      await open({ members: [MANAGES_JUNIOR] });
      await pressChange('Sam');
      await check('Junior Camp');
      await save();
      expect(groupsError()).toBeNull();
      const nothing = { leagueIds: [], seasonIds: [], programIds: [] };
      const junior = { ...nothing, programIds: ['pg_junior'] };
      const args = { membershipId: 'mem_sam', fromRole: 'assigned', role: 'assigned' };
      expect(calls()).toEqual([[SET_ROLE, { ...args, ...nothing, fromAssignments: junior }]]);
      await emitMembers([SAM]);
      o.convex.calls[0].resolve(null);
      await o.flush();
      expect(statusMessage()).toContain('They manage nothing now, and still see what they coach.');
      await pressUndo();
      expect(calls()[1]).toEqual([SET_ROLE, { ...args, ...junior, fromAssignments: nothing }]);
    });

    it('who was made an admin is a coach again after Undo, not a manager', async () => {
      await open({ members: [SAM] });
      adminButton('Sam')!.click();
      await o.flush();
      o.convex.calls[0].resolve(null);
      await emitMembers([{ ...SAM, role: 'admin' }]);
      await pressUndo();
      o.convex.calls[1].resolve(null);
      await o.flush();
      expect(statusTitle()).toBe('Sam Ortiz is a coach again.');
      expect(statusMessage()).toBe('They see the same camps and training programs as before.');
    });
  });

  describe('the button', () => {
    it('shows on each manager’s row only, after the roles it can give, never on an admin’s or the caller’s', async () => {
      await open();
      expect(changeButton('Priya')).toBeDefined();
      expect(changeButton('Dana')).toBeDefined();
      expect(changeButton('Luis')).toBeUndefined();
      expect(changeButton('Maya')).toBeUndefined();
      const buttons = [...rowOf('Priya').querySelectorAll('button')];
      expect(buttons.map((button) => text(button))).toEqual([
        'Make admin for Priya Natarajan',
        'Make owner for Priya Natarajan',
        'Change leagues, seasons, and programs for Priya Natarajan',
      ]);
    });

    it('never shows on the caller’s own row', async () => {
      await open({ members: [{ ...PRIYA, isYou: true }] });
      expect(changeButton('Priya')).toBeUndefined();
    });

    it('is a helm outline button named for the member that opens a dialog, under the text on phones, whose label wraps at 320px', async () => {
      await open();
      const button = changeButton('Priya')!;
      expect(button.getAttribute('type')).toBe('button');
      expect(button.getAttribute('data-slot')).toBe('button');
      expect(tokens(button.className)).toEqual(
        tokens(`${OUTLINE_BUTTON} h-auto! min-h-9 max-w-full whitespace-normal! py-1.5 text-start`),
      );
      expect(text(button)).toBe('Change leagues, seasons, and programs for Priya Natarajan');
      expect(button.querySelector('.sr-only')?.textContent).toBe(' for Priya Natarajan');
      expect(button.getAttribute('aria-haspopup')).toBe('dialog');
      expect(tokens(button.parentElement!.className)).toEqual(
        tokens('flex w-full flex-wrap gap-3 ps-12'),
      );
    });
  });

  describe('the form', () => {
    it('opens in the panel with every group and the current leagues, seasons, and programs checked', async () => {
      await open();
      expect(sheet()).toBeNull();
      expect(form()).toBeNull();
      await pressChange('Priya');
      const opened = form()!;
      expect(sheet()!.contains(opened)).toBe(true);
      expect(membersSection().querySelector('form')).toBeNull();
      expect(panelHeading()).toBe("Change Priya Natarajan's leagues, seasons, and programs");
      expect(opened.getAttribute('aria-labelledby')).toBe('member-access-heading');
      expect([...opened.querySelectorAll('legend')].map(text)).toEqual([
        'Leagues',
        'Tournaments',
        'Camps',
      ]);
      expect(boxes().map((b) => b.getAttribute('aria-checked'))).toEqual([
        'false',
        'true',
        'true',
        'false',
      ]);
      const footer = opened.querySelector('[data-slot="form-footer"]')!;
      expect(footer.contains(saveButton())).toBe(true);
      expect(footer.contains(cancelButton()!)).toBe(true);
    });

    it('checks the current assignments once the lists answer after the form opened', async () => {
      await open({ leagues: 'pending', tournaments: 'pending' });
      await pressChange('Priya');
      o.subscription(LIST_LEAGUES)!.emit(LEAGUES);
      o.subscription(LIST_TOURNAMENTS)!.emit(TOURNAMENTS);
      await o.flush();
      expect(checked('Sunday Reverse Coed 4s')).toBe(true);
      expect(checked('Gulf Coast Beach Open')).toBe(true);
      expect(checked('Coed 7v7 Rec')).toBe(false);
    });

    it('does not check the only league of the organization when the member does not run it', async () => {
      await open({ leagues: [LEAGUES[0]], tournaments: [], camps: [] });
      await pressChange('Priya');
      expect(checked('Coed 7v7 Rec')).toBe(false);
    });

    it('each row’s button opens the panel for that member and mode', async () => {
      await open();
      await pressChange('Priya');
      await pressCancel();
      organizerButton('Luis')!.click();
      await o.flush();
      expect(panelHeading()).toBe('Make Luis Herrera a manager');
      await pressCancel();
      await pressChange('Dana');
      expect(panelHeading()).toBe("Change Dana Whitlock's leagues, seasons, and programs");
      expect(document.querySelectorAll('#member-access form')).toHaveLength(1);
    });

    const closers: [string, () => Promise<void>][] = [
      ['Cancel', () => pressCancel()],
      [
        'Escape inside it',
        async () => {
          box('Coed 7v7 Rec').dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
          );
          await o.flush();
        },
      ],
      [
        'the Close button',
        async () => {
          closeButton().click();
          await o.flush();
        },
      ],
    ];
    for (const [name, close] of closers) {
      it(`closes on ${name} and the row’s button takes focus`, async () => {
        await open();
        await pressChange('Priya');
        box('Coed 7v7 Rec').focus();
        await close();
        expect(form()).toBeNull();
        expect(sheet()).toBeNull();
        expect(document.activeElement).toBe(changeButton('Priya'));
      });
    }

    it('while Save is in flight, neither Cancel, Close, nor Escape closes it', async () => {
      await changeAndSave();
      expect(cancelButton()!.getAttribute('aria-disabled')).toBe('true');
      expect(closeButton().getAttribute('aria-disabled')).toBe('true');
      await pressCancel();
      closeButton().click();
      form()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await o.flush();
      expect(form()).not.toBeNull();
    });
  });

  describe('validation', () => {
    it('with every box unchecked, leaving the groups shows the message and calls nothing', async () => {
      await open();
      await pressChange('Priya');
      box('Sunday Reverse Coed 4s').focus();
      await check('Sunday Reverse Coed 4s');
      await check('Gulf Coast Beach Open');
      cancelButton()!.focus();
      await o.flush();
      expect(groupsError()).toBe(EMPTY_MESSAGE);
      expect(o.convex.calls).toEqual([]);
    });

    it('Save with every box unchecked calls nothing, shows the message, and focuses the first check box', async () => {
      await open();
      await pressChange('Priya');
      await check('Sunday Reverse Coed 4s');
      await check('Gulf Coast Beach Open');
      await save();
      expect(o.convex.calls).toEqual([]);
      expect(groupsError()).toBe(EMPTY_MESSAGE);
      expect(document.activeElement).toBe(boxes()[0]);
    });

    it('a server leaguesEmpty shows under the groups and focuses the first check box', async () => {
      await changeAndSave();
      o.convex.calls[0].reject(
        new ConvexError({ field: 'leagues', code: 'leaguesEmpty', message: EMPTY_MESSAGE }),
      );
      await o.flush();
      expect(groupsError()).toBe(EMPTY_MESSAGE);
      expect(formAlert()).toBeNull();
      expect(document.activeElement).toBe(boxes()[0]);
    });
  });

  describe('saving', () => {
    it('sends the chosen ids with fromAssignments set to the starting ones, and Save shows "Saving…"', async () => {
      await changeAndSave();
      expect(calls()).toEqual([[SET_ROLE, SAVE_ARGS]]);
      const pending = saveButton()!;
      expect(text(pending)).toBe('Saving…');
      expect(pending.getAttribute('aria-disabled')).toBe('true');
      expectPendingSpinner(pending);
      expect(
        [...form()!.querySelectorAll('[role="status"]')].map((s) => s.textContent?.trim()),
      ).toContain('Saving the leagues, seasons, and programs.');
      await save();
      expect(o.convex.calls).toHaveLength(1);
    });

    it('dims every role and assignment button and Undo until the reply, and a press does nothing', async () => {
      await open();
      adminButton('Dana')!.click();
      await o.flush();
      o.convex.calls[0].resolve(null);
      await o.flush();
      expect(undoButton()).toBeDefined();
      await pressChange('Priya');
      await check('Coed 7v7 Rec');
      await save();
      expect(o.convex.calls).toHaveLength(2);
      for (const button of [
        changeButton('Priya'),
        adminButton('Priya'),
        organizerButton('Luis'),
        undoButton(),
      ]) {
        expectDimmed(button);
      }
      await pressChange('Priya');
      organizerButton('Luis')!.click();
      adminButton('Priya')!.click();
      await pressUndo();
      expect(o.convex.calls).toHaveLength(2);
      expect(panelHeading()).toBe("Change Priya Natarajan's leagues, seasons, and programs");
      o.convex.calls[1].reject(new Error('Server Error: secret'));
      await o.flush();
      expectActive(changeButton('Priya'));
      expectActive(organizerButton('Luis'));
      expectActive(undoButton());
    });

    it('with the choice unchanged, calls nothing, closes the form, and its button takes focus', async () => {
      await open();
      await pressChange('Priya');
      await check('Coed 7v7 Rec');
      await check('Coed 7v7 Rec');
      await save();
      expect(o.convex.calls).toEqual([]);
      expect(form()).toBeNull();
      expect(document.activeElement).toBe(changeButton('Priya'));
      expect(statusBox()).toBeUndefined();
    });

    it('still sends an assigned league that the lists do not include', async () => {
      await open({
        members: withPriya({
          ...PRIYA,
          leagueNames: ['Sunday Reverse Coed 4s', 'Far League'],
          leagueIds: ['lg_4s', 'lg_far'],
        }),
      });
      await pressChange('Priya');
      await check('Gulf Coast Beach Open');
      await save();
      expect(calls()).toEqual([
        [
          SET_ROLE,
          {
            ...SAVE_ARGS,
            leagueIds: ['lg_4s', 'lg_far'],
            fromAssignments: {
              leagueIds: ['lg_4s', 'lg_far'],
              seasonIds: [],
              programIds: ['pg_gulf'],
            },
          },
        ],
      ]);
    });
  });

  describe('success', () => {
    it('closes the panel; the status names the leagues, seasons, and programs with Undo; the row lists them, and its button takes focus', async () => {
      await changePriya();
      expect(form()).toBeNull();
      const status = statusBox()!;
      expect(status.getAttribute('role')).toBe('status');
      expect(statusTitle()).toBe(SAVED_TITLE);
      expect(statusMessage()).toBe(
        "They run Coed 7v7 Rec and Sunday Reverse Coed 4s. Undo changing Priya Natarajan's leagues, seasons, and programs",
      );
      expect(assignmentsOf('Priya')).toBe('for Coed 7v7 Rec, Sunday Reverse Coed 4s');
      expect(sheet()).toBeNull();
      expect(document.activeElement).toBe(changeButton('Priya'));
    });
  });

  describe('Undo', () => {
    it('sends the previous ids with fromAssignments set to the saved ones, named for the change, and shows "Undoing…"', async () => {
      await changePriya();
      expect(undoButton()!.querySelector('.sr-only')?.textContent).toBe(
        " changing Priya Natarajan's leagues, seasons, and programs",
      );
      await pressUndo();
      expect(calls()[1]).toEqual([SET_ROLE, UNDO_ARGS]);
      const pending = undoButton()!;
      expect(text(pending)).toBe('Undoing…');
      expect(pending.getAttribute('aria-disabled')).toBe('true');
      expectPendingSpinner(pending);
      await pressUndo();
      expect(o.convex.calls).toHaveLength(2);
    });

    it('on success the status says so with the previous names and takes focus, and the row lists them', async () => {
      await changePriya();
      await pressUndo();
      o.subscription(LIST_MEMBERS)!.emit(MEMBERS);
      o.convex.calls[1].resolve(null);
      await o.flush();
      const status = statusBox()!;
      expect(status.getAttribute('role')).toBe('status');
      expect(text(status)).toBe(
        'Priya Natarajan runs the same leagues, seasons, and programs as before. They run Sunday Reverse Coed 4s and Gulf Coast Beach Open.',
      );
      expect(document.activeElement).toBe(status);
      expect(undoButton()).toBeUndefined();
      expect(assignmentsOf('Priya')).toBe('for Sunday Reverse Coed 4s, Gulf Coast Beach Open');
    });

    it('an Undo reply after the user focused another control leaves focus there', async () => {
      await changePriya();
      await pressUndo();
      const other = organizerButton('Luis')!;
      other.focus();
      o.convex.calls[1].resolve(null);
      await o.flush();
      expect(statusTitle()).toBe(
        'Priya Natarajan runs the same leagues, seasons, and programs as before.',
      );
      expect(document.activeElement).toBe(other);
    });

    const refusals: [string, Error, string][] = [
      ['assignmentsChanged', new ConvexError({ code: 'assignmentsChanged' }), CHANGED_MESSAGE],
      [
        'assignmentGone',
        new ConvexError({ code: 'assignmentGone' }),
        'Priya Natarajan still runs Coed 7v7 Rec and Sunday Reverse Coed 4s. A league, season, or program they ran before no longer exists.',
      ],
      [
        'roleChanged',
        new ConvexError({ code: 'roleChanged' }),
        ROLE_CHANGE_MESSAGES.roleChanged('Priya Natarajan'),
      ],
      ['any other failure', new Error('Server Error: secret'), FAILED_MESSAGE],
    ];
    for (const [name, failure, message] of refusals) {
      it(`an Undo refused with ${name} shows its message in an alert that takes focus, and Undo goes`, async () => {
        await changePriya();
        await pressUndo();
        o.convex.calls[1].reject(failure);
        await o.flush();
        const alert = statusBox()!;
        expect(alert.getAttribute('role')).toBe('alert');
        expect(statusTitle()).toBe(FORM_ALERT_TITLE);
        expect(statusMessage()).toBe(message);
        expect(document.activeElement).toBe(alert);
        expect(undoButton()).toBeUndefined();
        expect(page.textContent).not.toContain('secret');
      });
    }

    it('offline, a press calls nothing and keeps Undo in the offline alert, which works once the connection is back', async () => {
      await changePriya();
      const onLine = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      await o.harness.fixture.whenStable();
      expectDimmed(undoButton());
      await pressUndo();
      expect(o.convex.calls).toHaveLength(1);
      const alert = statusBox()!;
      expect(alert.getAttribute('role')).toBe('alert');
      expect(statusTitle()).toBe("You're offline. Nothing was sent.");
      expect(statusMessage()).toContain(
        "Priya Natarajan still runs Coed 7v7 Rec and Sunday Reverse Coed 4s. Try again when you're connected.",
      );
      expect(document.activeElement).toBe(alert);
      expect(alert.contains(undoButton()!)).toBe(true);
      onLine.mockReturnValue(true);
      window.dispatchEvent(new Event('online'));
      TestBed.tick();
      await o.harness.fixture.whenStable();
      await pressUndo();
      expect(calls()[1]).toEqual([SET_ROLE, UNDO_ARGS]);
    });

    it('an Undo the adapter refuses at call time keeps Undo in the offline alert', async () => {
      await changePriya();
      await pressUndo();
      o.convex.calls[1].reject(new ConvexOfflineError());
      await o.flush();
      expect(statusMessage()).toContain(
        "Priya Natarajan still runs Coed 7v7 Rec and Sunday Reverse Coed 4s. Try again when you're connected.",
      );
      expect(undoButton()).toBeDefined();
    });
  });

  describe('failures on Save', () => {
    it('assignmentsChanged keeps the form open with the choice, its alert takes focus, and the next Save starts from the live row', async () => {
      await changeAndSave();
      const live = { ...PRIYA, campNames: ['Junior Camp'], programIds: ['pg_gulf', 'pg_junior'] };
      await emitMembers(withPriya(live));
      o.convex.calls[0].reject(new ConvexError({ code: 'assignmentsChanged' }));
      await o.flush();
      expect(form()).not.toBeNull();
      const alert = formAlert()!;
      expect(alert.getAttribute('role')).toBe('alert');
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(FORM_ALERT_TITLE);
      expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(CHANGED_MESSAGE);
      expect(document.activeElement).toBe(alert);
      expect(checked('Coed 7v7 Rec')).toBe(true);
      expect(checked('Gulf Coast Beach Open')).toBe(false);
      expect(checked('Junior Camp')).toBe(false);
      await save();
      expect(calls()[1]).toEqual([
        SET_ROLE,
        {
          ...SAVE_ARGS,
          fromAssignments: {
            leagueIds: ['lg_4s'],
            seasonIds: [],
            programIds: ['pg_gulf', 'pg_junior'],
          },
        },
      ]);
    });

    it('after assignmentsChanged, a live row that arrives later still sets the next Save’s starting ids', async () => {
      await changeAndSave();
      o.convex.calls[0].reject(new ConvexError({ code: 'assignmentsChanged' }));
      await o.flush();
      await emitMembers(withPriya({ ...PRIYA, leagueNames: [], leagueIds: undefined }));
      await save();
      expect(calls()[1]).toEqual([
        SET_ROLE,
        {
          ...SAVE_ARGS,
          fromAssignments: { leagueIds: [], seasonIds: [], programIds: ['pg_gulf'] },
        },
      ]);
    });

    it('a row whose assignments change while the form is open keeps the form open with the choice', async () => {
      await open();
      await pressChange('Priya');
      await check('Coed 7v7 Rec');
      await emitMembers(
        withPriya({ ...PRIYA, campNames: ['Junior Camp'], programIds: ['pg_gulf', 'pg_junior'] }),
      );
      expect(panelHeading()).toBe("Change Priya Natarajan's leagues, seasons, and programs");
      expect(checked('Coed 7v7 Rec')).toBe(true);
      expect(checked('Junior Camp')).toBe(false);
      expect(statusBox()).toBeUndefined();
    });

    const refusals: [string, Error, string][] = [
      [
        'assignmentGone',
        new ConvexError({ code: 'assignmentGone' }),
        "Priya Natarajan's leagues, seasons, and programs are unchanged. A league, season, or program you chose no longer exists. Choose again and save.",
      ],
      [
        'roleChanged',
        new ConvexError({ code: 'roleChanged' }),
        ROLE_CHANGE_MESSAGES.roleChanged('Priya Natarajan'),
      ],
      ['any other failure', new Error('Server Error: secret'), FAILED_MESSAGE],
    ];
    for (const [name, failure, message] of refusals) {
      it(`${name} shows its message in the form’s alert, which takes focus, and keeps the choice`, async () => {
        await changeAndSave();
        o.convex.calls[0].reject(failure);
        await o.flush();
        const alert = formAlert()!;
        expect(alert.getAttribute('role')).toBe('alert');
        expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(FORM_ALERT_TITLE);
        expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(message);
        expect(document.activeElement).toBe(alert);
        expect(checked('Coed 7v7 Rec')).toBe(true);
        expect(checked('Gulf Coast Beach Open')).toBe(false);
        expect(page.textContent).not.toContain('secret');
      });
    }

    it('offline, a press calls nothing, keeps the choice, and the offline alert takes focus', async () => {
      await open();
      await pressChange('Priya');
      await check('Coed 7v7 Rec');
      await goOffline();
      expectDimmed(saveButton()!);
      saveButton()!.focus();
      await save();
      expect(o.convex.calls).toEqual([]);
      const alert = formAlert()!;
      expect(alert.getAttribute('role')).toBe('alert');
      expect(text(alert)).toBe(
        "You're offline. Nothing was sent. Priya Natarajan's leagues, seasons, and programs are unchanged. Try again when you're connected.",
      );
      expect(document.activeElement).toBe(alert);
      expect(checked('Coed 7v7 Rec')).toBe(true);
    });

    it('a refusal from the adapter at call time shows the same offline alert', async () => {
      await changeAndSave();
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(formAlert())).toBe(
        "You're offline. Nothing was sent. Priya Natarajan's leagues, seasons, and programs are unchanged. Try again when you're connected.",
      );
      expect(document.activeElement).toBe(formAlert());
    });

    it('closes the form when another admin makes the member an admin, and the status says the role changed', async () => {
      await open();
      await pressChange('Priya');
      box('Coed 7v7 Rec').focus();
      await emitMembers(withPriya(PRIYA_ADMIN));
      expect(form()).toBeNull();
      expect(statusBox()!.getAttribute('role')).toBe('alert');
      expect(statusMessage()).toBe(ROLE_CHANGE_MESSAGES.roleChanged('Priya Natarajan'));
      expect(document.activeElement).toBe(statusBox());
    });
  });

  describe('states', () => {
    const expectCancelOnly = () => {
      expect(saveButton()).toBeNull();
      expect(cancelButton()).toBeDefined();
    };

    it('while the lists load, shows check box skeletons and a hidden loading status, with Cancel and no Save', async () => {
      await open({ camps: 'pending' });
      await pressChange('Priya');
      const status = [...form()!.querySelectorAll('[role="status"]')].find(
        (s) => text(s) === 'Loading the leagues.',
      )!;
      expect(status.classList.contains('sr-only')).toBe(true);
      expect(form()!.querySelector('[aria-hidden="true"] [data-slot="skeleton"]')).not.toBeNull();
      expect(boxes()).toEqual([]);
      expectCancelOnly();
    });

    it('a failed list shows one alert naming it, with Cancel and no Save', async () => {
      await open({ tournaments: 'pending' });
      o.subscription(LIST_TOURNAMENTS)!.fail(new Error('Server Error: secret'));
      await o.flush();
      await pressChange('Priya');
      const alerts = form()!.querySelectorAll('[data-slot="alert"]');
      expect(alerts).toHaveLength(1);
      expect(text(alerts[0])).toBe(
        'The tournaments could not be loaded. Check your connection and try again.',
      );
      expectCancelOnly();
    });
  });

  describe('single seasons of a league', () => {
    const season = (seasonId: string, name: string, leagueId: string, leagueName: string) => ({
      seasonId,
      name,
      leagueId,
      leagueName,
    });
    const FALL = season('se_fall', 'Fall 2027', 'lg_7v7', 'Coed 7v7 Rec');
    const FAR = season('se_far', 'Spring 2027', 'lg_far', 'Far League');
    const RUNS_SEASONS = {
      ...PRIYA,
      leagueNames: [],
      leagueIds: undefined,
      tournamentNames: undefined,
      programIds: undefined,
      seasons: [FALL, FAR],
    };
    const ARGS = {
      membershipId: 'mem_priya',
      fromRole: 'assigned',
      role: 'assigned',
      leagueIds: [],
      programIds: [],
    };

    async function openFall() {
      await open({ members: withPriya(RUNS_SEASONS) });
      await pressChange('Priya');
      form()!.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click();
      await o.flush();
      o.subscription('seasons:listForOrganizer')!.emit([
        { seasonId: 'se_fall', name: 'Fall 2027' },
        { seasonId: 'se_summer', name: 'Summer 2027' },
      ]);
      await o.flush();
    }

    it('are named with their league in the member’s row and checked in the form', async () => {
      await openFall();
      expect(assignmentsOf('Priya')).toBe('for Fall 2027 · Coed 7v7 Rec, Spring 2027 · Far League');
      expect(checked('Fall 2027')).toBe(true);
      expect(checked('Summer 2027')).toBe(false);
    });

    it('are sent with the ones the page read, keep one of an unlisted league, and Undo puts them back', async () => {
      await openFall();
      await check('Fall 2027');
      await check('Summer 2027');
      await save();
      const before = ['se_fall', 'se_far'];
      const after = ['se_summer', 'se_far'];
      const from = (seasonIds: string[]) => ({ leagueIds: [], seasonIds, programIds: [] });
      expect(calls()).toEqual([
        [SET_ROLE, { ...ARGS, seasonIds: after, fromAssignments: from(before) }],
      ]);
      o.convex.calls[0].resolve(null);
      await o.flush();
      expect(statusMessage()).toContain('They run Summer 2027 · Coed 7v7 Rec.');
      await pressUndo();
      expect(calls()[1]).toEqual([
        SET_ROLE,
        { ...ARGS, seasonIds: before, fromAssignments: from(after) },
      ]);
    });

    it('give way to the whole league when it is checked', async () => {
      await openFall();
      await check('Coed 7v7 Rec');
      await save();
      expect(o.convex.calls[0].args).toMatchObject({
        leagueIds: ['lg_7v7'],
        seasonIds: ['se_far'],
      });
    });
  });
});
