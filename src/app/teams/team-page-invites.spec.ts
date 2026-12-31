import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import { INVITE_MESSAGES } from '../../../convex/lib/inviteInput';
import { TEAM_INVITE_MESSAGES } from '../../../convex/lib/teamInviteInput';
import { ConvexOfflineError } from '../core/data/convex';
import { openAdmin, text } from '../organizations/admin/testing/admin-harness';
import { CAP_NOTE } from '../organizations/admin/note-classes';
import { expectBareCard } from '../ui/testing/card';
import { allRadiusClasses } from '../ui/testing/radius-classes';
import { expectSkeletonBoxes } from '../ui/testing/skeleton-boxes';
import { TeamPage } from './team-page';
import { expectPendingSpinner } from '../ui/testing/spinner';
import { fieldShape, formShapes, inputShape, shapeOf } from '../ui/testing/form-shapes';
import { NO_TEAM_GAMES, TEAM_GAMES } from './testing/team-games';
import { expectQuestion, goAhead } from '../organizations/admin/testing/question';

const GET = 'teams:getForMember';
const LIST_PENDING = 'teamInvites:listPending';
const CREATE = 'teamInvites:create';
const REVOKE = 'teamInvites:revoke';
const URL = '/app/teams/team_sharks';
const ROUTES = [{ path: 'app/teams/:teamId', component: TeamPage }];
const NOW = Date.UTC(2026, 9, 11, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const TOKEN = 'Qm7Zp2vXr9LkT4cW1yNe8HsA0dUfGj3bVo6iRqKx5Ey';

const LINK_LABEL_CLASSES =
  'flex w-fit items-center gap-2 text-sm leading-snug font-medium select-none';
const LINK_LABEL_ADDITIONS = [
  '*:data-[slot=field]:p-2.5',
  'dark:has-data-checked:bg-primary/10',
  'dark:has-data-checked:border-primary/20',
  'group-data-[disabled=true]/field:opacity-50',
  'group-data-[disabled=true]:opacity-50',
  'group-data-[disabled=true]:pointer-events-none',
  'group/field-label',
  'has-[>[data-slot=field]]:border',
  'has-[>[data-slot=field]]:flex-col',
  'has-[>[data-slot=field]]:rounded-lg',
  'has-[>[data-slot=field]]:w-full',
  'has-data-checked:bg-primary/5',
  'has-data-checked:border-primary/30',
  'peer-disabled:cursor-not-allowed',
  'peer-disabled:opacity-50',
  'peer/field-label',
].join(' ');
const LINK_TEXTAREA_CLASSES =
  'border-input dark:bg-input/30 rounded-lg border bg-transparent px-2.5 py-2 text-base transition-colors md:text-sm placeholder:text-muted-foreground flex field-sizing-content min-h-16 w-full disabled:cursor-not-allowed disabled:opacity-50 resize-none font-mono break-all';
const LINK_TEXTAREA_ADDITIONS = [
  'dark:data-[matches-spartan-invalid=true]:border-destructive/50',
  'dark:data-[matches-spartan-invalid=true]:ring-destructive/40',
  'dark:disabled:bg-input/80',
  'data-[matches-spartan-invalid=true]:border-destructive',
  'data-[matches-spartan-invalid=true]:ring-3',
  'data-[matches-spartan-invalid=true]:ring-destructive/20',
  'disabled:bg-input/50',
].join(' ');
const sorted = (classes: string) => classes.split(/\s+/).filter(Boolean).sort();

const SHARKS = {
  name: 'Sand Sharks',
  organization: { name: 'Gulf Coast Sport & Social', slug: 'gulf-coast-sport-social' },
  league: { name: 'Sunday Reverse Coed 4s', slug: 'sunday-reverse-coed-4s' },
  season: { name: 'Summer 2027', slug: 'summer-2027' },
  minimumRosterSize: 4,
  rosterCount: 1,
  roster: [{ rosterEntryId: 're_1', name: 'Tasha Greene', isCaptain: true, isViewer: true }],
  viewerIsCaptain: true,
  viewerCanManage: true,
};
const PENDING = {
  rows: [
    { inviteId: 'ti_devon', email: 'devon.park@example.com', expiresAt: NOW + 13 * DAY },
    { inviteId: 'ti_kai', email: 'kai.nakamura@example.com', expiresAt: NOW - DAY },
  ],
  total: 2,
};

describe('TeamPage: invites', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let timeoutsFaked: boolean;

  beforeEach(() => {
    timeoutsFaked = false;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function open(team: object = SHARKS, pending: object | null = PENDING, url = URL) {
    o = await openAdmin(ROUTES, url);
    o.convex.answerEvery(TEAM_GAMES, NO_TEAM_GAMES);
    if (timeoutsFaked) {
      // The harness flush waits on a real setTimeout, which a faked one never fires.
      o.flush = async () => {
        await o.harness.fixture.whenStable();
        await vi.advanceTimersByTimeAsync(0);
        await o.harness.fixture.whenStable();
      };
    }
    o.acceptToken();
    await o.flush();
    o.subscription(GET)!.emit(team);
    await o.flush();
    if (pending) o.subscription(LIST_PENDING)?.emit(pending);
    await o.flush();
  }

  const main = () => o.harness.routeNativeElement!.querySelector('main')!;
  const panel = () => document.querySelector<HTMLElement>('#invite-form');
  const inviteButton = () =>
    [...main().querySelectorAll('button')].find((b) => text(b) === 'Invite players');
  const email = () => document.querySelector<HTMLInputElement>('#email')!;
  const submitButton = () =>
    document.querySelector<HTMLButtonElement>('#invite-form button[type="submit"]')!;
  const panelButton = (label: string) =>
    [...panel()!.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      text(b)?.includes(label),
    )!;

  async function openForm(team?: object, pending?: object | null) {
    await open(team, pending);
    inviteButton()!.click();
    await o.flush();
  }
  const pendingRows = () => [...main().querySelectorAll<HTMLElement>('#pending-list > li')];
  const pendingSection = () => main().querySelector('section[aria-labelledby="pending-heading"]');
  const calls = () => o.convex.calls.map((c) => [c.name, c.args]);
  const linkBox = () => document.querySelector<HTMLTextAreaElement>('#invite-link')!;
  const copyStatus = () => document.querySelector<HTMLElement>('#copy-status')!;
  const copyButton = () =>
    [...document.querySelectorAll<HTMLButtonElement>('#invite-form button')].find((b) =>
      /Cop(y link|ied)/.test(b.textContent ?? ''),
    )!;

  async function type(value: string) {
    email().value = value;
    email().dispatchEvent(new Event('input'));
    await o.harness.fixture.whenStable();
  }

  async function submit() {
    submitButton().click();
    await o.flush();
  }

  async function createInvite() {
    await type('  Devon.Park@Example.com ');
    await submit();
    o.convex.calls[0].resolve({ inviteId: 'ti_new', token: TOKEN, expiresAt: NOW + 14 * DAY });
    await o.flush();
  }

  it('while the pending list loads, every placeholder is drawn through the skeleton', async () => {
    await open(SHARKS, null);
    expectSkeletonBoxes(pendingSection()!, { 'rounded-lg': 2, 'rounded-md': 4 });
  });

  it('while the pending list loads, each row mark is rounded-lg and its text bars are rounded-md', async () => {
    await open(SHARKS, null);
    const loading = pendingSection()!.querySelector('[aria-hidden="true"].divide-y')!;
    const rows = loading.querySelectorAll(':scope > div');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(allRadiusClasses(row.querySelectorAll('[class*="animate-pulse"]'))).toEqual([
        ['rounded-lg'],
        ['rounded-md'],
        ['rounded-md'],
      ]);
    }
  });

  it('the captain sees the pending count beside the roster count, the pending list, and the form', async () => {
    await open();
    expect(o.subscription(LIST_PENDING)?.args).toEqual({ teamId: 'team_sharks' });
    expect(text(main().querySelector('[data-testid="roster-count"]'))).toBe('1 of 4 players');
    expect(text(main().querySelector('[data-testid="roster-count"]')?.parentElement)).toBe(
      '1 of 4 players · 2 pending invites',
    );
    expect(main().textContent).toContain(
      'You’re the captain. You invite players and manage the roster.',
    );
    expect(text(pendingSection()?.querySelector('h2 + p'))).toBe('2');
    expect(
      pendingRows().map((row) =>
        [...row.querySelectorAll('h3, p, button')].map((element) => text(element)),
      ),
    ).toEqual([
      [
        'devon.park@example.com',
        'Expires Oct 24, 2026',
        'Revoke the invite to devon.park@example.com',
      ],
      [
        'kai.nakamura@example.com',
        'Expired Oct 10, 2026',
        'Revoke it to invite this address again.',
        'Revoke the invite to kai.nakamura@example.com',
      ],
    ]);
    expect(inviteButton()?.getAttribute('aria-haspopup')).toBe('dialog');
    expect(panel()).toBeNull();
    expect(main().querySelector('form')).toBeNull();
  });

  it('one pending invite reads in the singular, and none shows the empty state', async () => {
    await open(SHARKS, { rows: [PENDING.rows[0]], total: 1 });
    expect(text(main().querySelector('[data-testid="pending-count"]'))).toBe('1 pending invite');
    TestBed.resetTestingModule();
    await open(SHARKS, { rows: [], total: 0 });
    expect(text(main().querySelector('[data-testid="pending-count"]'))).toBe('0 pending invites');
    expect(pendingSection()?.textContent).toContain('No pending invites');
  });

  it('an organizer of the league gets the controls and the organizer line', async () => {
    await open({
      ...SHARKS,
      viewerIsCaptain: false,
      roster: [{ ...SHARKS.roster[0], isViewer: false }],
    });
    expect(main().textContent).toContain(
      'You’re an organizer of Summer 2027 · Sunday Reverse Coed 4s, so you can manage this team’s roster.',
    );
    expect(main().textContent).not.toContain('You’re the captain.');
    expect(inviteButton()).toBeDefined();
    expect(pendingRows()).toHaveLength(2);
  });

  it('a member who cannot manage the team gets no form, no pending list, and no addresses, and asks for none', async () => {
    await open({ ...SHARKS, viewerIsCaptain: false, viewerCanManage: false }, null);
    expect(o.subscription(LIST_PENDING)).toBeUndefined();
    expect(panel()).toBeNull();
    expect(pendingSection()).toBeNull();
    expect(main().querySelector('[data-testid="pending-count"]')).toBeNull();
    expect(main().textContent).not.toContain('@');
    expect(inviteButton()).toBeUndefined();
  });

  it('a pending list that fails says so and keeps the form', async () => {
    await open(SHARKS, null);
    o.subscription(LIST_PENDING)!.fail(new Error('Server Error'));
    await o.flush();
    expect(pendingSection()?.textContent).toContain('The pending invites could not be loaded.');
    expect(inviteButton()).toBeDefined();
  });

  describe('the invite panel and the #invite landing', () => {
    it('opens from Invite players with focus on Email, and Close returns focus to the button', async () => {
      await openForm();
      expect(text(panel()!.querySelector('h2'))).toBe('Invite players');
      expect(document.activeElement).toBe(email());
      panel()!
        .closest('hlm-sheet-content')!
        .querySelector<HTMLButtonElement>('button[aria-label="Close"]')!
        .click();
      await o.flush();
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(inviteButton());
    });

    it('closed after the last place went, moves focus to the full note', async () => {
      await openForm();
      o.subscription(GET)!.emit({ ...SHARKS, maxRosterSize: SHARKS.rosterCount });
      await o.flush();
      expect(document.querySelectorAll('[id="invite"]')).toHaveLength(1);
      document.querySelector<HTMLElement>('[aria-label="Close"]')!.click();
      await o.flush();
      expect(document.activeElement).toBe(document.querySelector('#team-full-heading'));
    });

    it('opened at #invite, opens the panel once the team has answered', async () => {
      await open(SHARKS, null, `${URL}#invite`);
      expect(panel()).not.toBeNull();
      expect(document.activeElement).toBe(email());
    });

    it('a pending list that changes after the landing neither reopens the panel nor moves focus', async () => {
      await open(SHARKS, PENDING, `${URL}#invite`);
      panelButton('Create invite link').focus();
      o.subscription(LIST_PENDING)!.emit({ rows: PENDING.rows.slice(0, 1), total: 1 });
      await o.flush();
      expect(document.activeElement).toBe(panelButton('Create invite link'));
    });

    it('a member who cannot manage the team opened at #invite gets no panel and no focus change', async () => {
      await open(
        { ...SHARKS, viewerIsCaptain: false, viewerCanManage: false },
        null,
        `${URL}#invite`,
      );
      expect(panel()).toBeNull();
      expect(main().contains(document.activeElement)).toBe(false);
    });
  });

  describe('cards', () => {
    it('draws the pending list as a bare helm card', async () => {
      await open();
      expectBareCard(pendingSection(), 'overflow-hidden');
    });
  });

  describe('creating an invite', () => {
    it('an empty or malformed address shows the field error and focuses Email, and sends nothing', async () => {
      await openForm();
      await submit();
      expect(text(document.querySelector('#email-error'))).toBe(INVITE_MESSAGES.emailEmpty);
      expect(document.activeElement).toBe(email());
      await type('x@');
      await submit();
      expect(text(document.querySelector('#email-error'))).toBe(INVITE_MESSAGES.emailInvalid);
      expect(calls()).toEqual([]);
    });

    it('sends the trimmed, lowercased address, then shows the link once with its heading focused', async () => {
      await openForm();
      await type('  Devon.Park@Example.com ');
      await submit();
      expect(calls()).toEqual([
        [CREATE, { teamId: 'team_sharks', email: 'devon.park@example.com' }],
      ]);
      expect(o.convex.calls[0].kind).toBe('action');
      expect(text(submitButton())).toBe('Creating invite link…');
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
      expectPendingSpinner(submitButton());
      o.convex.calls[0].resolve({ inviteId: 'ti_new', token: TOKEN, expiresAt: NOW + 14 * DAY });
      await o.flush();
      expect(linkBox().value).toBe(`${window.location.origin}/teams/join#${TOKEN}`);
      expect(document.activeElement).toBe(document.querySelector('#invite-link-heading'));
      expect(panel()?.textContent).toContain(
        'Send this link to devon.park@example.com yourself, by email or text. It works until Oct 25, 2026.',
      );
    });

    it('a refusal from the server shows under Email and keeps the address', async () => {
      await openForm();
      await type('kai.nakamura@example.com');
      await submit();
      const message = TEAM_INVITE_MESSAGES.alreadyInvited('kai.nakamura@example.com');
      o.convex.calls[0].reject(
        new ConvexError({ field: 'email', code: 'alreadyInvited', message }),
      );
      await o.flush();
      expect(text(document.querySelector('#email-error'))).toBe(message);
      expect(email().value).toBe('kai.nakamura@example.com');
      expect(document.activeElement).toBe(email());
    });

    it('offline, the press shows the offline alert, sends nothing, and keeps the address', async () => {
      await openForm();
      await type('x@example.com');
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      await o.harness.fixture.whenStable();
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
      await submit();
      expect(calls()).toEqual([]);
      const box = document.querySelector<HTMLElement>('#invite-form [data-slot="alert"]')!;
      expect(text(box)).toBe(
        "You're offline. Nothing was sent. The address is still here. Try again when you're connected.",
      );
      expect(document.activeElement).toBe(box);
      expect(email().value).toBe('x@example.com');
    });

    it('any other failure shows the failure alert', async () => {
      await openForm();
      await type('x@example.com');
      await submit();
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      expect(text(document.querySelector('#invite-form [data-slot="alert"]'))).toBe(
        'The invite could not be created. Check your connection and try again.',
      );
      expect(document.body.textContent).not.toContain('secret');
    });

    it('Invite someone else clears the link and the address, and focuses Email', async () => {
      await openForm();
      await createInvite();
      const again = [...document.querySelectorAll<HTMLButtonElement>('#invite-form button')].find(
        (b) => text(b)?.includes('Invite someone else'),
      )!;
      again.click();
      await o.flush();
      expect(document.querySelector('#invite-link')).toBeNull();
      expect(document.body.textContent).not.toContain(TOKEN);
      expect(email().value).toBe('');
      expect(document.activeElement).toBe(email());
    });

    it('keeps the link to copy until Done, which closes the panel and returns focus', async () => {
      await openForm();
      await createInvite();
      expect(linkBox().value).toContain(TOKEN);
      panelButton('Done').click();
      await o.flush();
      expect(panel()).toBeNull();
      expect(document.body.textContent).not.toContain(TOKEN);
      expect(document.activeElement).toBe(inviteButton());
    });

    it('stays open while the link is being created', async () => {
      await openForm();
      await type('x@example.com');
      await submit();
      panel()!
        .closest('hlm-sheet-content')!
        .querySelector<HTMLButtonElement>('button[aria-label="Close"]')!
        .click();
      await o.flush();
      expect(email().value).toBe('x@example.com');
    });

    it('a ConvexOfflineError at call time shows the offline alert', async () => {
      await openForm();
      await type('x@example.com');
      await submit();
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(document.querySelector('#invite-form [data-slot="alert"]'))).toContain(
        'The address is still here.',
      );
    });
  });

  describe('copying the link', () => {
    function stubClipboard(writeText: unknown) {
      Object.defineProperty(window.navigator, 'clipboard', {
        value: writeText === undefined ? undefined : { writeText },
        configurable: true,
      });
    }
    afterEach(() => stubClipboard(undefined));

    it('writes the link, says "Copied", and keeps focus on the button', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      stubClipboard(writeText);
      await openForm();
      await createInvite();
      copyButton().focus();
      copyButton().click();
      await o.flush();
      expect(writeText).toHaveBeenCalledExactlyOnceWith(
        `${window.location.origin}/teams/join#${TOKEN}`,
      );
      expect(text(copyButton())).toBe('Copied');
      expect(text(copyStatus())).toBe('Link copied.');
      expect(document.activeElement).toBe(copyButton());
    });

    it('a blocked clipboard shows the copy-blocked message, and the link stays selectable', async () => {
      stubClipboard(vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError')));
      await openForm();
      await createInvite();
      copyButton().click();
      await o.flush();
      expect(text(copyStatus())).toBe('Couldn’t copy. Select the link and copy it.');
      expect(copyStatus().getAttribute('role')).toBe('status');
      expect(copyStatus().classList.contains('text-destructive')).toBe(true);
      expect(text(copyButton())).toBe('Copy link');
      expect(linkBox().readOnly).toBe(true);
      expect(linkBox().disabled).toBe(false);
      expect(linkBox().value).toBe(`${window.location.origin}/teams/join#${TOKEN}`);
    });

    it('a missing clipboard shows the same message', async () => {
      stubClipboard(undefined);
      await openForm();
      await createInvite();
      copyButton().click();
      await o.flush();
      expect(text(copyStatus())).toBe('Couldn’t copy. Select the link and copy it.');
    });
  });

  describe('the field markup the helm directives draw', () => {
    const shapes = (invalid: boolean) => [
      shapeOf('field-group'),
      fieldShape(invalid),
      shapeOf('field-label', { for: 'email' }),
      inputShape(
        'email',
        {
          name: 'form.email',
          type: 'email',
          autocomplete: 'off',
          'aria-describedby': invalid ? 'email-description email-error' : 'email-description',
        },
        invalid,
      ),
      shapeOf('field-description', { id: 'email-description' }),
      ...(invalid ? [shapeOf('field-error', { id: 'email-error' })] : []),
    ];

    it('draws the same elements, class sets, and attributes when valid', async () => {
      await openForm();
      expect(formShapes(panel()!)).toEqual(shapes(false));
    });

    it('marks Email invalid and ties its error to it after an empty submit', async () => {
      await openForm();
      await submit();
      expect(formShapes(panel()!)).toEqual(shapes(true));
    });

    it('marks Email invalid when the server refuses the address', async () => {
      await openForm();
      await type('kai.nakamura@example.com');
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          field: 'email',
          code: 'alreadyInvited',
          message: TEAM_INVITE_MESSAGES.alreadyInvited('kai.nakamura@example.com'),
        }),
      );
      await o.flush();
      expect(formShapes(panel()!)).toEqual(shapes(true));
    });

    it('draws the invite link with a vertical field, the label, and the read-only textarea', async () => {
      await openForm();
      await createInvite();
      expect(formShapes(panel()!)).toEqual([
        shapeOf('field', { 'data-orientation': 'vertical' }, 'mt-5'),
        {
          ...shapeOf('field-label', { for: 'invite-link' }),
          classes: sorted(`${LINK_LABEL_CLASSES} ${LINK_LABEL_ADDITIONS}`),
        },
        {
          ...shapeOf('textarea', {
            id: 'invite-link',
            readonly: '',
            'aria-describedby': 'copy-status',
          }),
          classes: sorted(`${LINK_TEXTAREA_CLASSES} ${LINK_TEXTAREA_ADDITIONS}`),
        },
      ]);
      expect(linkBox().getAttribute('spellcheck')).toBe('false');
      expect(linkBox().getAttribute('rows')).toBe('3');
    });
  });

  describe('the pending list while the page stays open', () => {
    const HOUR = 60 * 60 * 1000;
    const ahead = (expiresAt: number) => ({
      rows: [
        { inviteId: 'ti_devon', email: 'devon.park@example.com', expiresAt },
        { inviteId: 'ti_kai', email: 'kai.nakamura@example.com', expiresAt: NOW + 13 * DAY },
      ],
      total: 2,
    });
    const firstRow = () => text(pendingRows()[0]);
    const secondRow = () => text(pendingRows()[1]);

    describe('with the timers faked', () => {
      beforeEach(() => {
        timeoutsFaked = true;
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        vi.setSystemTime(NOW);
      });

      async function hoursPass(hours: number) {
        await vi.advanceTimersByTimeAsync(hours * HOUR);
        await o.flush();
      }

      it('an invite that expires turns to "Expired <date>" with the clock-alert icon, the hint, and no reload', async () => {
        await open(SHARKS, ahead(NOW + HOUR));
        expect(firstRow()).toContain('Expires Oct 11, 2026');
        await hoursPass(1);
        expect(firstRow()).toContain('Expired Oct 11, 2026');
        expect(firstRow()).not.toContain('Expires');
        expect(firstRow()).toContain('Revoke it to invite this address again.');
        const mark = pendingRows()[0].querySelector('ng-icon[name="lucideClockAlert"]')!;
        expect(mark.parentElement!.classList.contains('text-destructive')).toBe(true);
        expect(pendingRows()[0].querySelector('ng-icon[name="lucideClock"]')).toBeNull();
        expect(o.convex.calls).toEqual([]);
      });

      it('leaves the other rows unchanged', async () => {
        await open(SHARKS, ahead(NOW + HOUR));
        const before = secondRow();
        await hoursPass(1);
        expect(secondRow()).toBe(before);
        expect(secondRow()).toContain('Expires Oct 24, 2026');
      });

      it('keeps focus where it was and shows no status or alert', async () => {
        await open(SHARKS, ahead(NOW + HOUR));
        const revoke = pendingRows()[1].querySelector('button')!;
        revoke.focus();
        await hoursPass(1);
        expect(firstRow()).toContain('Expired');
        expect(document.activeElement).toBe(revoke);
        expect(
          pendingSection()!.querySelector('[data-slot="alert"], [role="status"], [role="alert"]'),
        ).toBeNull();
      });
    });

    describe('a hidden tab', () => {
      it('reads Expired once the tab becomes visible after the expiry', async () => {
        await open(SHARKS, ahead(NOW + HOUR));
        const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        vi.setSystemTime(NOW + 2 * HOUR);
        document.dispatchEvent(new Event('visibilitychange'));
        await o.flush();
        expect(firstRow()).toContain('Expires Oct 11, 2026');
        visibility.mockReturnValue('visible');
        document.dispatchEvent(new Event('visibilitychange'));
        await o.flush();
        expect(firstRow()).toContain('Expired Oct 11, 2026');
        expect(secondRow()).toContain('Expires');
      });
    });
  });

  describe('the cap note', () => {
    const invites = (count: number) =>
      Array.from({ length: count }, (_, n) => ({
        inviteId: `ti_${n}`,
        email: `invitee-${String(n + 1).padStart(3, '0')}@example.test`,
        expiresAt: NOW + 13 * DAY,
      }));
    const note = () => pendingSection()!.querySelector<HTMLElement>('p.border-t');
    const count = () => text(pendingSection()!.querySelector('h2 + p'));

    it('says the list is cut short when the total is past the rows, and the header count stays the total', async () => {
      await open(SHARKS, { rows: invites(200), total: 201 });
      expect(pendingRows()).toHaveLength(200);
      expect(text(note())).toBe('Showing the first 200 of 201 pending invites.');
      expect(note()!.tagName).toBe('P');
      expect(sorted(note()!.className)).toEqual(sorted(CAP_NOTE));
      expect(count()).toBe('201');
    });

    it('ends the card, after the list', async () => {
      await open(SHARKS, { rows: invites(200), total: 201 });
      const card = pendingSection()!;
      expect(card.lastElementChild).toBe(note());
      expect(note()!.previousElementSibling).toBe(card.querySelector('#pending-list'));
    });

    it.each([
      ['2 of 2', 2, 2],
      ['200 of 200', 200, 200],
      ['an empty list', 0, 0],
    ])('shows no note for %s', async (_title, shown, total) => {
      await open(SHARKS, { rows: invites(shown), total });
      expect(note()).toBeNull();
      expect(pendingSection()!.textContent).not.toContain('Showing the first');
    });

    it('drops the note when a revoke brings the total to the rows shown', async () => {
      await open(SHARKS, { rows: invites(200), total: 201 });
      expect(note()).not.toBeNull();
      pendingRows()[0].querySelector<HTMLButtonElement>('button')!.click();
      await o.flush();
      await goAhead(o);
      o.convex.calls[0].resolve(null);
      o.subscription(LIST_PENDING)!.emit({ rows: invites(200), total: 200 });
      await o.flush();
      expect(note()).toBeNull();
      expect(pendingRows()).toHaveLength(200);
    });
  });

  describe('Revoke', () => {
    const revokeButton = (n: number) =>
      pendingRows()[n].querySelector<HTMLButtonElement>('button')!;
    const statusBox = () => pendingSection()?.querySelector<HTMLElement>('[data-slot="alert"]');

    it('asks first, and a dismissed question revokes nothing', async () => {
      await open();
      const press = async () => {
        revokeButton(1).click();
        await o.flush();
      };
      await expectQuestion(o, press, () => revokeButton(1), {
        heading: 'Revoke the invite to kai.nakamura@example.com?',
        body: 'Its link stops working. To invite them again, create a new invite.',
        action: 'Revoke invite',
      });
    });

    it('once confirmed, a status above the list says so and takes focus', async () => {
      await open();
      revokeButton(1).click();
      await o.flush();
      await goAhead(o);
      expect(calls()).toEqual([[REVOKE, { inviteId: 'ti_kai' }]]);
      expect(o.convex.calls[0].kind).toBe('mutation');
      o.convex.calls[0].resolve(null);
      o.subscription(LIST_PENDING)!.emit({ rows: [PENDING.rows[0]], total: 1 });
      await o.flush();
      expect(statusBox()?.getAttribute('role')).toBe('status');
      expect(text(statusBox())).toBe(
        'Invite to kai.nakamura@example.com revoked. Its link no longer works. You can invite this address again.',
      );
      expect(document.activeElement).toBe(statusBox());
      expect(pendingRows()).toHaveLength(1);
    });

    it('a failed revoke shows the failure alert and keeps the row', async () => {
      await open();
      revokeButton(0).click();
      await o.flush();
      await goAhead(o);
      o.convex.calls[0].reject(new Error('Server Error'));
      await o.flush();
      expect(statusBox()?.getAttribute('role')).toBe('alert');
      expect(text(statusBox())).toBe(
        'The invite could not be revoked. Check your connection and try again.',
      );
      expect(pendingRows()).toHaveLength(2);
    });

    describe('offline', () => {
      const OFFLINE_TEXT =
        "You're offline. Nothing was sent. The invite is unchanged. Try again when you're connected.";
      const list = () => pendingSection()!.querySelector('#pending-list')!;

      async function goOffline() {
        vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
        window.dispatchEvent(new Event('offline'));
        TestBed.tick();
        await o.harness.fixture.whenStable();
      }

      async function comeOnline() {
        vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
        window.dispatchEvent(new Event('online'));
        TestBed.tick();
        await o.harness.fixture.whenStable();
      }

      it('marks each Revoke aria-disabled and dimmed', async () => {
        await open();
        await goOffline();
        for (const n of [0, 1]) {
          expect(revokeButton(n).getAttribute('aria-disabled')).toBe('true');
          expect(revokeButton(n).classList.contains('opacity-50')).toBe(true);
          expect(revokeButton(n).hasAttribute('disabled')).toBe(false);
        }
      });

      it('a press sends nothing, shows the offline alert above the list with focus, and keeps every row', async () => {
        await open();
        await goOffline();
        revokeButton(1).click();
        await o.flush();
        expect(o.convex.calls).toEqual([]);
        expect(statusBox()?.getAttribute('role')).toBe('alert');
        expect(text(statusBox())).toBe(OFFLINE_TEXT);
        expect(document.activeElement).toBe(statusBox());
        expect(
          statusBox()!.compareDocumentPosition(list()) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(pendingRows()).toHaveLength(2);
      });

      it('a ConvexOfflineError at call time shows the same alert with focus, and the row stays', async () => {
        await open();
        revokeButton(0).click();
        await o.flush();
        await goAhead(o);
        o.convex.calls[0].reject(new ConvexOfflineError());
        await o.flush();
        expect(statusBox()?.getAttribute('role')).toBe('alert');
        expect(text(statusBox())).toBe(OFFLINE_TEXT);
        expect(document.activeElement).toBe(statusBox());
        expect(pendingRows()).toHaveLength(2);
      });

      it('clears the alert when Revoke is pressed again online, and the revoke runs with its success status', async () => {
        await open();
        await goOffline();
        revokeButton(1).click();
        await o.flush();
        expect(statusBox()?.getAttribute('role')).toBe('alert');
        await comeOnline();
        expect(revokeButton(1).getAttribute('aria-disabled')).toBeNull();
        revokeButton(1).click();
        await o.flush();
        await goAhead(o);
        expect(calls()).toEqual([[REVOKE, { inviteId: 'ti_kai' }]]);
        expect(statusBox()).toBeNull();
        o.convex.calls[0].resolve(null);
        o.subscription(LIST_PENDING)!.emit({ rows: [PENDING.rows[0]], total: 1 });
        await o.flush();
        expect(statusBox()?.getAttribute('role')).toBe('status');
        expect(text(statusBox())).toBe(
          'Invite to kai.nakamura@example.com revoked. Its link no longer works. You can invite this address again.',
        );
        expect(document.activeElement).toBe(statusBox());
      });
    });
  });
});
