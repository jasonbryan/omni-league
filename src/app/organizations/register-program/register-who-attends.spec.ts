import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ConvexError } from 'convex/values';
import { MINOR_MESSAGES } from '../../../../convex/lib/minorName';
import { ConvexOfflineError } from '../../core/data/convex';
import { LIST_MINORS, SAVE_MINOR, savedMinor } from '../../minors/testing/saved-minors';
import { setBrowserOnline } from '../../offline/testing/not-saved';
import { text } from '../admin/testing/admin-harness';
import {
  ADULTS_ONLY,
  CHECKOUT,
  OFFERS,
  PART_CREDIT,
  SAM,
  SAM_SAVED,
  SERIES,
  START,
  openRegisterProgram,
  type OpenedRegisterProgram,
  type RegisterOffer,
} from './testing/register-and-pay-harness';

const MAYA_SAVED = savedMinor('Maya R.');
const MINORS_ONLY = { minimumAge: 9, maximumAge: 17 };
const FREE = { payment: undefined, payments: undefined };

describe.each(OFFERS)("who's attending a $kind", (offer: RegisterOffer) => {
  let o: OpenedRegisterProgram;
  const open = async (
    changes: object = {},
    minors: Parameters<typeof openRegisterProgram>[3] = {},
  ) => {
    o = await openRegisterProgram(offer, { ...FREE, ...changes }, {}, { chosen: null, ...minors });
  };

  const choice = () => o.page.querySelector<HTMLElement>('#participant')!;
  const radios = () => [...choice().querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  const options = () =>
    radios().map((radio) => text(o.page.querySelector(`label[for="${radio.id}"]`)));
  const chosen = () =>
    radios()
      .filter((radio) => radio.checked)
      .map((radio) => radio.value);
  const choiceError = () => text(o.page.querySelector('#participant-error'));
  const nameInput = () => o.page.querySelector<HTMLInputElement>('#minor-name');
  const nameError = () => text(o.page.querySelector('#minor-name-error'));
  const ageBox = () => o.page.querySelector<HTMLElement>('#age-confirmed');
  const ageLabel = () => text(o.page.querySelector('label[for="age-confirmed"]'));
  const ageTicked = () => ageBox()?.getAttribute('aria-checked') === 'true';
  const submit = async () => {
    o.submitButton()!.click();
    await o.flush();
  };
  const calls = () => o.convex.calls.map(({ name }) => name);

  afterEach(() => vi.restoreAllMocks());

  describe('the choice', () => {
    it('offers the account holder, each saved minor by name, and Add a minor, with nobody chosen', async () => {
      await open({}, { minors: [MAYA_SAVED, SAM_SAVED] });
      expect(text(choice().querySelector('legend'))).toBe("Who's attending");
      expect(options()).toEqual(['Me', 'Maya R.', 'Sam R.', 'A new minor']);
      expect(chosen()).toEqual([]);
      expect(ageBox()).toBeNull();
      expect(nameInput()).toBeNull();
    });

    it('leaves the account holder out where adults may not attend', async () => {
      await open(MINORS_ONLY);
      expect(options()).toEqual(['Sam R.', 'A new minor']);
      expect(chosen()).toEqual([]);
    });

    it('offers only the account holder, chosen, where minors may not attend, and asks for no minors', async () => {
      await open(ADULTS_ONLY, { minors: null });
      expect(options()).toEqual(['Me']);
      expect(chosen()).toEqual(['self']);
      expect(o.subscription(LIST_MINORS)).toBeUndefined();
    });

    it('chooses Add a minor when it is the only choice, with its name field', async () => {
      await open(MINORS_ONLY, { minors: [] });
      expect(options()).toEqual(['A new minor']);
      expect(chosen()).toEqual(['new']);
      expect(text(o.page.querySelector('label[for="minor-name"]'))).toBe('Minor’s name');
      expect(ageLabel()).toMatch(/^This minor is /);
    });

    it('chooses the account holder when the account has no saved minors', async () => {
      await open({}, { minors: [] });
      expect(options()).toEqual(['Me', 'A new minor']);
      expect(chosen()).toEqual(['self']);
    });

    it('a submit with nobody chosen says so under the choice, focuses it, and sends nothing', async () => {
      await open();
      await submit();
      expect(choiceError()).toBe("Choose who's attending.");
      expect(document.activeElement).toBe(radios()[0]);
      expect(radios()[0].getAttribute('aria-describedby')).toBe('participant-error');
      await o.choose(SAM.minorId);
      expect(choiceError()).toBeUndefined();
      expect(calls()).toEqual([]);
    });

    it('states the age of the person who is chosen, and clears the box when another is', async () => {
      await open({}, { minors: [MAYA_SAVED, SAM_SAVED] });
      await o.choose(MAYA_SAVED.minorId);
      expect(ageLabel()).toMatch(/^Maya R\. is /);
      await o.confirmAge();
      expect(ageTicked()).toBe(true);
      await o.choose(SAM.minorId);
      expect(ageLabel()).toMatch(/^Sam R\. is /);
      expect(ageTicked()).toBe(false);
      await o.confirmAge();
      await o.choose('self');
      expect(ageLabel()).toMatch(/^I am /);
      expect(ageTicked()).toBe(false);
    });

    it('chooses nobody else when the minor who was chosen leaves the account', async () => {
      await open(MINORS_ONLY);
      await o.choose(SAM.minorId);
      await o.confirmAge();
      o.convex.answerEvery(LIST_MINORS, []);
      await o.flush();
      expect(options()).toEqual(['A new minor']);
      expect(chosen()).toEqual([]);
      await submit();
      expect(choiceError()).toBe("Choose who's attending.");
      expect(calls()).toEqual([]);
    });
  });

  describe('until the saved minors are known', () => {
    it('shows a skeleton with nobody chosen, and sends nothing', async () => {
      await open({}, { minors: null });
      expect(choice().querySelector('[data-testid="person-skeleton"]')).not.toBeNull();
      expect(text(choice().querySelector('[role="status"]'))).toBe('Loading your minors.');
      expect(radios()).toEqual([]);
      expect(ageBox()).toBeNull();
      expect(o.submitButton()!.getAttribute('aria-disabled')).toBe('true');
      expect(o.submitButton()!.classList).not.toContain('opacity-50');
      await submit();
      expect(calls()).toEqual([]);

      o.convex.answerEvery(LIST_MINORS, [SAM_SAVED]);
      await o.flush();
      expect(options()).toEqual(['Me', 'Sam R.', 'A new minor']);
      expect(chosen()).toEqual([]);
      expect(o.submitButton()!.hasAttribute('aria-disabled')).toBe(false);
    });

    it.each([
      {
        name: 'they failed to load',
        says: 'Your minors could not be loaded.',
        happens: () => o.subscription(LIST_MINORS)!.fail(new Error('Server Error')),
      },
      {
        name: 'the page is offline without them',
        says: "Your minors show when you're connected.",
        happens: () => setBrowserOnline(false),
      },
    ])('says that $name, offers Try again, and sends nothing', async ({ says, happens }) => {
      await open({}, { minors: null });
      happens();
      await o.flush();
      const alert = choice().querySelector<HTMLElement>('[role="alert"]')!;
      expect(text(alert)).toContain(says);
      const retry = alert.querySelector('a')!;
      expect(text(retry)).toBe('Try again');
      expect(retry.getAttribute('href')).toBe(offer.url);
      expect(radios()).toEqual([]);
      expect(o.submitButton()!.classList).toContain('opacity-50');
      await submit();
      expect(document.activeElement).toBe(alert);
      expect(calls()).toEqual([]);
    });
  });

  describe('a saved minor', () => {
    it('is sent by id, with no name', async () => {
      await open();
      await o.choose(SAM.minorId);
      await o.press();
      expect(o.callsOf(offer.register).map(({ args }) => args)).toEqual([
        expect.objectContaining({
          participant: { kind: 'minor', minorId: SAM.minorId },
          ageConfirmed: true,
        }),
      ]);
      expect(o.callsOf(SAVE_MINOR)).toEqual([]);
    });

    it.each(['alreadyRegistered', 'alreadyWaiting'])(
      'who is refused as %s has the reason under the choice, and stays chosen',
      async (code) => {
        await open({}, { minors: [MAYA_SAVED, SAM_SAVED] });
        await o.choose(SAM.minorId);
        await o.press();
        await o.refuse(
          new ConvexError({ code, field: 'minorName', message: 'Sam R. holds a place.' }),
        );
        expect(choiceError()).toBe('Sam R. holds a place.');
        expect(document.activeElement).toBe(o.radio(SAM.minorId));
        expect(chosen()).toEqual([SAM.minorId]);
        expect(ageTicked()).toBe(true);
        await o.choose(MAYA_SAVED.minorId);
        expect(choiceError()).toBeUndefined();
      },
    );
  });

  describe('Add a minor', () => {
    const typeName = (name: string) => o.nameMinor(name);

    it.each([
      { name: '', error: MINOR_MESSAGES.minorNameEmpty },
      { name: 'x'.repeat(61), error: MINOR_MESSAGES.minorNameTooLong(61) },
      { name: 'Maya\u200BR.', error: MINOR_MESSAGES.minorNameInvisible },
    ])('refuses the name "$name" under the field and sends nothing', async ({ name, error }) => {
      await open();
      await typeName(name);
      await o.press();
      expect(nameError()).toBe(error);
      expect(document.activeElement).toBe(nameInput());
      expect(calls()).toEqual([]);
    });

    it('checks the name on leaving it, not on the first keystroke', async () => {
      await open();
      await typeName('M');
      expect(nameError()).toBeUndefined();
      await typeName('');
      nameInput()!.dispatchEvent(new Event('blur'));
      await o.flush();
      expect(nameError()).toBe(MINOR_MESSAGES.minorNameEmpty);
      await typeName('Maya R.');
      expect(nameError()).toBeUndefined();
    });

    it('saves the minor first, then registers that saved minor', async () => {
      await open();
      await typeName('  Maya   R. ');
      expect(ageLabel()).toMatch(/^Maya R\. is /);
      await o.press();
      expect(o.callsOf(SAVE_MINOR).map(({ args }) => args)).toEqual([{ name: 'Maya R.' }]);
      expect(o.callsOf(offer.register)).toEqual([]);
      const { minorId } = await o.savesMinor();
      expect(o.callsOf(offer.register).map(({ args }) => args)).toEqual([
        expect.objectContaining({ participant: { kind: 'minor', minorId } }),
      ]);
      await o.registered();
      expect(TestBed.inject(Router).url).toBe(offer.programPath);
    });

    it('moves nothing while it sends, though the list answers with the new minor', async () => {
      await open();
      await typeName('Maya R.');
      await o.press();
      const before = options();
      o.convex.answerEvery(LIST_MINORS, [SAM_SAVED, MAYA_SAVED]);
      await o.savesMinor();
      expect(options()).toEqual(before);
      expect(chosen()).toEqual(['new']);
      expect(nameInput()!.value).toBe('Maya R.');
    });

    it.each([
      {
        refusal: 'refused',
        error: new ConvexError({
          code: 'alreadyRegistered',
          field: 'minorName',
          message: 'Maya R. is already registered.',
        }),
        says: () => choiceError(),
        text: 'Maya R. is already registered.',
      },
      {
        refusal: 'lost',
        error: new Error('network'),
        says: () => text(o.page.querySelector('form [role="alert"]')),
        text: 'You could not be registered. No place was taken. Check your connection and try again.',
      },
    ])(
      'keeps the minor saved and chosen when the registration is $refusal, and the next press saves nobody',
      async ({ error, says, text: expected }) => {
        await open();
        await typeName('Maya R.');
        await o.press();
        const { minorId } = await o.savesMinor();
        await o.refuse(error);
        expect(says()).toBe(expected);
        expect(options()).toEqual(['Me', 'Sam R.', 'Maya R.', 'A new minor']);
        expect(chosen()).toEqual([minorId]);
        expect(ageTicked()).toBe(true);
        expect(nameInput()).toBeNull();

        o.convex.answerEvery(LIST_MINORS, [MAYA_SAVED, SAM_SAVED]);
        await o.flush();
        expect(options()).toEqual(['Me', 'Maya R.', 'Sam R.', 'A new minor']);
        expect(chosen()).toEqual([minorId]);
        await o.press();
        expect(calls()).toEqual([SAVE_MINOR, offer.register, offer.register]);

        await o.refuse(error);
        await o.choose('self');
        await o.press();
        await o.refuse(new Error('network'));
        expect(chosen()).toEqual(['self']);
      },
    );

    it.each([
      { code: 'minorSaved', message: MINOR_MESSAGES.minorSaved('Sam R.') },
      { code: 'savedMinorLimit', message: MINOR_MESSAGES.savedMinorLimit },
    ])(
      'shows a name the account refuses as $code under the field, and registers nobody',
      async ({ code, message }) => {
        await open();
        await typeName('Sam R.');
        await o.press();
        await o.refuse(new ConvexError({ code, field: 'minorName', message }), SAVE_MINOR);
        expect(nameError()).toBe(message);
        expect(document.activeElement).toBe(nameInput());
        expect(nameInput()!.value).toBe('Sam R.');
        expect(ageTicked()).toBe(true);
        expect(chosen()).toEqual(['new']);
        expect(calls()).toEqual([SAVE_MINOR]);
      },
    );

    it('keeps the name when the connection drops before the minor is saved', async () => {
      await open();
      await typeName('Maya R.');
      await o.press();
      await o.refuse(new ConvexOfflineError(), SAVE_MINOR);
      expect(text(o.page.querySelector('form [role="alert"]'))).toContain('Nothing was sent.');
      expect(nameInput()!.value).toBe('Maya R.');
      expect(chosen()).toEqual(['new']);
    });

    it('joins the waitlist with the minor it saves', async () => {
      await open(offer.full);
      await typeName('Maya R.');
      await o.press();
      const { minorId } = await o.savesMinor();
      expect(o.callsOf(offer.join).map(({ args }) => args)).toEqual([
        expect.objectContaining({ participant: { kind: 'minor', minorId } }),
      ]);
    });
  });
});

it('pays for the minor the form saved, with what they are still due after their paid class', async () => {
  const o = await openRegisterProgram(
    SERIES,
    { credits: [{ ...PART_CREDIT, participant: { ...SAM, minorName: 'Samuel R.' } }] },
    {},
    { minors: [] },
  );
  await o.nameMinor('samuel r.');
  expect(text(o.submitButton())).toBe('Register and pay $100.00');
  await o.press();
  await o.savesMinor();
  await o.registered();
  o.callsOf(START)[0].resolve({ url: CHECKOUT });
  await o.flush();
  expect(o.replaced).toEqual([CHECKOUT]);
});

it('takes a saved minor’s credit by the minor, not by the name', async () => {
  const o = await openRegisterProgram(SERIES, {
    credits: [{ ...PART_CREDIT, participant: { ...SAM, minorName: 'An older name' } }],
  });
  expect(text(o.submitButton())).toBe('Register and pay $120.00');
  await o.choose(SAM.minorId);
  expect(text(o.submitButton())).toBe('Register and pay $100.00');
});
