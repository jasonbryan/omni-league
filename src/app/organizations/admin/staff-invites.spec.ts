import { ConvexError } from 'convex/values';
import { INVITE_MESSAGES, INVITE_RESTORE_WINDOW_MS } from '../../../../convex/lib/inviteInput';
import { ConvexOfflineError } from '../../core/data/convex';
import { COASTAL, text } from './testing/admin-harness';
import { CAMPS, DAY, NOW, PENDING } from './testing/staff-fixtures';
import { clearOverlays, LIST_PENDING, openStaff, type StaffPage } from './testing/staff-page';
import { expectQuestion, goAhead, question } from './testing/question';

const REVOKE = 'invites:revoke';
const RESTORE = 'invites:restore';
const DANA = 'dana.whitlock@example.com';
const [DANA_INVITE, CASTILLO_INVITE] = PENDING;
const COACH_INVITE = {
  ...{ inviteId: 'inv_coach', email: 'coach@example.com', role: 'assigned', leagueNames: [] },
  coaches: [{ type: 'camp', name: CAMPS[0].name, slug: CAMPS[0].slug }],
  expiresAt: NOW + 3 * DAY,
};
const adminInvite = (inviteId: string, expiresAt: number) => ({
  ...{ inviteId, email: `${inviteId}@example.com`, role: 'admin', leagueNames: [], expiresAt },
});

describe('AdminStaff: the invite panel of a pending invite', () => {
  let o: StaffPage;
  let fakeTimeouts: boolean;

  beforeEach(() => {
    fakeTimeouts = false;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    // Restored first: a spy made on a faked timer would otherwise put the fake back.
    vi.restoreAllMocks();
    vi.useRealTimers();
    clearOverlays();
  });

  async function open({
    invites = [...PENDING, COACH_INVITE] as unknown[],
    ...options
  }: Parameters<typeof openStaff>[0] & { invites?: unknown[] } = {}) {
    o = await openStaff({ ...options, fakeTimeouts, lists: { [LIST_PENDING]: invites } });
  }
  async function openPanel(id: string, options?: Parameters<typeof open>[0]) {
    await open(options);
    await o.openRow(id);
  }
  const panel = () => o.find('#pending-invite');
  const section = () => o.find('#pending-heading')!.closest('section')!;
  const notice = () => section().querySelector('[data-slot="save-status"] > div');
  const alert = () => panel()!.querySelector<HTMLElement>('[role="alert"][data-slot="alert"]');
  const revokeButton = () => o.button('Revoke invite', panel()!);
  const undo = () => o.button('Undo', section());
  async function revoke(id = 'inv_dana') {
    await openPanel(id);
    await o.press(revokeButton());
    await goAhead(o);
  }
  async function revoked() {
    await revoke();
    await o.emit(LIST_PENDING, [CASTILLO_INVITE]);
    await o.resolve(0);
  }

  it('opens on the address, its expiry, and what it gives, and closing returns focus', async () => {
    await openPanel('inv_dana');
    expect(o.path()).toBe('?invite=inv_dana');
    expect(text(panel()!.querySelector('h2'))).toBe(DANA);
    expect(text(panel()!.querySelector('h2 + p'))).toBe('Expires Oct 23, 2026');
    expect(text(panel()!.querySelector('app-staff-access-text'))).toBe(
      'RoleManagerRunsWednesday Coed Slow-Pitch',
    );
    expect(text(panel())).not.toContain('Revoke it to invite this address again.');
    await o.escape();
    expect(panel()).toBeNull();
    expect(o.path()).toBe('');
    expect(document.activeElement).toBe(o.row('inv_dana'));
    expect(o.calls()).toEqual([]);
  });

  it('lists what an invited coach will coach, each linked to where that changes', async () => {
    await openPanel('inv_coach');
    expect(o.summary('inv_coach')).toBe('Coach of Junior Beach Volleyball Camp');
    expect(panel()!.querySelector('app-staff-coaching a')!.getAttribute('href')).toBe(
      `/app/organizations/${COASTAL.slug}/camps/junior-beach-volleyball-camp#coaches`,
    );
  });

  it('heads what an invited coach will coach "Coach of", with where coaches are added', async () => {
    await openPanel('inv_coach');
    expect(text(panel()!.querySelector('app-staff-coaching'))).toBe(
      'Coach ofJunior Beach Volleyball CampCoaches are added on the page of the camp or training program.',
    );
  });

  it('says what to do about an expired invite', async () => {
    await openPanel('inv_castillo');
    expect(text(panel()!.querySelector('h2 + p'))).toBe('Expired Oct 2, 2026');
    expect(text(panel())).toContain('Revoke it to invite this address again.');
  });

  it('an address that names no invite shows the list and goes from the address bar', async () => {
    await open({ at: '?invite=inv_none' });
    expect(panel()).toBeNull();
    expect(o.path()).toBe('');
  });

  it('an admin reads an owner’s or an admin’s invite and revokes only a manager’s or a coach’s', async () => {
    const later = adminInvite('inv_later', NOW + DAY);
    const past = adminInvite('inv_past', NOW - DAY);
    await open({ as: 'admin', invites: [DANA_INVITE, later, past] });
    await o.openRow('inv_later');
    expect(text(panel())).toContain('Only an owner can revoke this.');
    expect(text(panel())).not.toContain('Ask one to');
    expect(revokeButton()).toBeUndefined();
    await o.escape();
    await o.openRow('inv_past');
    expect(text(panel())).toContain(
      'Only an owner can revoke this. Ask one to, and then you can invite this address again.',
    );
    await o.escape();
    await o.openRow('inv_dana');
    expect(revokeButton()).toBeDefined();
  });

  describe('Revoke', () => {
    it('asks first, over the panel, and a dismissed question revokes nothing', async () => {
      await openPanel('inv_dana');
      await expectQuestion(o, () => o.press(revokeButton()), revokeButton, {
        heading: `Revoke the invite to ${DANA}?`,
        body: 'Its link stops working. You can undo this right after.',
        action: 'Revoke invite',
      });
      expect(panel()).not.toBeNull();
    });

    it('promises no Undo for an invite that has expired', async () => {
      await openPanel('inv_castillo');
      await o.press(revokeButton());
      expect(text(question())).toContain('Its link has already expired.');
      expect(text(question())).not.toContain('undo');
    });

    it('the question goes when someone else takes the invite away, and focus goes to why', async () => {
      await openPanel('inv_dana');
      await o.press(revokeButton());
      await o.emit(LIST_PENDING, [CASTILLO_INVITE]);
      expect(question()).toBeNull();
      expect(document.activeElement).toBe(alert());
      expect(o.calls()).toEqual([]);
    });

    it('the question goes when Back closes the panel', async () => {
      await openPanel('inv_dana');
      await o.press(revokeButton());
      await o.back();
      expect(question()).toBeNull();
      expect(panel()).toBeNull();
      expect(o.calls()).toEqual([]);
    });

    it('once confirmed closes the panel, says so above the list, and focuses that', async () => {
      await revoke();
      expect(o.calls()).toEqual([[REVOKE, { inviteId: 'inv_dana' }]]);
      expect(o.find('[role="alertdialog"]')).toBeNull();
      expect(o.button('Revoking…', panel()!)!.getAttribute('aria-disabled')).toBe('true');
      await o.press(o.button('Revoking…', panel()!));
      expect(o.calls()).toHaveLength(1);
      await o.emit(LIST_PENDING, [CASTILLO_INVITE]);
      expect(text(panel())).not.toContain('no longer pending');
      await o.resolve(0);
      expect(panel()).toBeNull();
      expect(o.path()).toBe('');
      expect(text(notice())).toBe(`Invite to ${DANA} revoked. Its link no longer works.Undo`);
      expect(notice()!.contains(document.activeElement)).toBe(true);
      expect(o.row('inv_dana')).toBeNull();
    });

    const failures: [string, Error, string][] = [
      [
        'a refusal',
        new ConvexError({ code: 'notPending' }),
        `The invite to ${DANA} could not be revoked. ${INVITE_MESSAGES.revokeNotPending}`,
      ],
      [
        'a server error',
        new Error('secret'),
        `The invite to ${DANA} could not be revoked. The invite is unchanged. Reload the page and try again.`,
      ],
      [
        'no connection',
        new ConvexOfflineError(),
        "You're offline. Nothing was sent. The invite is unchanged. Try again when you're connected.",
      ],
    ];
    for (const [name, failure, says] of failures) {
      it(`${name} keeps the panel open, with focus on why`, async () => {
        await revoke();
        await o.reject(0, failure);
        expect(text(alert())).toBe(says);
        expect(document.activeElement).toBe(alert());
        expect(revokeButton()).toBeDefined();
        expect(notice()).toBeNull();
      });
    }

    it('shows why it failed on the page, with focus, after Back closed the panel', async () => {
      await revoke();
      await o.back();
      expect(panel()).toBeNull();
      await o.reject(0, new Error('secret'));
      const failure = section().querySelector('[role="alert"]');
      expect(text(failure)).toContain('could not be revoked.');
      expect(document.activeElement).toBe(failure);
    });

    it('says an invite that someone else took away is no longer pending', async () => {
      await openPanel('inv_dana');
      await o.emit(LIST_PENDING, [CASTILLO_INVITE]);
      expect(text(alert())).toContain('This invite is no longer pending.');
      expect(revokeButton()).toBeUndefined();
      await o.press(o.button('Close', panel()!));
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(o.find('#pending-heading'));
    });
  });

  describe('Undo', () => {
    it('restores the invite and says so', async () => {
      await revoked();
      await o.press(undo());
      expect(o.calls()[1]).toEqual([RESTORE, { inviteId: 'inv_dana' }]);
      expect(text(notice())).toContain('Undoing…');
      await o.resolve(1);
      await o.emit(LIST_PENDING, PENDING);
      expect(text(notice())).toBe(`Invite to ${DANA} restored. Its link works again.`);
      expect(notice()!.contains(document.activeElement)).toBe(true);
      expect(o.row('inv_dana')).not.toBeNull();
    });

    const refusals: [string, string][] = [
      ['windowPassed', INVITE_MESSAGES.restoreWindowPassed],
      ['expired', INVITE_MESSAGES.restoreExpired],
      ['alreadyInvited', INVITE_MESSAGES.restoreAlreadyInvited(DANA)],
      ['alreadyMember', INVITE_MESSAGES.alreadyMember(DANA)],
      ['leaguesGone', INVITE_MESSAGES.restoreLeaguesGone],
      ['notRevoked', INVITE_MESSAGES.restoreNotRevoked],
      ['', 'It could not be restored. Reload the page, then invite this address again.'],
    ];
    for (const [code, says] of refusals) {
      it(`refused with ${code || 'no reason'}: says why and goes`, async () => {
        await revoked();
        await o.press(undo());
        await o.reject(1, code ? new ConvexError({ code }) : new Error('secret'));
        expect(text(notice())).toContain(says);
        expect(text(notice())).not.toContain('secret');
        expect(undo()).toBeUndefined();
        expect(notice()!.contains(document.activeElement)).toBe(true);
      });
    }

    it('offline, sends nothing, says so, and stays', async () => {
      await revoked();
      await o.online(false);
      await o.press(undo());
      expect(o.calls()).toHaveLength(1);
      expect(text(notice())).toContain("You're offline.");
      expect(undo()).toBeDefined();
    });

    describe('for 10 minutes', () => {
      beforeEach(() => {
        fakeTimeouts = true;
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        vi.setSystemTime(NOW);
      });
      async function wait(ms: number) {
        await vi.advanceTimersByTimeAsync(ms);
        await o.flush();
      }

      it('goes when they have passed, and gives its focus to what was said', async () => {
        await revoked();
        await wait(INVITE_RESTORE_WINDOW_MS - 1000);
        undo()!.focus();
        await wait(1000);
        expect(undo()).toBeUndefined();
        expect(text(notice())).toBe(`Invite to ${DANA} revoked. Its link no longer works.`);
        expect(notice()!.contains(document.activeElement)).toBe(true);
      });

      it('leaves focus alone when Undo did not have it', async () => {
        await revoked();
        o.row('inv_castillo').focus();
        await wait(INVITE_RESTORE_WINDOW_MS);
        expect(undo()).toBeUndefined();
        expect(document.activeElement).toBe(o.row('inv_castillo'));
      });

      it('takes a note about the connection with it', async () => {
        await revoked();
        await o.online(false);
        await o.press(undo());
        await wait(INVITE_RESTORE_WINDOW_MS);
        expect(text(notice())).not.toContain('offline');
      });

      it('stays while a press on it is on its way', async () => {
        await revoked();
        await o.press(undo());
        await wait(INVITE_RESTORE_WINDOW_MS);
        expect(o.button('Undoing…', section())).toBeDefined();
        await o.resolve(1);
        expect(text(notice())).toContain('restored.');
      });

      it('says why when a press on it is refused after they passed', async () => {
        await revoked();
        await o.press(undo());
        await wait(INVITE_RESTORE_WINDOW_MS);
        await o.reject(1, new ConvexError({ code: 'windowPassed' }));
        expect(text(notice())).toContain(INVITE_MESSAGES.restoreWindowPassed);
        expect(undo()).toBeUndefined();
        expect(o.button('Undoing…', section())).toBeUndefined();
        expect(notice()!.contains(document.activeElement)).toBe(true);
      });
    });
  });
});
