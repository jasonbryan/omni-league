import { ConvexError } from 'convex/values';
import {
  COACH_EMAIL_MESSAGES,
  COACH_GONE,
  COACH_HAS_ACCESS,
  COACH_INVITED,
  COACH_MESSAGES,
  LAST_COACH_MESSAGE,
} from '../../../../convex/lib/coachInput';
import { ConvexOfflineError } from '../../core/data/convex';
import { INVITE_LIFETIME_MS } from '../../../../convex/lib/inviteInput';
import { expectSkeletonBoxes } from '../../ui/testing/skeleton-boxes';
import { openAdmin, text } from './testing/admin-harness';
import {
  ADD_COACH,
  AS_ORGANIZER,
  CAMP,
  CAMP_ROUTES,
  CAMP_URL,
  END_COACH_ACCESS,
  GET_CAMP,
  GIVE_ACCESS,
  LIST_COACHES,
  LIST_SESSIONS,
  REMOVE_COACH,
  RENAME_COACH,
  RESTORE_COACH,
} from './testing/camp-harness';
import { setBrowserOnline } from './testing/offline-view';
import { buttonNamed } from './testing/press';
import {
  GET_TRAINING,
  LIST_CLASSES,
  TRAINING,
  TRAINING_ROUTES,
  TRAINING_URL,
} from './testing/training-harness';
import { expectQuestion, goAhead } from './testing/question';

const DANA = { programCoachId: 'pc_dana', name: 'Dana Ruiz' };
const MARCUS = { programCoachId: 'pc_marcus', name: 'Marcus Webb' };
const withAccess = (keeps: string) => ({
  programCoachId: 'pc_sam',
  name: 'Sam Ortiz',
  access: { email: 'sam@example.com', keeps },
});
const withInvite = (keeps: string, expiresAt = Date.now() + INVITE_LIFETIME_MS) => ({
  programCoachId: 'pc_sam',
  name: 'Sam Ortiz',
  invite: { email: 'sam@example.com', expiresAt, keeps },
});
const SAM = withAccess('nothing');
const PRIYA = { programCoachId: 'pc_priya', name: 'Priya Nair' };
const TEN = Array.from({ length: 10 }, (_, at) => ({
  programCoachId: `pc_${at}`,
  name: `Coach Number ${at}`,
}));

const refusal = (data: Record<string, string>) => new ConvexError(data);

describe('ProgramCoaches', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;

  afterEach(() => setBrowserOnline(true));

  async function openCamp(coaches?: unknown[], camp: object = CAMP) {
    o = await openAdmin(CAMP_ROUTES, CAMP_URL);
    o.acceptToken();
    await o.flush();
    o.subscription(GET_CAMP)!.emit(camp);
    await o.flush();
    o.subscription(LIST_SESSIONS)!.emit([]);
    if (coaches) o.subscription(LIST_COACHES)!.emit(coaches);
    await o.flush();
  }

  async function openTraining(coaches: unknown[]) {
    o = await openAdmin(TRAINING_ROUTES, TRAINING_URL);
    o.acceptToken();
    await o.flush();
    o.subscription(GET_TRAINING)!.emit(TRAINING);
    await o.flush();
    o.subscription(LIST_CLASSES)!.emit([]);
    o.subscription(LIST_COACHES)!.emit(coaches);
    await o.flush();
  }

  const section = () => o.page.querySelector<HTMLElement>('#coaches')!;
  const names = () => [...section().querySelectorAll('[data-slot="coach-name"]')].map(text);
  const standings = () => [...section().querySelectorAll('[data-slot="coach-access"]')].map(text);
  const buttons = () => [...section().querySelectorAll('button')].map(text);
  const button = (name: string) => buttonNamed(section(), name)!;
  const status = () => section().querySelector<HTMLElement>('[data-slot="save-status"]')!;
  const alert = () => section().querySelector<HTMLElement>('[role="alert"]');
  const panel = (id: string) => document.querySelector<HTMLElement>(`#${id}`);
  const input = () => document.querySelector<HTMLInputElement>('#coach-name')!;
  const nameError = () => text(document.querySelector('#coach-name-error'));
  const calls = () => o.convex.calls.map((call) => [call.name, call.args]);

  async function press(name: string) {
    button(name).click();
    await o.flush();
  }

  async function enter(name: string) {
    input().value = name;
    input().dispatchEvent(new Event('input', { bubbles: true }));
    await o.flush();
    input()
      .closest('form')!
      .dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await o.flush();
  }

  async function answerCall(settle: (call: Opened['convex']['calls'][number]) => void) {
    settle(o.convex.calls.at(-1)!);
    await o.flush();
  }

  async function emitCoaches(coaches: unknown[]) {
    o.subscription(LIST_COACHES)!.emit(coaches);
    await o.flush();
  }

  describe('the list', () => {
    it('names every coach of a camp in the order the query gives, each with Rename and Remove', async () => {
      await openCamp([MARCUS, DANA]);
      expect(text(section().querySelector('h2'))).toBe('Coaches');
      expect(names()).toEqual(['Marcus Webb', 'Dana Ruiz']);
      expect(buttons()).toEqual([
        'Add a coach',
        'Give access to Marcus Webb',
        'Rename Marcus Webb',
        'Remove Marcus Webb',
        'Give access to Dana Ruiz',
        'Rename Dana Ruiz',
        'Remove Dana Ruiz',
      ]);
    });

    it('names every coach of a training program', async () => {
      await openTraining([DANA, MARCUS]);
      expect(names()).toEqual(['Dana Ruiz', 'Marcus Webb']);
    });

    it('a manager sees the names and no button', async () => {
      await openCamp([DANA, MARCUS], AS_ORGANIZER);
      expect(names()).toEqual(['Dana Ruiz', 'Marcus Webb']);
      expect(buttons()).toEqual([]);
    });

    it('empty: says where the names show, and offers Add a coach', async () => {
      await openCamp([]);
      expect(text(section())).toContain(
        'No coaches yet The names you add show on the camp’s public page.',
      );
      expect(buttons()).toEqual(['Add a coach', 'Add a coach']);
    });

    it('empty for a manager: says who can add them', async () => {
      await openCamp([], AS_ORGANIZER);
      expect(text(section())).toContain('No coaches yet An admin can add them.');
      expect(buttons()).toEqual([]);
    });

    it('loading: two rows of skeleton and a polite status', async () => {
      await openCamp();
      expect(text(section().querySelector('p[role="status"]'))).toBe('Loading the coaches.');
      expectSkeletonBoxes(section(), { 'rounded-md': 2 });
    });

    it('error: says the coaches could not be loaded', async () => {
      await openCamp();
      o.subscription(LIST_COACHES)!.fail(new Error('Server Error'));
      await o.flush();
      expect(text(section())).toContain(
        'The coaches could not be loaded. Check your connection and try again.',
      );
    });

    it('offline before the answer: one line in place of the skeleton', async () => {
      await openCamp();
      setBrowserOnline(false);
      await o.flush();
      expect(text(section().querySelector('[data-slot="offline-line"]'))).toContain(
        "The coaches show when you're connected.",
      );
      expect(section().querySelector('[data-slot="skeleton"]')).toBeNull();
    });
  });

  describe('the access of each coach', () => {
    const NOON = new Date(2026, 9, 11, 12).getTime();

    beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: NOON }));
    afterEach(() => vi.useRealTimers());

    it('reads Has access, Invited with the last day, or No access', async () => {
      await openCamp([DANA, SAM, { ...withInvite('nothing'), programCoachId: 'pc_invited' }]);
      expect(standings()).toEqual([
        'No access',
        'Has access as sam@example.com',
        'Invited, until Oct 25, 2026 · sam@example.com',
      ]);
    });

    it('shows Give access only for a coach with neither access nor a working invite', async () => {
      await openCamp([DANA, withInvite('nothing')]);
      expect(buttons()).toEqual([
        'Add a coach',
        'Give access to Dana Ruiz',
        'Rename Dana Ruiz',
        'Remove Dana Ruiz',
        'Rename Sam Ortiz',
        'Remove Sam Ortiz',
      ]);
    });

    it('an expired invite leaves No access, says to revoke it, and the coach is removed as one without access', async () => {
      await openCamp([DANA, withInvite('nothing', NOON - 1)]);
      const row = section().querySelectorAll('#coaches-list > li')[1];
      expect(standings()[1]).toBe('No access');
      expect(text(row.querySelector('[data-slot="coach-invite-expired"]'))).toBe(
        'The invite to sam@example.com expired Oct 11, 2026. It has to be revoked on the Staff page before you can invite them again. Only an owner can revoke an owner’s or admin’s invite.',
      );
      expect(buttons()).toContain('Give access to Sam Ortiz');
      await press('Remove Sam Ortiz');
      await goAhead(o);
      expect(calls()).toEqual([
        [REMOVE_COACH, { programId: 'pg_junior', programCoachId: 'pc_sam' }],
      ]);
    });

    it('a manager sees no access, invite, or address', async () => {
      await openCamp([DANA], AS_ORGANIZER);
      expect(standings()).toEqual([]);
    });
  });

  describe('Add a coach', () => {
    it('opens a side panel, sends the trimmed name, closes, and names the coach in the status', async () => {
      await openCamp([DANA]);
      expect(section().querySelector('form')).toBeNull();
      await press('Add a coach');
      expect(text(panel('add-coach')!.querySelector('h2'))).toBe('Add a coach');
      expect(document.activeElement).toBe(input());
      await enter('  Marcus Webb ');
      expect(calls()).toEqual([[ADD_COACH, { programId: 'pg_junior', name: 'Marcus Webb' }]]);
      await emitCoaches([DANA, MARCUS]);
      await answerCall((call) => call.resolve({ programCoachId: 'pc_marcus' }));
      expect(panel('add-coach')).toBeNull();
      expect(names()).toEqual(['Dana Ruiz', 'Marcus Webb']);
      expect(text(status())).toBe('Marcus Webb added.');
      expect(document.activeElement).toBe(button('Add a coach'));
    });

    it.each([
      ['an empty name', [DANA], '  ', COACH_MESSAGES.coachEmpty],
      ['a name over the limit', [DANA], 'x'.repeat(101), COACH_MESSAGES.coachTooLong(101)],
      [
        'a name on the list in another case',
        [DANA],
        'dana RUIZ',
        COACH_MESSAGES.coachRepeated('dana RUIZ'),
      ],
      ['an eleventh coach', TEN, 'Marcus Webb', COACH_MESSAGES.coachLimit],
    ])('says so under Name for %s, keeps the input, and sends nothing', async (...given) => {
      const [, coaches, name, message] = given;
      await openCamp(coaches);
      await press('Add a coach');
      await enter(name);
      expect(nameError()).toBe(message);
      expect(input().getAttribute('aria-describedby')).toContain('coach-name-error');
      expect(input().getAttribute('aria-invalid')).toBe('true');
      expect(input().value).toBe(name);
      expect(document.activeElement).toBe(input());
      expect(calls()).toEqual([]);
    });

    it('shows a refusal of the server under Name and keeps the input', async () => {
      await openCamp([]);
      await press('Add a coach');
      await enter('Dana Ruiz');
      const message = COACH_MESSAGES.coachRepeated('Dana Ruiz');
      await answerCall((call) =>
        call.reject(refusal({ field: 'name', code: 'coachRepeated', message })),
      );
      expect(nameError()).toBe(message);
      expect(input().value).toBe('Dana Ruiz');
      expect(document.activeElement).toBe(input());
    });

    it('a failure shows an alert above the field, takes focus, and keeps the input', async () => {
      await openCamp([]);
      await press('Add a coach');
      await enter('Dana Ruiz');
      await answerCall((call) => call.reject(new Error('Server Error')));
      const failure = panel('add-coach')!.querySelector('[role="alert"]')!;
      expect(text(failure)).toBe(
        'The coach could not be added. Check your connection and try again.',
      );
      expect(document.activeElement).toBe(failure);
      expect(input().value).toBe('Dana Ruiz');
    });

    it('offline: keeps the input and sends nothing', async () => {
      await openCamp([]);
      await press('Add a coach');
      setBrowserOnline(false);
      await o.flush();
      await enter('Dana Ruiz');
      expect(text(panel('add-coach')!.querySelector('[role="alert"]'))).toContain(
        "What you entered is still here. Try again when you're connected.",
      );
      expect(input().value).toBe('Dana Ruiz');
      expect(calls()).toEqual([]);
    });

    it('Cancel closes the panel and sends nothing', async () => {
      await openCamp([DANA]);
      await press('Add a coach');
      buttonNamed(panel('add-coach')!, 'Cancel')!.click();
      await o.flush();
      expect(panel('add-coach')).toBeNull();
      expect(calls()).toEqual([]);
    });
  });

  describe('the email address of a coach', () => {
    const email = () => document.querySelector<HTMLInputElement>('#coach-email')!;
    const emailError = () => text(document.querySelector('#coach-email-error'));

    async function type(field: HTMLInputElement, value: string) {
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await o.flush();
    }

    async function submit() {
      const event = new Event('submit', { cancelable: true, bubbles: true });
      email().closest('form')!.dispatchEvent(event);
      await o.flush();
    }

    async function openAccess(coaches: unknown[] = [DANA]) {
      await openCamp(coaches);
      await press('Give access to Dana Ruiz');
    }

    it('says what the address gives, and that it is optional when adding', async () => {
      await openCamp([]);
      await press('Add a coach');
      expect(text(document.querySelector('#coach-email-description'))).toBe(
        'Optional. They can sign in and see this camp’s schedule and who is registered. If they’re not on your staff yet, you get an invite link to send them.',
      );
    });

    it('goes with a new coach, trimmed', async () => {
      await openCamp([]);
      await press('Add a coach');
      await type(input(), 'Sam Ortiz');
      await type(email(), ' sam@example.com ');
      await submit();
      expect(calls()).toEqual([
        [ADD_COACH, { programId: 'pg_junior', name: 'Sam Ortiz', email: 'sam@example.com' }],
      ]);
    });

    it('that already coaches here is refused under Email, and the input stays', async () => {
      await openCamp([]);
      await press('Add a coach');
      await type(input(), 'Sam Ortiz');
      await type(email(), 'dana@example.com');
      await submit();
      const message = COACH_EMAIL_MESSAGES.alreadyCoaches('dana@example.com');
      await answerCall((call) =>
        call.reject(refusal({ field: 'email', code: 'alreadyCoaches', message })),
      );
      expect(emailError()).toBe('dana@example.com is already a coach here. Enter another address.');
      expect(email().getAttribute('aria-invalid')).toBe('true');
      expect(email().value).toBe('dana@example.com');
      expect(input().value).toBe('Sam Ortiz');
      expect(document.activeElement).toBe(email());
      await type(email(), 'sam@example.com');
      expect(document.querySelector('#coach-email-error')).toBeNull();
    });

    it('that is no address is refused under Email, and nothing is sent', async () => {
      await openCamp([]);
      await press('Add a coach');
      await type(input(), 'Sam Ortiz');
      await type(email(), 'sam');
      await submit();
      expect(emailError()).toBe('Enter an email address like name@example.com.');
      expect(document.activeElement).toBe(email());
      expect(calls()).toEqual([]);
    });

    it('gives a coach on the list access, says so in the row, and shows the address there', async () => {
      await openAccess();
      expect(text(panel('coach-access')!.querySelector('h2'))).toBe('Give access to Dana Ruiz');
      expect(input()).toBeNull();
      await type(email(), 'dana@example.com');
      await submit();
      expect(calls()).toEqual([
        [
          GIVE_ACCESS,
          { programId: 'pg_junior', programCoachId: 'pc_dana', email: 'dana@example.com' },
        ],
      ]);
      await emitCoaches([{ ...DANA, access: { email: 'dana@example.com', keeps: 'nothing' } }]);
      await answerCall((call) => call.resolve({ kind: 'linked' }));
      expect(panel('coach-access')).toBeNull();
      const [row] = section().querySelectorAll<HTMLElement>('#coaches-list > li');
      expect(text(row.querySelector('[data-slot="coach-access"]'))).toBe(
        'Has access as dana@example.com',
      );
      const saved = row.querySelector<HTMLElement>('[role="status"]')!;
      expect(text(saved)).toBe('Dana Ruiz can see this camp now.');
      expect(saved.contains(document.activeElement)).toBe(true);
      expect(buttons()).toEqual(['Add a coach', 'Rename Dana Ruiz', 'Remove Dana Ruiz']);
    });

    it('is needed to give access', async () => {
      await openAccess();
      await submit();
      expect(emailError()).toBe('Enter their email address.');
      expect(calls()).toEqual([]);
    });

    it.each([COACH_GONE, COACH_HAS_ACCESS, COACH_INVITED])(
      'says why access was not given when the answer is $code',
      async (answer) => {
        await openAccess();
        await type(email(), 'dana@example.com');
        await submit();
        await answerCall((call) => call.reject(refusal(answer)));
        const failure = panel('coach-access')!.querySelector('[role="alert"]')!;
        expect(text(failure)).toBe(`The access could not be given. ${answer.message}`);
        expect(document.activeElement).toBe(failure);
        expect(email().value).toBe('dana@example.com');
      },
    );
  });

  describe('an address that is not on the staff', () => {
    const TOKEN = 'test-token-0123456789';
    const EXPIRES_AT = new Date(2026, 9, 25, 12).getTime();
    const INVITED = {
      kind: 'invited',
      email: 'sam@example.com',
      expiresAt: EXPIRES_AT,
      token: TOKEN,
    };
    const ADDED_TO_INVITE = {
      kind: 'addedToInvite',
      email: 'sam@example.com',
      expiresAt: EXPIRES_AT,
    };
    const PENDING = withInvite('nothing');
    const email = () => document.querySelector<HTMLInputElement>('#coach-email')!;
    const link = () => document.querySelector<HTMLTextAreaElement>('#invite-link');
    const heading = (id: string) => panel(id)!.querySelector<HTMLElement>('h3');

    async function fill(field: HTMLInputElement, value: string) {
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await o.flush();
    }

    async function submitEmail() {
      await fill(email(), 'sam@example.com');
      const event = new Event('submit', { cancelable: true, bubbles: true });
      email().closest('form')!.dispatchEvent(event);
      await o.flush();
    }

    async function addSam() {
      await openCamp([DANA]);
      await press('Add a coach');
      await fill(input(), 'Sam Ortiz');
      await submitEmail();
    }

    async function giveSamAccess() {
      await openCamp([{ programCoachId: 'pc_sam', name: 'Sam Ortiz' }]);
      await press('Give access to Sam Ortiz');
      await submitEmail();
    }

    async function pressIn(id: string, name: string) {
      const pressed =
        name === 'Close'
          ? document.querySelector<HTMLButtonElement>('[aria-label="Close"]')
          : buttonNamed(panel(id)!, name);
      pressed!.click();
      await o.flush();
    }

    it('keeps the panel open on the link of the invite, whose heading takes focus', async () => {
      await addSam();
      await emitCoaches([DANA, PENDING]);
      await answerCall((call) => call.resolve({ programCoachId: 'pc_sam', grant: INVITED }));
      expect(panel('add-coach')!.querySelector('form')).toBeNull();
      expect(text(heading('add-coach'))).toBe('Invite link ready');
      expect(document.activeElement).toBe(heading('add-coach'));
      expect(link()!.value).toBe(`${location.origin}/invites/accept#${TOKEN}`);
      expect(text(panel('add-coach'))).toContain(
        'Send this link to sam@example.com yourself, by email or text. It works until Oct 25, 2026.',
      );
      expect(text(panel('add-coach'))).toContain(
        'If it’s lost, revoke the invite on the Staff page, then give access again.',
      );
      expect(buttonNamed(panel('add-coach')!, 'Copy link')).toBeDefined();
      expect(text(panel('add-coach'))).not.toContain(TOKEN);
      expect(standings()).toEqual(['No access', expect.stringContaining('Invited, until ')]);
    });

    it('Done closes the panel, says the coach is invited, and the link is shown no more', async () => {
      await addSam();
      await emitCoaches([DANA, PENDING]);
      await answerCall((call) => call.resolve({ programCoachId: 'pc_sam', grant: INVITED }));
      await pressIn('add-coach', 'Done');
      expect(panel('add-coach')).toBeNull();
      expect(text(status())).toBe('Sam Ortiz is invited.');
      expect(document.activeElement).toBe(button('Add a coach'));
      await press('Add a coach');
      expect(link()).toBeNull();
      expect(input().value).toBe('');
      expect(email().value).toBe('');
    });

    it('says when the camp was added to an invite they already have, and shows no link', async () => {
      await addSam();
      await emitCoaches([DANA, withInvite('other')]);
      await answerCall((call) =>
        call.resolve({ programCoachId: 'pc_sam', grant: ADDED_TO_INVITE }),
      );
      expect(text(heading('add-coach'))).toBe('Added to their invite');
      expect(document.activeElement).toBe(heading('add-coach'));
      expect(text(panel('add-coach'))).toContain(
        'sam@example.com already has an invite, and it now includes this camp. The link they have works until Oct 25, 2026.',
      );
      expect(link()).toBeNull();
      await pressIn('add-coach', 'Done');
      expect(text(status())).toBe('Sam Ortiz is invited.');
    });

    it.each(['Done', 'Close'])(
      'Give access shows the link too, and %s moves focus to the row that says so',
      async (closing) => {
        await giveSamAccess();
        await emitCoaches([PENDING]);
        await answerCall((call) => call.resolve(INVITED));
        expect(link()!.value).toContain(TOKEN);
        await pressIn('coach-access', closing);
        expect(panel('coach-access')).toBeNull();
        const saved = section().querySelector<HTMLElement>('#coaches-list [role="status"]')!;
        expect(text(saved)).toBe('Sam Ortiz is invited.');
        expect(saved.contains(document.activeElement)).toBe(true);
      },
    );

    it('the panel stays open while the invite is made', async () => {
      await addSam();
      await pressIn('add-coach', 'Close');
      expect(text(panel('add-coach')!.querySelector('button[type="submit"]'))).toBe(
        'Adding coach…',
      );
    });

    it.each([
      ['a failed call', () => new Error('Server Error'), 'The coach could not be added.'],
      ['a dropped connection', () => new ConvexOfflineError(), 'What you entered is still here.'],
    ])('keeps the name and the email after %s', async (...given) => {
      const [, failure, message] = given;
      await addSam();
      await answerCall((call) => call.reject(failure()));
      expect(text(panel('add-coach')!.querySelector('[role="alert"]'))).toContain(message);
      expect(input().value).toBe('Sam Ortiz');
      expect(email().value).toBe('sam@example.com');
    });
  });

  describe('a coach that another admin has removed', () => {
    it('Rename says so in place of the connection', async () => {
      await openCamp([DANA, MARCUS]);
      await press('Rename Marcus Webb');
      await enter('Marcus Webb-Lee');
      await emitCoaches([DANA]);
      await answerCall((call) => call.reject(refusal(COACH_GONE)));
      expect(text(panel('rename-coach')!.querySelector('[role="alert"]'))).toBe(
        'The name could not be saved. This coach is no longer on the list.',
      );
    });

    it('Remove says so in place of the connection', async () => {
      await openCamp([DANA, MARCUS]);
      await press('Remove Marcus Webb');
      await goAhead(o);
      await answerCall((call) => call.reject(refusal(COACH_GONE)));
      expect(text(alert())).toBe(
        'Marcus Webb could not be removed. This coach is no longer on the list.',
      );
    });
  });

  describe('removing a coach with access or an invite', () => {
    const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
    const bringBack =
      'The name leaves the public page. To bring them back, add them again with their email address.';

    async function askToRemoveSam(coach: object = SAM) {
      await openCamp([DANA, coach]);
      await press('Remove Sam Ortiz');
    }

    async function confirm(label = 'Remove coach') {
      buttonNamed(dialog()!, label)!.click();
      await o.flush();
    }

    it('asks first, then ends the access and offers no Undo', async () => {
      await askToRemoveSam();
      expect(text(dialog()!.querySelector('h2'))).toBe('Remove Sam Ortiz?');
      expect(calls()).toEqual([]);
      await confirm();
      expect(calls()).toEqual([
        [REMOVE_COACH, { programId: 'pg_junior', programCoachId: 'pc_sam' }],
      ]);
      await emitCoaches([DANA]);
      await answerCall((call) =>
        call.resolve({ name: 'Sam Ortiz', position: 1, endedAccess: true }),
      );
      await o.flush();
      expect(dialog()).toBeNull();
      expect(names()).toEqual(['Dana Ruiz']);
      expect(text(status())).toBe('Sam Ortiz removed.');
      expect(status().contains(document.activeElement)).toBe(true);
    });

    it.each([
      [
        'they leave the staff',
        withAccess('nothing'),
        'Their access to this camp ends at once. They manage and coach nothing else, so they leave the staff.',
      ],
      [
        'they stay on the staff for something else',
        withAccess('other'),
        'Their access to this camp ends at once. They stay on the staff for what else they manage or coach.',
      ],
      [
        'they keep the access of a manager, owner, or admin',
        withAccess('program'),
        'They also manage this camp, so they keep their access to it.',
      ],
      [
        'their invite is revoked',
        withInvite('nothing'),
        'Their invite is revoked, and its link stops working at once.',
      ],
      [
        'their invite stays for something else',
        withInvite('other'),
        'Their invite will no longer include this camp. It still works for what else it includes.',
      ],
      [
        'their invite stays for managing the camp',
        withInvite('program'),
        'Their invite still works, because it also lets them manage this camp.',
      ],
    ])('says that %s', async (...given) => {
      const [, coach, effect] = given;
      await askToRemoveSam(coach);
      expect([...dialog()!.querySelectorAll('p')].map(text)).toEqual([effect, bringBack]);
      expect(calls()).toEqual([]);
    });

    it('says what is true now when another admin changes the person while it is open', async () => {
      await askToRemoveSam(withInvite('nothing'));
      await emitCoaches([DANA, { ...withAccess('program'), name: 'Sam Ortiz-Lee' }]);
      expect(text(dialog()!.querySelector('h2'))).toBe('Remove Sam Ortiz-Lee?');
      expect([...dialog()!.querySelectorAll('p')].map(text)).toEqual([
        'They also manage this camp, so they keep their access to it.',
        bringBack,
      ]);
    });

    it('keeps what was confirmed while the change arrives ahead of the answer', async () => {
      await openTraining([SAM]);
      await press('Remove Sam Ortiz');
      const paragraphs = () => [...dialog()!.querySelectorAll('p')].map(text);
      const asked = paragraphs();
      await confirm('End coach access');
      await emitCoaches([{ programCoachId: 'pc_sam', name: 'Sam Ortiz' }]);
      expect(paragraphs()).toEqual(asked);
    });

    it('Cancel keeps the coach and returns to Remove', async () => {
      await askToRemoveSam();
      buttonNamed(dialog()!, 'Cancel')!.click();
      await o.flush();
      expect(dialog()).toBeNull();
      expect(calls()).toEqual([]);
      expect(document.activeElement).toBe(button('Remove Sam Ortiz'));
    });

    it('a refusal shows in the dialog', async () => {
      await askToRemoveSam();
      await confirm();
      await answerCall((call) => call.reject(refusal(COACH_GONE)));
      expect(text(dialog()!.querySelector('[role="alert"]'))).toBe(
        'Sam Ortiz could not be removed. This coach is no longer on the list.',
      );
    });

    it('offers no Undo either when the access was given after the page read the list', async () => {
      await openCamp([DANA, MARCUS]);
      await press('Remove Marcus Webb');
      await goAhead(o);
      await answerCall((call) =>
        call.resolve({ name: 'Marcus Webb', position: 1, endedAccess: true }),
      );
      expect(text(status())).toBe('Marcus Webb removed.');
    });

    it('ends the access of the one coach of a training program, and keeps the name', async () => {
      await openTraining([SAM]);
      await press('Remove Sam Ortiz');
      expect(text(dialog()!.querySelector('h2'))).toBe('End Sam Ortiz’s coach access?');
      expect(text(dialog())).toContain(
        'The name stays on the public page, because a training program needs at least one coach. To remove it too, add another coach first.',
      );
      await confirm('End coach access');
      expect(calls()).toEqual([
        [END_COACH_ACCESS, { programId: 'pg_serving', programCoachId: 'pc_sam' }],
      ]);
      await emitCoaches([{ programCoachId: 'pc_sam', name: 'Sam Ortiz' }]);
      await answerCall((call) => call.resolve(null));
      await o.flush();
      expect(dialog()).toBeNull();
      expect(names()).toEqual(['Sam Ortiz']);
      expect(standings()).toEqual(['No access']);
      expect(text(status())).toBe('Sam Ortiz’s coach access ended.');
      expect(status().contains(document.activeElement)).toBe(true);
    });

    it('removes one of two coaches of a training program', async () => {
      await openTraining([DANA, SAM]);
      await press('Remove Sam Ortiz');
      expect(text(dialog()!.querySelector('h2'))).toBe('Remove Sam Ortiz?');
    });
  });

  describe('Rename', () => {
    it('starts from the name, saves the new one, and says so in its row', async () => {
      await openCamp([DANA, MARCUS]);
      await press('Rename Marcus Webb');
      expect(text(panel('rename-coach')!.querySelector('h2'))).toBe('Rename a coach');
      expect(input().value).toBe('Marcus Webb');
      await enter('Marcus Webb-Lee');
      expect(calls()).toEqual([
        [
          RENAME_COACH,
          { programId: 'pg_junior', programCoachId: 'pc_marcus', name: 'Marcus Webb-Lee' },
        ],
      ]);
      await emitCoaches([DANA, { ...MARCUS, name: 'Marcus Webb-Lee' }]);
      await answerCall((call) => call.resolve(null));
      expect(panel('rename-coach')).toBeNull();
      const row = section().querySelectorAll('#coaches-list > li')[1];
      expect(text(row.querySelector('[role="status"]'))).toBe('Name saved.');
    });

    it('allows its own name in another case, and refuses the name of another coach', async () => {
      await openCamp([DANA, MARCUS]);
      await press('Rename Marcus Webb');
      await enter('DANA ruiz');
      expect(nameError()).toBe(COACH_MESSAGES.coachRepeated('DANA ruiz'));
      expect(calls()).toEqual([]);
      await enter('MARCUS WEBB');
      expect(calls()).toEqual([
        [
          RENAME_COACH,
          { programId: 'pg_junior', programCoachId: 'pc_marcus', name: 'MARCUS WEBB' },
        ],
      ]);
    });
  });

  describe('Remove', () => {
    async function removeMarcus() {
      await openCamp([DANA, MARCUS, PRIYA]);
      await press('Remove Marcus Webb');
      await goAhead(o);
      expect(calls()).toEqual([
        [REMOVE_COACH, { programId: 'pg_junior', programCoachId: 'pc_marcus' }],
      ]);
      await emitCoaches([DANA, PRIYA]);
      await answerCall((call) =>
        call.resolve({ name: 'Marcus Webb', position: 1, endedAccess: false }),
      );
    }

    it('asks first, and a dismissed question removes nobody', async () => {
      await openCamp([DANA, MARCUS]);
      const pressRemove = () => press('Remove Marcus Webb');
      await expectQuestion(o, pressRemove, () => button('Remove Marcus Webb'), {
        heading: 'Remove Marcus Webb?',
        body: 'The name leaves the public page. You can undo this right after.',
        action: 'Remove coach',
      });
    });

    it('once confirmed offers Undo in a status that takes focus', async () => {
      await removeMarcus();
      expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull();
      expect(names()).toEqual(['Dana Ruiz', 'Priya Nair']);
      expect(text(status())).toBe('Marcus Webb removed.Undo');
      expect(status().contains(document.activeElement)).toBe(true);
    });

    it('Undo puts the coach back in the same place', async () => {
      await removeMarcus();
      await press('Undo');
      expect(calls()[1]).toEqual([
        RESTORE_COACH,
        { programId: 'pg_junior', name: 'Marcus Webb', position: 1 },
      ]);
      await emitCoaches([DANA, { ...MARCUS, programCoachId: 'pc_marcus_again' }, PRIYA]);
      await answerCall((call) => call.resolve(null));
      expect(names()).toEqual(['Dana Ruiz', 'Marcus Webb', 'Priya Nair']);
      expect(text(status())).toBe('Marcus Webb restored.');
    });

    it('a refused Undo says why and stays offered', async () => {
      await removeMarcus();
      await press('Undo');
      await answerCall((call) =>
        call.reject(
          refusal({ field: 'name', code: 'coachLimit', message: COACH_MESSAGES.coachLimit }),
        ),
      );
      expect(text(status())).toContain(
        `Marcus Webb could not be restored. ${COACH_MESSAGES.coachLimit}`,
      );
      expect(button('Undo')).toBeDefined();
    });

    it('removes the one coach of a camp', async () => {
      await openCamp([DANA]);
      await press('Remove Dana Ruiz');
      await goAhead(o);
      await emitCoaches([]);
      await answerCall((call) =>
        call.resolve({ name: 'Dana Ruiz', position: 0, endedAccess: false }),
      );
      expect(text(section())).toContain('No coaches yet');
      expect(text(status())).toBe('Dana Ruiz removed.Undo');
    });

    it('says why the one coach of a training program stays', async () => {
      await openTraining([DANA]);
      await press('Remove Dana Ruiz');
      await goAhead(o);
      await answerCall((call) =>
        call.reject(refusal({ code: 'lastCoach', message: LAST_COACH_MESSAGE })),
      );
      expect(text(alert())).toBe(
        'Dana Ruiz could not be removed. A training program needs at least one coach. Add another first.',
      );
      expect(document.activeElement).toBe(alert());
      expect(names()).toEqual(['Dana Ruiz']);
    });

    it('a dropped connection says the coach was not removed', async () => {
      await openCamp([DANA]);
      await press('Remove Dana Ruiz');
      await goAhead(o);
      await answerCall((call) => call.reject(new ConvexOfflineError()));
      expect(text(alert())).toContain("Try again when you're connected.");
      expect(names()).toEqual(['Dana Ruiz']);
    });

    it('a second press while one is being removed sends nothing more', async () => {
      await openCamp([DANA, MARCUS]);
      await press('Remove Dana Ruiz');
      await goAhead(o);
      await press('Remove Marcus Webb');
      expect(calls()).toEqual([
        [REMOVE_COACH, { programId: 'pg_junior', programCoachId: 'pc_dana' }],
      ]);
    });
  });
});
