import { computed, linkedSignal, signal, type Signal } from '@angular/core';
import { form, required } from '@angular/forms/signals';
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import {
  checkCoachName,
  checkNewCoach,
  type CoachEmailError,
  type CoachInputError,
} from '../../../../convex/lib/coachInput';
import { checkInviteEmail } from '../../../../convex/lib/inviteInput';
import { ConvexOfflineError, type api } from '../../core/data/convex';
import { ShownUntilValid } from '../../core/forms/shown-errors';
import type { AlertText, AlertTexts } from './alert-text';

/** `add` takes a name and may take an address, `rename` takes a name, and `access` takes an address. */
export type CoachFormMode = 'add' | 'rename' | 'access';
export type CoachField = 'name' | 'email';

/** An empty address is an address not given. */
export interface CoachValues {
  name: string;
  email: string;
}

/** What the address got. The token of a new invite is answered this once. */
export type CoachGrant = FunctionReturnType<typeof api.programCoaches.giveAccess>;
export type CoachInvitation = Exclude<CoachGrant, { kind: 'linked' }>;

export interface CoachSaved {
  values: CoachValues;
  /** `undefined` when no address was sent. */
  grant: CoachGrant | undefined;
}

type CoachFormAlertKind = 'offline' | 'failed';

const TRY_AGAIN = 'Check your connection and try again.';
export const COACH_FORM_ALERTS = {
  add: {
    failed: { title: 'The coach could not be added.', description: TRY_AGAIN },
    offline: { description: "What you entered is still here. Try again when you're connected." },
  },
  rename: {
    failed: { title: 'The name could not be saved.', description: TRY_AGAIN },
    offline: { description: "The name is still here. Try again when you're connected." },
  },
  access: {
    failed: { title: 'The access could not be given.', description: TRY_AGAIN },
    offline: { description: "The address is still here. Try again when you're connected." },
  },
} as const satisfies Record<CoachFormMode, AlertTexts<CoachFormAlertKind>>;

export type CoachFormAlert =
  ({ kind: 'failed' } & AlertText) | { kind: 'offline'; description: string };

export type CoachSubmitOutcome =
  { sent: true; saved: CoachSaved } | { sent: false; focus: CoachField | 'alert' };

/** What the server said: the message for one field, or for the whole form. */
export function coachRefusalOf(
  failure: unknown,
): { field: CoachField | null; message: string } | null {
  if (!(failure instanceof ConvexError)) return null;
  const { field, message } = failure.data as Partial<
    Record<keyof (CoachInputError | CoachEmailError), unknown>
  >;
  if (typeof message !== 'string') return null;
  return { field: field === 'name' || field === 'email' ? field : null, message };
}

/** The rules and messages are `convex/lib/coachInput.ts`, which `programCoaches` applies again. */
export class CoachFormState {
  readonly model = signal<CoachValues>({ name: '', email: '' });
  // `required` puts the attribute on the input; the message comes from the shared rules.
  readonly fields = form(this.model, (path) => {
    required(path.name);
    required(path.email, { when: () => this.mode() === 'access' });
  });
  readonly submitting = signal(false);
  readonly alert = signal<CoachFormAlert | null>(null);

  private readonly saved = signal(false);
  private readonly name = this.fieldErrors('name', () => this.nameMessage());
  private readonly email = this.fieldErrors('email', () => this.emailMessage());
  readonly errors = { name: this.name.error, email: this.email.error };

  constructor(
    private readonly mode: () => CoachFormMode,
    /** The names of the program's other coaches. */
    private readonly others: () => readonly string[],
  ) {}

  left(field: CoachField): void {
    this[field].shown.left();
  }

  async submit(
    online: boolean,
    send: (values: CoachValues) => Promise<CoachGrant | undefined>,
  ): Promise<CoachSubmitOutcome> {
    this.alert.set(null);
    for (const { shown } of [this.name, this.email]) shown.submitted();
    if (this.name.client() !== null) return { sent: false, focus: 'name' };
    if (this.email.client() !== null) return { sent: false, focus: 'email' };
    if (!online) return this.showOffline();

    const { name, email } = this.model();
    const values = { name: name.trim(), email: email.trim() };
    this.submitting.set(true);
    try {
      const grant = await send(values);
      this.saved.set(true);
      return { sent: true, saved: { values, grant } };
    } catch (failure) {
      return this.failed(failure);
    } finally {
      this.submitting.set(false);
    }
  }

  private nameMessage(): string | null {
    if (this.mode() === 'access') return null;
    const check = this.mode() === 'rename' ? checkCoachName : checkNewCoach;
    return check(this.model().name, this.others())?.message ?? null;
  }

  private emailMessage(): string | null {
    const { email } = this.model();
    if (this.mode() === 'rename' || (this.mode() === 'add' && email.trim() === '')) return null;
    const checked = checkInviteEmail(email);
    return checked.ok ? null : checked.error.message;
  }

  private fieldErrors(field: CoachField, message: () => string | null) {
    // The list already holds a name that was just added, which is no repeat.
    const client = computed(() => (this.submitting() || this.saved() ? null : message()));
    const server = linkedSignal<string, string | null>({
      source: () => this.model()[field],
      computation: () => null,
    });
    const shown = new ShownUntilValid(
      () => client() !== null,
      () => this.fields[field]().dirty(),
    );
    const error: Signal<string | null> = computed(() => (shown.shown() ? client() : server()));
    return { client, server, shown, error };
  }

  private failed(failure: unknown): CoachSubmitOutcome {
    if (failure instanceof ConvexOfflineError) return this.showOffline();
    const refusal = coachRefusalOf(failure);
    if (refusal?.field) {
      this[refusal.field].server.set(refusal.message);
      return { sent: false, focus: refusal.field };
    }
    const { failed } = COACH_FORM_ALERTS[this.mode()];
    return this.showAlert({
      ...{ kind: 'failed', ...failed },
      ...(refusal && { description: refusal.message }),
    });
  }

  private showOffline(): CoachSubmitOutcome {
    return this.showAlert({ kind: 'offline', ...COACH_FORM_ALERTS[this.mode()].offline });
  }

  private showAlert(alert: CoachFormAlert): CoachSubmitOutcome {
    this.alert.set(alert);
    return { sent: false, focus: 'alert' };
  }
}
