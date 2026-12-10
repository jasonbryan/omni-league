import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import { chosenAssignmentGone, ROLE_CHANGE_MESSAGES } from '../../../../convex/lib/roleChange';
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

const LUIS = {
  membershipId: 'mem_luis',
  name: 'Luis Herrera',
  email: 'luis.herrera@example.com',
  role: 'orgAdmin',
  leagueNames: [],
  isYou: false,
};
const MAYA = {
  membershipId: 'mem_maya',
  name: 'Maya Okafor',
  email: 'maya.okafor@example.com',
  role: 'orgAdmin',
  leagueNames: [],
  isYou: true,
};
const NOOR = {
  membershipId: 'mem_noor',
  name: 'Noor Haddad',
  email: 'noor.haddad@example.com',
  role: 'orgAdmin',
  leagueNames: [],
  isYou: false,
};
const PRIYA = {
  membershipId: 'mem_priya',
  name: 'Priya Natarajan',
  email: 'priya.natarajan@example.com',
  role: 'leagueOrganizer',
  leagueNames: ['Sunday Reverse Coed 4s'],
  leagueIds: ['lg_4s'],
  isYou: false,
};
const MEMBERS = [LUIS, MAYA, NOOR, PRIYA];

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
const EMPTY_MESSAGE = 'Choose at least one league, tournament, or camp.';

const LUIS_ORGANIZER = {
  ...LUIS,
  role: 'leagueOrganizer',
  leagueNames: ['Coed 7v7 Rec'],
  leagueIds: ['lg_7v7'],
  campNames: ['Junior Camp'],
  programIds: ['pg_junior'],
};
const withLuis = (luis: object) => MEMBERS.map((row) => (row === LUIS ? luis : row));

const SAVE_ARGS = {
  membershipId: 'mem_luis',
  fromRole: 'orgAdmin',
  role: 'leagueOrganizer',
  leagueIds: ['lg_7v7'],
  programIds: ['pg_junior'],
};
const UNDO_ARGS = {
  membershipId: 'mem_luis',
  fromRole: 'leagueOrganizer',
  role: 'orgAdmin',
  leagueIds: [],
  programIds: [],
};

interface Lists {
  members?: unknown[];
  leagues?: unknown[] | 'pending';
  tournaments?: unknown[] | 'pending';
  camps?: unknown[] | 'pending';
  training?: unknown[] | 'pending';
}

describe('AdminStaff: Make league organizer', () => {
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
  const organizerButton = (name: string) => buttonIn(name, 'Make league organizer');
  const adminButton = (name: string) => buttonIn(name, 'Make org admin');
  const form = () => membersSection().querySelector<HTMLFormElement>('form');
  const formIn = (name: string) => rowOf(name).querySelector<HTMLFormElement>('form');
  const buttonOfForm = (label: string) =>
    [...form()!.querySelectorAll<HTMLButtonElement>('button')].find((b) => text(b) === label);
  const saveButton = () => form()!.querySelector<HTMLButtonElement>('button[type="submit"]');
  const cancelButton = () => buttonOfForm('Cancel');
  const box = (label: string) => {
    const tag = [...form()!.querySelectorAll<HTMLLabelElement>('label')].find(
      (l) => text(l) === label,
    )!;
    return page.querySelector<HTMLButtonElement>(`#${tag.htmlFor}`)!;
  };
  const boxes = () => [...form()!.querySelectorAll<HTMLButtonElement>('button[role="checkbox"]')];
  const groupsError = () => text(form()?.querySelector('[data-slot="field-error"]')) ?? null;
  const formAlert = () => form()!.querySelector<HTMLElement>('[data-slot="alert"]');
  const statusBox = () =>
    [...membersSection().querySelectorAll<HTMLElement>('[data-slot="alert"]')].find(
      (alert) => !alert.closest('form'),
    );
  const undoButton = () =>
    [...membersSection().querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      text(b)?.startsWith('Undo'),
    );
  const badgeOf = (name: string) => text(rowOf(name).querySelector('[data-slot="badge"]'));
  const assignmentsOf = (name: string) =>
    text(rowOf(name).querySelector('[data-slot="badge"] + span')) ?? null;
  const calls = () => o.convex.calls.map((c) => [c.name, c.args]);

  async function pressOrganizer(name: string) {
    organizerButton(name)!.click();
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

  async function goOffline() {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    TestBed.tick();
    await o.harness.fixture.whenStable();
  }

  async function chooseAndSave() {
    await open();
    await pressOrganizer('Luis');
    await check('Coed 7v7 Rec');
    await check('Junior Camp');
    saveButton()!.focus();
    await save();
  }

  async function makeLuisOrganizer() {
    await chooseAndSave();
    o.subscription(LIST_MEMBERS)!.emit(withLuis(LUIS_ORGANIZER));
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

  describe('the button', () => {
    it('shows on another org admin’s row only, never on the caller’s or a league organizer’s', async () => {
      await open();
      expect(organizerButton('Luis')).toBeDefined();
      expect(organizerButton('Noor')).toBeDefined();
      expect(organizerButton('Maya')).toBeUndefined();
      expect(organizerButton('Priya')).toBeUndefined();
      expect(rowOf('Maya').querySelector('button')).toBeNull();
    });

    it('is a helm outline button named for the member, collapsed, controlling the form’s id', async () => {
      await open();
      const button = organizerButton('Luis')!;
      expect(button.getAttribute('type')).toBe('button');
      expect(button.getAttribute('data-slot')).toBe('button');
      expect(tokens(button.className)).toEqual(tokens(OUTLINE_BUTTON));
      expect(text(button)).toBe('Make league organizer for Luis Herrera');
      expect(button.querySelector('.sr-only')?.textContent).toBe(' for Luis Herrera');
      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(button.getAttribute('aria-controls')).toMatch(/\S/);
      expect(tokens(button.parentElement!.className)).toEqual(
        tokens('w-full ps-12 sm:w-auto sm:ps-0'),
      );
    });
  });

  describe('the form', () => {
    it('opens under the row at full width with every group and nothing chosen, labelled for the member', async () => {
      await open();
      await pressOrganizer('Luis');
      const button = organizerButton('Luis')!;
      expect(button.getAttribute('aria-expanded')).toBe('true');
      const opened = formIn('Luis')!;
      expect(opened).not.toBeNull();
      const host = document.getElementById(button.getAttribute('aria-controls')!)!;
      expect(host.contains(opened)).toBe(true);
      expect(host.classList.contains('w-full')).toBe(true);
      expect(
        button.compareDocumentPosition(opened) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      const heading = document.getElementById(opened.getAttribute('aria-labelledby')!);
      expect(text(heading)).toBe('Make Luis Herrera a league organizer');
      expect([...opened.querySelectorAll('legend')].map(text)).toEqual([
        'Leagues',
        'Tournaments',
        'Camps',
      ]);
      expect(boxes().map((b) => b.id)).toEqual([
        'organizer-league-1',
        'organizer-league-2',
        'organizer-tournament-1',
        'organizer-camp-1',
      ]);
      expect(boxes().every((b) => b.getAttribute('aria-checked') === 'false')).toBe(true);
      expect(opened.hasAttribute('novalidate')).toBe(true);
    });

    it('keeps Save and Cancel in the sticky footer of a sticky-footer form, in a card that clips rather than hides', async () => {
      await open();
      await pressOrganizer('Luis');
      const footer = form()!.querySelector('[data-slot="form-footer"]')!;
      expect(footer.contains(saveButton())).toBe(true);
      expect(footer.contains(cancelButton()!)).toBe(true);
      expect(text(saveButton())).toBe('Save');
      expect(cancelButton()!.getAttribute('type')).toBe('button');
      expect(membersSection().classList.contains('overflow-clip')).toBe(true);
      expect(membersSection().classList.contains('overflow-hidden')).toBe(false);
    });

    it('checks the only league or program in the organization, and Save sends it with no other press', async () => {
      await open({ leagues: [LEAGUES[0]], tournaments: [], camps: [] });
      await pressOrganizer('Luis');
      expect(box('Coed 7v7 Rec').getAttribute('aria-checked')).toBe('true');
      await save();
      expect(calls()).toEqual([[SET_ROLE, { ...SAVE_ARGS, programIds: [] }]]);
    });

    it('checks the only program once the lists answer after the form opened', async () => {
      await open({ leagues: 'pending', tournaments: [], camps: [] });
      await pressOrganizer('Luis');
      o.subscription(LIST_LEAGUES)!.emit([]);
      o.subscription(LIST_TOURNAMENTS)!.emit(TOURNAMENTS);
      await o.flush();
      expect(box('Gulf Coast Beach Open').getAttribute('aria-checked')).toBe('true');
    });

    it('opening another row’s form closes the first, whose button is then collapsed', async () => {
      await open();
      await pressOrganizer('Luis');
      await pressOrganizer('Noor');
      expect(formIn('Luis')).toBeNull();
      expect(formIn('Noor')).not.toBeNull();
      expect(organizerButton('Luis')!.getAttribute('aria-expanded')).toBe('false');
      expect(organizerButton('Noor')!.getAttribute('aria-expanded')).toBe('true');
      expect(membersSection().querySelectorAll('form')).toHaveLength(1);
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
      ['its button pressed again', () => pressOrganizer('Luis')],
    ];
    for (const [name, close] of closers) {
      it(`closes on ${name} and its button takes focus`, async () => {
        await open();
        await pressOrganizer('Luis');
        box('Coed 7v7 Rec').focus();
        await close();
        expect(form()).toBeNull();
        const button = organizerButton('Luis')!;
        expect(button.getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(button);
      });
    }

    it('opens again with nothing chosen and no error after a close', async () => {
      await open();
      await pressOrganizer('Luis');
      await check('Coed 7v7 Rec');
      await pressCancel();
      await pressOrganizer('Luis');
      expect(box('Coed 7v7 Rec').getAttribute('aria-checked')).toBe('false');
      expect(groupsError()).toBeNull();
    });

    it('while Save is in flight, Cancel is aria-disabled and neither Cancel nor Escape closes it', async () => {
      await chooseAndSave();
      const cancel = cancelButton()!;
      expect(cancel.getAttribute('aria-disabled')).toBe('true');
      expect(cancel.hasAttribute('disabled')).toBe(false);
      await pressCancel();
      form()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await o.flush();
      expect(form()).not.toBeNull();
    });
  });

  describe('validation', () => {
    it('after a box was checked and unchecked, leaving the groups shows the message for the organization’s program types', async () => {
      await open();
      await pressOrganizer('Luis');
      box('Coed 7v7 Rec').focus();
      await check('Coed 7v7 Rec');
      await check('Coed 7v7 Rec');
      expect(groupsError()).toBeNull();
      cancelButton()!.focus();
      await o.flush();
      expect(groupsError()).toBe(EMPTY_MESSAGE);
      expect(o.convex.calls).toEqual([]);
    });

    it('Save with nothing chosen calls nothing, shows the message, and focuses the first check box; a check clears it', async () => {
      await open();
      await pressOrganizer('Luis');
      await save();
      expect(o.convex.calls).toEqual([]);
      expect(groupsError()).toBe(EMPTY_MESSAGE);
      expect(document.activeElement).toBe(boxes()[0]);
      expect(formAlert()).toBeNull();
      await check('Junior Camp');
      expect(groupsError()).toBeNull();
    });

    it('a server leaguesEmpty shows under the groups, not in the alert, keeps the choices, and focuses the first check box', async () => {
      await open();
      await pressOrganizer('Luis');
      await check('Junior Camp');
      await save();
      o.convex.calls[0].reject(
        new ConvexError({ field: 'leagues', code: 'leaguesEmpty', message: EMPTY_MESSAGE }),
      );
      await o.flush();
      expect(groupsError()).toBe(EMPTY_MESSAGE);
      expect(formAlert()).toBeNull();
      expect(box('Junior Camp').getAttribute('aria-checked')).toBe('true');
      expect(document.activeElement).toBe(boxes()[0]);
    });
  });

  describe('saving', () => {
    it('sends exactly the chosen ids, and Save shows a spinner and "Saving…" with aria-disabled', async () => {
      await chooseAndSave();
      expect(calls()).toEqual([[SET_ROLE, SAVE_ARGS]]);
      expect(o.convex.calls[0].kind).toBe('mutation');
      const pending = saveButton()!;
      expect(text(pending)).toBe('Saving…');
      expect(pending.getAttribute('aria-disabled')).toBe('true');
      expect(pending.hasAttribute('disabled')).toBe(false);
      expectPendingSpinner(pending);
      await save();
      expect(o.convex.calls).toHaveLength(1);
    });

    it('dims every Make org admin and Make league organizer button and Undo until the reply; a press sends nothing and opens or closes no form', async () => {
      await open();
      adminButton('Priya')!.click();
      await o.flush();
      o.convex.calls[0].resolve(null);
      await o.flush();
      expect(undoButton()).toBeDefined();
      await pressOrganizer('Luis');
      await check('Coed 7v7 Rec');
      await save();
      expect(o.convex.calls).toHaveLength(2);
      expectDimmed(organizerButton('Luis'));
      expectDimmed(organizerButton('Noor'));
      expectDimmed(undoButton());
      expectDimmed(adminButton('Priya'));
      await pressOrganizer('Noor');
      await pressOrganizer('Luis');
      await pressUndo();
      adminButton('Priya')!.click();
      await o.flush();
      expect(o.convex.calls).toHaveLength(2);
      expect(formIn('Luis')).not.toBeNull();
      expect(formIn('Noor')).toBeNull();
      o.convex.calls[1].reject(new Error('Server Error: secret'));
      await o.flush();
      expectActive(organizerButton('Luis'));
      expectActive(organizerButton('Noor'));
      expectActive(undoButton());
      expectActive(adminButton('Priya'));
    });
  });

  describe('success', () => {
    it('closes the form; the status names the leagues and programs with Undo and takes focus; the row shows the new role', async () => {
      await makeLuisOrganizer();
      expect(form()).toBeNull();
      const status = statusBox()!;
      expect(status.getAttribute('role')).toBe('status');
      expect(text(status.querySelector('[data-slot="alert-title"]'))).toBe(
        'Luis Herrera is now a league organizer.',
      );
      expect(text(status.querySelector('[data-slot="alert-description"]'))).toBe(
        'They run Coed 7v7 Rec and Junior Camp. Undo making Luis Herrera a league organizer',
      );
      expect(document.activeElement).toBe(status);
      expect(badgeOf('Luis')).toBe('League organizer');
      expect(assignmentsOf('Luis')).toBe('for Coed 7v7 Rec, Junior Camp');
      expect(adminButton('Luis')).toBeDefined();
      expect(organizerButton('Luis')).toBeUndefined();
    });

    it('a check box focused during the save does not count: the form has gone, so the status takes focus', async () => {
      await chooseAndSave();
      box('Coed 7v7 Rec').focus();
      o.convex.calls[0].resolve(null);
      await o.flush();
      expect(document.activeElement).toBe(statusBox());
    });

    it('Cancel pressed during the save does not count either', async () => {
      await chooseAndSave();
      await pressCancel();
      o.convex.calls[0].resolve(null);
      await o.flush();
      expect(document.activeElement).toBe(statusBox());
    });

    describe('a user who moved on outside the form before the reply keeps focus', () => {
      it('on Email in the invite form, after a success', async () => {
        await chooseAndSave();
        const email = page.querySelector<HTMLInputElement>('#email')!;
        email.focus();
        o.convex.calls[0].resolve(null);
        await o.flush();
        expect(text(statusBox())).toContain('Luis Herrera is now a league organizer.');
        expect(document.activeElement).toBe(email);
      });

      it('on a control outside the card, after a failure', async () => {
        await chooseAndSave();
        const jump = page.querySelector<HTMLAnchorElement>('main a[data-slot="button"]')!;
        jump.focus();
        o.convex.calls[0].reject(new Error('Server Error: secret'));
        await o.flush();
        expect(formAlert()).not.toBeNull();
        expect(document.activeElement).toBe(jump);
      });
    });
  });

  describe('Undo', () => {
    it('sends setRole back to org admin with no ids, named for this direction, and shows "Undoing…"', async () => {
      await makeLuisOrganizer();
      const undo = undoButton()!;
      expect(undo.querySelector('.sr-only')?.textContent).toBe(
        ' making Luis Herrera a league organizer',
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

    it('on success the status reads org admin again and takes focus, and the row is an org admin', async () => {
      await makeLuisOrganizer();
      await pressUndo();
      o.subscription(LIST_MEMBERS)!.emit(MEMBERS);
      o.convex.calls[1].resolve(null);
      await o.flush();
      const status = statusBox()!;
      expect(status.getAttribute('role')).toBe('status');
      expect(text(status)).toBe(
        `Luis Herrera is an org admin again. They can manage everything in ${COASTAL.name}, including staff.`,
      );
      expect(document.activeElement).toBe(status);
      expect(undoButton()).toBeUndefined();
      expect(badgeOf('Luis')).toBe('Org admin');
      expect(organizerButton('Luis')).toBeDefined();
    });

    it('an Undo reply after the user focused another control leaves focus there', async () => {
      await makeLuisOrganizer();
      await pressUndo();
      const email = page.querySelector<HTMLInputElement>('#email')!;
      email.focus();
      o.convex.calls[1].resolve(null);
      await o.flush();
      expect(text(statusBox())).toContain('Luis Herrera is an org admin again.');
      expect(document.activeElement).toBe(email);
    });

    it('offline, Undo is dimmed and focusable; a press calls nothing and keeps Undo in the offline alert', async () => {
      await makeLuisOrganizer();
      await goOffline();
      expectDimmed(undoButton());
      await pressUndo();
      expect(o.convex.calls).toHaveLength(1);
      const alert = statusBox()!;
      expect(alert.getAttribute('role')).toBe('alert');
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        "You're offline. Nothing was sent.",
      );
      expect(text(alert.querySelector('[data-slot="alert-description"]'))).toContain(
        "Luis Herrera is still a league organizer. Try again when you're connected.",
      );
      expect(document.activeElement).toBe(alert);
      expect(alert.contains(undoButton()!)).toBe(true);
    });

    it('an Undo the adapter refuses at call time keeps Undo in the offline alert', async () => {
      await makeLuisOrganizer();
      await pressUndo();
      o.convex.calls[1].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(statusBox()!.querySelector('[data-slot="alert-description"]'))).toContain(
        'Luis Herrera is still a league organizer.',
      );
      expect(undoButton()).toBeDefined();
    });

    it('an Undo pressed offline works once the connection is back', async () => {
      await makeLuisOrganizer();
      const onLine = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      await o.harness.fixture.whenStable();
      await pressUndo();
      onLine.mockReturnValue(true);
      window.dispatchEvent(new Event('online'));
      TestBed.tick();
      await o.harness.fixture.whenStable();
      expectActive(undoButton());
      await pressUndo();
      expect(calls()[1]).toEqual([SET_ROLE, UNDO_ARGS]);
    });

    const refusals: [string, Error, string][] = [
      ['ownRole', new ConvexError({ code: 'ownRole' }), ROLE_CHANGE_MESSAGES.ownRole()],
      [
        'roleChanged',
        new ConvexError({ code: 'roleChanged' }),
        ROLE_CHANGE_MESSAGES.roleChanged('Luis Herrera'),
      ],
      [
        'any other failure',
        new Error('Server Error: secret'),
        "Luis Herrera's role is unchanged. Reload the page and try again.",
      ],
    ];
    for (const [name, failure, message] of refusals) {
      it(`an Undo refused with ${name} shows its message in an alert that takes focus, and Undo goes`, async () => {
        await makeLuisOrganizer();
        await pressUndo();
        o.convex.calls[1].reject(failure);
        await o.flush();
        const alert = statusBox()!;
        expect(alert.getAttribute('role')).toBe('alert');
        expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(message);
        expect(document.activeElement).toBe(alert);
        expect(undoButton()).toBeUndefined();
        expect(page.textContent).not.toContain('secret');
      });
    }
  });

  describe('failures on Save', () => {
    it('assignmentGone keeps the form open with the remaining choices, and its alert says so and takes focus', async () => {
      await chooseAndSave();
      o.subscription(LIST_CAMPS)!.emit([]);
      o.convex.calls[0].reject(new ConvexError({ code: 'assignmentGone' }));
      await o.flush();
      expect(form()).not.toBeNull();
      const alert = formAlert()!;
      expect(alert.getAttribute('role')).toBe('alert');
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        'The role could not be changed.',
      );
      expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(
        chosenAssignmentGone('Luis Herrera'),
      );
      expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(
        'Luis Herrera is still an org admin. A league or program you chose no longer exists. Choose again and save.',
      );
      expect(document.activeElement).toBe(alert);
      expect(box('Coed 7v7 Rec').getAttribute('aria-checked')).toBe('true');
      expect(statusBox()).toBeUndefined();
    });

    const refusals: [string, Error, string][] = [
      ['ownRole', new ConvexError({ code: 'ownRole' }), ROLE_CHANGE_MESSAGES.ownRole()],
      [
        'roleChanged',
        new ConvexError({ code: 'roleChanged' }),
        ROLE_CHANGE_MESSAGES.roleChanged('Luis Herrera'),
      ],
      [
        'any other failure',
        new Error('Server Error: secret'),
        "Luis Herrera's role is unchanged. Reload the page and try again.",
      ],
    ];
    for (const [name, failure, message] of refusals) {
      it(`${name} shows its message in the form’s alert, which takes focus, and keeps the choices`, async () => {
        await chooseAndSave();
        o.convex.calls[0].reject(failure);
        await o.flush();
        const alert = formAlert()!;
        expect(alert.getAttribute('role')).toBe('alert');
        expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(message);
        expect(document.activeElement).toBe(alert);
        expect(box('Coed 7v7 Rec').getAttribute('aria-checked')).toBe('true');
        expect(box('Junior Camp').getAttribute('aria-checked')).toBe('true');
        expect(page.textContent).not.toContain('secret');
        expectActive(saveButton()!);
      });
    }

    it('offline, Save is dimmed and focusable; a press calls nothing, keeps the choices, and the offline alert takes focus', async () => {
      await open();
      await pressOrganizer('Luis');
      await check('Coed 7v7 Rec');
      await goOffline();
      expectDimmed(saveButton()!);
      saveButton()!.focus();
      await save();
      expect(o.convex.calls).toEqual([]);
      const alert = formAlert()!;
      expect(alert.getAttribute('role')).toBe('alert');
      expect(text(alert)).toBe(
        "You're offline. Nothing was sent. Luis Herrera is still an org admin. Try again when you're connected.",
      );
      expect(document.activeElement).toBe(alert);
      expect(box('Coed 7v7 Rec').getAttribute('aria-checked')).toBe('true');
    });

    it('a refusal from the adapter at call time shows the same offline alert', async () => {
      await chooseAndSave();
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(formAlert())).toBe(
        "You're offline. Nothing was sent. Luis Herrera is still an org admin. Try again when you're connected.",
      );
      expect(document.activeElement).toBe(formAlert());
    });
  });

  describe('states', () => {
    const expectCancelOnly = () => {
      expect(saveButton()).toBeNull();
      expect(cancelButton()).toBeDefined();
    };

    it('while the lists load, shows check box skeletons and a hidden loading status, with Cancel and no Save', async () => {
      await open({ camps: 'pending' });
      await pressOrganizer('Luis');
      const status = [...form()!.querySelectorAll('[role="status"]')].find(
        (s) => text(s) === 'Loading the leagues.',
      )!;
      expect(status.classList.contains('sr-only')).toBe(true);
      const skeleton = form()!.querySelector('[aria-hidden="true"] [data-slot="skeleton"]');
      expect(skeleton).not.toBeNull();
      expect(boxes()).toEqual([]);
      expectCancelOnly();
    });

    it('a failed list shows one alert naming the first list that failed, with Cancel and no Save', async () => {
      await open({ camps: 'pending', training: 'pending' });
      o.subscription(LIST_TRAINING)!.fail(new Error('Server Error: secret'));
      o.subscription(LIST_CAMPS)!.fail(new Error('Server Error: secret'));
      await o.flush();
      await pressOrganizer('Luis');
      const alerts = form()!.querySelectorAll('[data-slot="alert"]');
      expect(alerts).toHaveLength(1);
      expect(text(alerts[0])).toBe(
        'The camps could not be loaded. Check your connection and try again.',
      );
      expect(boxes()).toEqual([]);
      expectCancelOnly();
    });

    it('with no leagues and no programs, says so with a Create a league link, Cancel, and no Save', async () => {
      await open({ leagues: [], tournaments: [], camps: [] });
      await pressOrganizer('Luis');
      expect(text(form())).toContain('Create a league first to make someone a league organizer.');
      const link = [...form()!.querySelectorAll<HTMLAnchorElement>('a')].find(
        (a) => text(a) === 'Create a league',
      )!;
      expect(link.getAttribute('href')).toBe(
        `/app/organizations/${COASTAL.slug}/leagues#create-league`,
      );
      expect(boxes()).toEqual([]);
      expectCancelOnly();
    });
  });

  describe('a row changed by another admin', () => {
    const LUIS_MESSAGE = ROLE_CHANGE_MESSAGES.roleChanged('Luis Herrera');
    const withoutLuis = MEMBERS.filter((row) => row !== LUIS);
    const emitMembers = async (members: unknown[]) => {
      o.subscription(LIST_MEMBERS)!.emit(members);
      await o.flush();
    };
    const statusMessage = () =>
      text(statusBox()?.querySelector('[data-slot="alert-description"]')) ?? null;

    it('closes the form when the row stops being an org admin, and an alert says the role changed', async () => {
      await open();
      await pressOrganizer('Luis');
      await emitMembers(withLuis(LUIS_ORGANIZER));
      expect(form()).toBeNull();
      expect(badgeOf('Luis')).toBe('League organizer');
      expect(statusBox()!.getAttribute('role')).toBe('alert');
      expect(text(statusBox()!.querySelector('[data-slot="alert-title"]'))).toBe(
        'The role could not be changed.',
      );
      expect(statusMessage()).toBe(LUIS_MESSAGE);
    });

    it('leaves the form closed when the row returns to org admin', async () => {
      await open();
      await pressOrganizer('Luis');
      await emitMembers(withLuis(LUIS_ORGANIZER));
      await emitMembers(MEMBERS);
      expect(form()).toBeNull();
      expect(organizerButton('Luis')!.getAttribute('aria-expanded')).toBe('false');
    });

    it('closes a form with a save in flight, shows the same alert, and throws nothing when the refused reply arrives', async () => {
      const reported = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await chooseAndSave();
      await emitMembers(withLuis(LUIS_ORGANIZER));
      expect(form()).toBeNull();
      expect(statusMessage()).toBe(LUIS_MESSAGE);
      o.convex.calls[0].reject(new ConvexError({ code: 'roleChanged' }));
      await o.flush();
      expect(statusMessage()).toBe(LUIS_MESSAGE);
      expect(reported).not.toHaveBeenCalled();
    });

    it("keeps the Undo status when the user's own Undo changes the row under the open form", async () => {
      await open({ members: withLuis(LUIS_ORGANIZER) });
      adminButton('Luis')!.click();
      await o.flush();
      await emitMembers(MEMBERS);
      o.convex.calls[0].resolve(null);
      await o.flush();
      await pressOrganizer('Luis');
      await pressUndo();
      o.subscription(LIST_MEMBERS)!.emit(withLuis(LUIS_ORGANIZER));
      o.convex.calls[1].resolve(null);
      await o.flush();
      expect(form()).toBeNull();
      expect(statusBox()!.getAttribute('role')).toBe('status');
      expect(text(statusBox())).toContain('Luis Herrera is a league organizer again.');
    });

    describe('focus', () => {
      it('goes to the alert when it was inside the closed form', async () => {
        await open();
        await pressOrganizer('Luis');
        box('Coed 7v7 Rec').focus();
        await emitMembers(withLuis(LUIS_ORGANIZER));
        expect(document.activeElement).toBe(statusBox());
      });

      it('goes to the alert when the last press was the Make league organizer button that opened the form', async () => {
        await open();
        await pressOrganizer('Luis');
        await emitMembers(withLuis(LUIS_ORGANIZER));
        expect(document.activeElement).toBe(statusBox());
      });

      it('stays on a control the user moved to outside the form', async () => {
        await open();
        await pressOrganizer('Luis');
        const email = page.querySelector<HTMLInputElement>('#email')!;
        email.focus();
        await emitMembers(withLuis(LUIS_ORGANIZER));
        expect(statusMessage()).toBe(LUIS_MESSAGE);
        expect(document.activeElement).toBe(email);
      });
    });

    it('keeps the form open with its entries when another row changes', async () => {
      await open();
      await pressOrganizer('Luis');
      await check('Coed 7v7 Rec');
      await emitMembers(MEMBERS.map((row) => (row === NOOR ? { ...NOOR, name: 'Noor H.' } : row)));
      expect(formIn('Luis')).not.toBeNull();
      expect(organizerButton('Luis')!.getAttribute('aria-expanded')).toBe('true');
      expect(box('Coed 7v7 Rec').getAttribute('aria-checked')).toBe('true');
      expect(statusBox()).toBeUndefined();
    });

    it('closes the form with the alert when a live update drops the row, named from the last row', async () => {
      await open();
      await pressOrganizer('Luis');
      await emitMembers(withoutLuis);
      expect(form()).toBeNull();
      expect(statusMessage()).toBe(LUIS_MESSAGE);
    });

    it('closes the form with only the load error, and no role alert, when the members query fails', async () => {
      await open();
      await pressOrganizer('Luis');
      o.subscription(LIST_MEMBERS)!.fail(new Error('Server Error: secret'));
      await o.flush();
      expect(form()).toBeNull();
      expect(text(membersSection())).toContain('The staff could not be loaded.');
      expect(text(membersSection())).not.toContain(LUIS_MESSAGE);
    });

    it('does not reopen the form when the members come back after a failure', async () => {
      await open();
      await pressOrganizer('Luis');
      o.subscription(LIST_MEMBERS)!.fail(new Error('Server Error: secret'));
      await o.flush();
      await emitMembers(MEMBERS);
      expect(form()).toBeNull();
      expect(organizerButton('Luis')!.getAttribute('aria-expanded')).toBe('false');
    });
  });

  describe('both forms on one page', () => {
    it('with both forms showing their error, no id repeats and each label, description, and error belongs to its own form', async () => {
      await open();
      const email = page.querySelector<HTMLInputElement>('#email')!;
      email.value = 'jordan.mills@example.com';
      email.dispatchEvent(new Event('input'));
      page.querySelector<HTMLButtonElement>('#invite form button[type="submit"]')!.click();
      await o.flush();
      await pressOrganizer('Luis');
      await save();
      const invite = page.querySelector<HTMLFormElement>('#invite form')!;
      const organizer = form()!;
      expect(text(invite.querySelector('[data-slot="field-error"]'))).toBe(EMPTY_MESSAGE);
      expect(groupsError()).toBe(EMPTY_MESSAGE);

      const ids = [...page.querySelectorAll('[id]')].map((element) => element.id);
      expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);

      for (const own of [invite, organizer]) {
        for (const label of own.querySelectorAll<HTMLLabelElement>('label[for]')) {
          expect(own.contains(document.getElementById(label.htmlFor))).toBe(true);
        }
        for (const fieldset of own.querySelectorAll('fieldset[aria-describedby]')) {
          for (const id of fieldset.getAttribute('aria-describedby')!.split(' ')) {
            expect(own.contains(document.getElementById(id))).toBe(true);
          }
        }
      }
    });
  });
});
