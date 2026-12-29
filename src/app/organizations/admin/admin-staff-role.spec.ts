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
const PRIYA = {
  membershipId: 'mem_priya',
  name: 'Priya Natarajan',
  email: 'priya.natarajan@example.com',
  role: 'leagueOrganizer',
  leagueNames: ['Sunday Reverse Coed 4s'],
  leagueIds: ['lg_4s'],
  tournamentNames: ['Gulf Coast Beach Open'],
  campNames: ['Junior Camp'],
  programIds: ['pg_gulf', 'pg_junior'],
  isYou: false,
};
const DANA = {
  membershipId: 'mem_dana',
  name: 'Dana Whitlock',
  email: 'dana.whitlock@example.com',
  role: 'leagueOrganizer',
  leagueNames: ['Coed 7v7 Rec'],
  leagueIds: ['lg_7v7'],
  isYou: false,
};
const MEMBERS = [LUIS, MAYA, PRIYA, DANA].sort((a, b) => a.name.localeCompare(b.name));
const PRIYA_ADMIN = {
  membershipId: PRIYA.membershipId,
  name: PRIYA.name,
  email: PRIYA.email,
  role: 'orgAdmin',
  leagueNames: [],
  isYou: false,
};
const promoted = () => MEMBERS.map((row) => (row === PRIYA ? PRIYA_ADMIN : row));

const PROMOTE_ARGS = {
  membershipId: 'mem_priya',
  fromRole: 'leagueOrganizer',
  role: 'orgAdmin',
  leagueIds: [],
  programIds: [],
};
const UNDO_ARGS = {
  membershipId: 'mem_priya',
  fromRole: 'orgAdmin',
  role: 'leagueOrganizer',
  leagueIds: ['lg_4s'],
  programIds: ['pg_gulf', 'pg_junior'],
};

describe('AdminStaff: Make org admin', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function open(members: unknown[] = MEMBERS) {
    o = await openAdmin(ROUTES, URL);
    page = o.page;
    o.acceptToken();
    o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
    await o.flush();
    o.subscription(LIST_MEMBERS)!.emit(members);
    for (const name of [
      'invites:listPending',
      'leagues:listForAdmin',
      'tournaments:listForOrganization',
      'camps:listForOrganization',
      'trainings:listForOrganization',
    ]) {
      o.subscription(name)!.emit([]);
    }
    o.subscription('memberships:staffCount')!.emit(members.length);
    o.subscription('invites:pendingCount')!.emit(0);
    await o.flush();
  }

  const membersSection = () => page.querySelector('section[aria-labelledby="members-heading"]')!;
  const rowOf = (name: string) =>
    [...page.querySelectorAll<HTMLElement>('#members-list > li')].find((li) =>
      text(li.querySelector('h3'))?.startsWith(name),
    )!;
  const makeButton = (name: string) =>
    [...rowOf(name).querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => !text(b)?.startsWith('Make league organizer'),
    );
  const statusBox = () => membersSection().querySelector<HTMLElement>('[data-slot="alert"]');
  const undoButton = () =>
    [...membersSection().querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      text(b)?.startsWith('Undo'),
    );
  const badgeOf = (name: string) => text(rowOf(name).querySelector('[data-slot="badge"]'));
  const assignmentsOf = (name: string) =>
    text(rowOf(name).querySelector('[data-slot="badge"] + span')) ?? null;
  const calls = () => o.convex.calls.map((c) => [c.name, c.args]);
  const main = () => document.querySelector<HTMLElement>('main#main')!;

  async function press(name: string) {
    makeButton(name)!.click();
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

  async function promotePriya() {
    await open();
    await press('Priya');
    o.subscription(LIST_MEMBERS)!.emit(promoted());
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
    it('shows on each league organizer’s row only, never on an org admin’s or the caller’s', async () => {
      await open();
      expect(makeButton('Priya')).toBeDefined();
      expect(makeButton('Dana')).toBeDefined();
      expect(makeButton('Luis')).toBeUndefined();
      expect(makeButton('Maya')).toBeUndefined();
    });

    it('never shows on the caller’s own row, whatever its role', async () => {
      await open([{ ...PRIYA, isYou: true }]);
      expect(makeButton('Priya')).toBeUndefined();
    });

    it('is a helm outline button named for the member, on its own line under the text', async () => {
      await open();
      const button = makeButton('Priya')!;
      expect(button.getAttribute('type')).toBe('button');
      expect(button.getAttribute('data-slot')).toBe('button');
      expect(tokens(button.className)).toEqual(tokens(OUTLINE_BUTTON));
      expect(text(button)).toBe('Make org admin for Priya Natarajan');
      expect(button.querySelector('.sr-only')?.textContent).toBe(' for Priya Natarajan');
      expect(tokens(button.parentElement!.className)).toEqual(tokens('w-full ps-12 sm:w-auto'));
      expect(rowOf('Priya').classList.contains('flex-wrap')).toBe(true);
    });

    it('shows no button before the list answers', async () => {
      o = await openAdmin(ROUTES, URL);
      page = o.page;
      o.acceptToken();
      o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
      await o.flush();
      expect(text(membersSection())).toContain('Loading the staff.');
      expect(membersSection().querySelector('button')).toBeNull();
    });
  });

  describe('pressing it', () => {
    it('acts at once with no confirmation: one setRole call from league organizer to org admin with no ids', async () => {
      const confirm = vi.spyOn(window, 'confirm');
      await open();
      await press('Priya');
      expect(calls()).toEqual([[SET_ROLE, PROMOTE_ARGS]]);
      expect(o.convex.calls[0].kind).toBe('mutation');
      expect(confirm).not.toHaveBeenCalled();
      expect(page.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull();
    });

    it('shows "Saving…" with a spinner, aria-disabled, and dims the other Make org admin buttons until the reply', async () => {
      await open();
      await press('Priya');
      const pressed = makeButton('Priya')!;
      expect(text(pressed)).toBe('Saving…');
      expect(pressed.getAttribute('aria-disabled')).toBe('true');
      expect(pressed.hasAttribute('disabled')).toBe(false);
      expect(pressed.classList.contains('opacity-50')).toBe(false);
      expectPendingSpinner(pressed);
      expectDimmed(makeButton('Dana'));
      await press('Dana');
      await press('Priya');
      expect(o.convex.calls).toHaveLength(1);
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      expectActive(makeButton('Priya'));
      expectActive(makeButton('Dana'));
    });
  });

  describe('success', () => {
    it('the status says so with Undo and takes focus, and the row shows the Org admin badge with no assignments', async () => {
      await promotePriya();
      const box = statusBox()!;
      expect(box.getAttribute('role')).toBe('status');
      expect(text(box.querySelector('[data-slot="alert-title"]'))).toBe(
        'Priya Natarajan is now an org admin.',
      );
      expect(text(box.querySelector('[data-slot="alert-description"]'))).toBe(
        `They can manage everything in ${COASTAL.name}, including staff. Undo making Priya Natarajan an org admin`,
      );
      expect(document.activeElement).toBe(box);
      const list = membersSection().querySelector('ul')!;
      expect(box.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(badgeOf('Priya')).toBe('Org admin');
      expect(assignmentsOf('Priya')).toBeNull();
      expect(makeButton('Priya')).toBeUndefined();
    });

    it('Undo is a helm outline button inside the status, named for the member', async () => {
      await promotePriya();
      const undo = undoButton()!;
      expect(statusBox()!.contains(undo)).toBe(true);
      expect(undo.getAttribute('type')).toBe('button');
      expect(tokens(undo.className)).toEqual(expect.arrayContaining(tokens(OUTLINE_BUTTON)));
      expect(undo.querySelector('.sr-only')?.textContent).toBe(
        ' making Priya Natarajan an org admin',
      );
    });

    it('the status stays until the next status replaces it', async () => {
      await promotePriya();
      await press('Dana');
      expect(statusBox()).toBeNull();
      o.convex.calls[1].resolve(null);
      await o.flush();
      expect(membersSection().querySelectorAll('[data-slot="alert"]')).toHaveLength(1);
      expect(text(statusBox())).toContain('Dana Whitlock is now an org admin.');
    });

    describe('a user who moved on before the reply keeps focus', () => {
      it('on a control they focused', async () => {
        await open();
        await press('Priya');
        const dana = makeButton('Dana')!;
        dana.focus();
        o.convex.calls[0].resolve(null);
        await o.flush();
        expect(statusBox()).not.toBeNull();
        expect(document.activeElement).toBe(dana);
      });

      it('on <main> after pressing plain text without focus', async () => {
        await open();
        main().focus();
        await press('Priya');
        page.querySelector<HTMLElement>('h1 + p')!.click();
        o.convex.calls[0].resolve(null);
        await o.flush();
        expect(statusBox()).not.toBeNull();
        expect(document.activeElement).toBe(main());
      });

      it('on Email in the invite panel, opened during the save', async () => {
        await open();
        o.subscription('leagues:listForAdmin')!.emit([
          {
            leagueId: 'lg_7v7',
            name: 'Coed 7v7 Rec',
            slug: 'coed-7v7-rec',
            sportName: 'Soccer',
            status: 'published',
            locationNames: ['A'],
          },
        ]);
        await o.flush();
        await press('Priya');
        [...page.querySelectorAll('button')]
          .find((button) => text(button) === 'Invite staff')!
          .click();
        await o.flush();
        const email = document.querySelector<HTMLInputElement>('#email')!;
        email.focus();
        o.convex.calls[0].reject(new Error('Server Error: secret'));
        await o.flush();
        expect(statusBox()).not.toBeNull();
        expect(document.activeElement).toBe(email);
      });
    });
  });

  describe('Undo', () => {
    it('sends setRole back to league organizer with the row’s previous ids, and shows "Undoing…"', async () => {
      await promotePriya();
      await pressUndo();
      expect(calls()[1]).toEqual([SET_ROLE, UNDO_ARGS]);
      const pending = undoButton()!;
      expect(text(pending)).toBe('Undoing…');
      expect(pending.getAttribute('aria-disabled')).toBe('true');
      expect(pending.hasAttribute('disabled')).toBe(false);
      expect(pending.classList.contains('opacity-50')).toBe(false);
      expectPendingSpinner(pending);
      await pressUndo();
      expect(o.convex.calls).toHaveLength(2);
    });

    it('dims every Make org admin button until its reply, and a press sends nothing', async () => {
      await promotePriya();
      await pressUndo();
      expectDimmed(makeButton('Dana'));
      await press('Dana');
      expect(o.convex.calls).toHaveLength(2);
      o.subscription(LIST_MEMBERS)!.emit(MEMBERS);
      o.convex.calls[1].resolve(null);
      await o.flush();
      expectActive(makeButton('Dana'));
      expectActive(makeButton('Priya'));
    });

    it('on success the status reads league organizer again and takes focus, and the row is back with its assignments and the button', async () => {
      await promotePriya();
      await pressUndo();
      o.subscription(LIST_MEMBERS)!.emit(MEMBERS);
      o.convex.calls[1].resolve(null);
      await o.flush();
      const box = statusBox()!;
      expect(box.getAttribute('role')).toBe('status');
      expect(text(box)).toBe(
        'Priya Natarajan is a league organizer again. They run the same leagues and programs as before.',
      );
      expect(document.activeElement).toBe(box);
      expect(undoButton()).toBeUndefined();
      expect(badgeOf('Priya')).toBe('League organizer');
      expect(assignmentsOf('Priya')).toBe(
        'for Sunday Reverse Coed 4s, Gulf Coast Beach Open, Junior Camp',
      );
      expect(makeButton('Priya')).toBeDefined();
    });

    it('sends empty ids for a row that listed none', async () => {
      const bare = { ...DANA, leagueNames: [], leagueIds: undefined };
      await open([bare]);
      await press('Dana');
      o.convex.calls[0].resolve(null);
      await o.flush();
      await pressUndo();
      expect(o.convex.calls[1].args).toEqual({
        membershipId: 'mem_dana',
        fromRole: 'orgAdmin',
        role: 'leagueOrganizer',
        leagueIds: [],
        programIds: [],
      });
    });

    it('an Undo reply after the user focused another control leaves focus there', async () => {
      await promotePriya();
      await pressUndo();
      const dana = makeButton('Dana')!;
      dana.focus();
      o.subscription(LIST_MEMBERS)!.emit(MEMBERS);
      o.convex.calls[1].resolve(null);
      await o.flush();
      expect(text(statusBox())).toContain('Priya Natarajan is a league organizer again.');
      expect(document.activeElement).toBe(dana);
    });

    it('an Undo pressed offline works once the connection is back', async () => {
      await promotePriya();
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
  });

  describe('refusals', () => {
    const refusal = (code: string) => new ConvexError({ code });

    const pressCases: [string, Error, string][] = [
      ['ownRole', refusal('ownRole'), ROLE_CHANGE_MESSAGES.ownRole()],
      ['roleChanged', refusal('roleChanged'), ROLE_CHANGE_MESSAGES.roleChanged('Priya Natarajan')],
      [
        'any other failure',
        new Error('Server Error: secret'),
        "Priya Natarajan's role is unchanged. Reload the page and try again.",
      ],
    ];
    for (const [name, failure, message] of pressCases) {
      it(`a press refused with ${name} shows its message in an alert that takes focus, and the row is unchanged`, async () => {
        await open();
        makeButton('Priya')!.focus();
        await press('Priya');
        o.convex.calls[0].reject(failure);
        await o.flush();
        const box = statusBox()!;
        expect(box.getAttribute('role')).toBe('alert');
        expect(text(box.querySelector('[data-slot="alert-title"]'))).toBe(
          'The role could not be changed.',
        );
        expect(text(box.querySelector('[data-slot="alert-description"]'))).toBe(message);
        expect(document.activeElement).toBe(box);
        expect(page.textContent).not.toContain('secret');
        expect(badgeOf('Priya')).toBe('League organizer');
        expect(text(makeButton('Priya'))).toBe('Make org admin for Priya Natarajan');
        expect(undoButton()).toBeUndefined();
      });
    }

    const undoCases: [string, Error, string][] = [
      ['ownRole', refusal('ownRole'), ROLE_CHANGE_MESSAGES.ownRole()],
      ['roleChanged', refusal('roleChanged'), ROLE_CHANGE_MESSAGES.roleChanged('Priya Natarajan')],
      [
        'assignmentGone',
        refusal('assignmentGone'),
        ROLE_CHANGE_MESSAGES.assignmentGone('Priya Natarajan'),
      ],
      [
        'leaguesEmpty, which leaves nothing to put back',
        new ConvexError({ field: 'leagues', code: 'leaguesEmpty', message: 'x' }),
        ROLE_CHANGE_MESSAGES.assignmentGone('Priya Natarajan'),
      ],
      [
        'any other failure',
        new Error('Server Error: secret'),
        "Priya Natarajan's role is unchanged. Reload the page and try again.",
      ],
    ];
    for (const [name, failure, message] of undoCases) {
      it(`an Undo refused with ${name} shows its message in an alert that takes focus, ends Undo, and the row stays an org admin`, async () => {
        await promotePriya();
        await pressUndo();
        o.convex.calls[1].reject(failure);
        await o.flush();
        const box = statusBox()!;
        expect(box.getAttribute('role')).toBe('alert');
        expect(text(box.querySelector('[data-slot="alert-description"]'))).toBe(message);
        expect(document.activeElement).toBe(box);
        expect(undoButton()).toBeUndefined();
        expect(badgeOf('Priya')).toBe('Org admin');
      });
    }

    it('an unknown refusal code on a press reads as any other failure', async () => {
      await open();
      await press('Priya');
      o.convex.calls[0].reject(refusal('somethingNew'));
      await o.flush();
      expect(text(statusBox()!.querySelector('[data-slot="alert-description"]'))).toBe(
        "Priya Natarajan's role is unchanged. Reload the page and try again.",
      );
    });
  });

  describe('offline', () => {
    it('dims every Make org admin button, which stays focusable', async () => {
      await open();
      await goOffline();
      for (const name of ['Priya', 'Dana']) expectDimmed(makeButton(name));
    });

    it('a press shows the offline alert, takes focus, and calls nothing', async () => {
      await open();
      await goOffline();
      makeButton('Priya')!.focus();
      await press('Priya');
      expect(o.convex.calls).toEqual([]);
      const box = statusBox()!;
      expect(box.getAttribute('role')).toBe('alert');
      expect(text(box)).toBe(
        "You're offline. Nothing was sent. Priya Natarajan's role is unchanged. Try again when you're connected.",
      );
      expect(document.activeElement).toBe(box);
      expect(badgeOf('Priya')).toBe('League organizer');
    });

    it('a refusal from the adapter at call time shows the offline alert', async () => {
      await open();
      await press('Priya');
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(statusBox()!.querySelector('[data-slot="alert-title"]'))).toBe(
        "You're offline. Nothing was sent.",
      );
    });

    it('dims Undo, which stays focusable; a press calls nothing and keeps Undo in the offline alert', async () => {
      await promotePriya();
      await goOffline();
      expectDimmed(undoButton());
      await pressUndo();
      expect(o.convex.calls).toHaveLength(1);
      const box = statusBox()!;
      expect(box.getAttribute('role')).toBe('alert');
      expect(text(box.querySelector('[data-slot="alert-title"]'))).toBe(
        "You're offline. Nothing was sent.",
      );
      expect(text(box.querySelector('[data-slot="alert-description"]'))).toContain(
        "Priya Natarajan's role is unchanged. Try again when you're connected.",
      );
      expect(document.activeElement).toBe(box);
      expect(box.contains(undoButton()!)).toBe(true);
    });

    it('an Undo the adapter refuses at call time keeps Undo in the offline alert', async () => {
      await promotePriya();
      await pressUndo();
      o.convex.calls[1].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(statusBox()!.querySelector('[data-slot="alert-title"]'))).toBe(
        "You're offline. Nothing was sent.",
      );
      expect(undoButton()).toBeDefined();
    });
  });
});
