import { computed, linkedSignal, signal, type Signal, type WritableSignal } from '@angular/core';
import { form, required, type FieldTree } from '@angular/forms/signals';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../../convex/_generated/dataModel';
import {
  checkInviteEmail,
  type InviteField,
  type InviteInputError,
} from '../../../../convex/lib/inviteInput';
import type { Role } from '../../../../convex/lib/roles';
import { ConvexOfflineError } from '../../core/data/convex';
import { ShownUntilValid } from '../../core/forms/shown-errors';
import type { AlertTexts } from './alert-text';
import { AssignmentChoice } from './assignment-choice';

export type { InviteField };
export const INVITE_FIELDS: readonly InviteField[] = ['email', 'leagues'];

export interface InviteTextModel {
  email: string;
}

export interface InviteValues {
  email: string;
  role: Role;
  leagueIds: Id<'leagues'>[];
  seasonIds?: Id<'seasons'>[];
  /** Sent only with tournaments, camps, or training programs to choose from, so the server words its refusal to match. */
  programIds?: Id<'programs'>[];
}

export type InviteFormAlertKind = 'offline' | 'failed';

export const INVITE_FORM_ALERTS = {
  failed: {
    title: 'The invite could not be created.',
    description: 'Check your connection and try again.',
  },
  offline: {
    description: "Your details are still here. Try again when you're connected.",
  },
} as const satisfies AlertTexts<InviteFormAlertKind>;

export type InviteSubmitOutcome<R> =
  | { sent: true; values: InviteValues; result: R }
  | { sent: false; focus: InviteField }
  | { sent: false; alert: InviteFormAlertKind };

function inputErrorOf(failure: unknown): InviteInputError | null {
  if (!(failure instanceof ConvexError)) return null;
  const data: unknown = failure.data;
  if (typeof data !== 'object' || data === null) return null;
  const { field, code, message } = data as Record<string, unknown>;
  if (typeof field !== 'string' || !(INVITE_FIELDS as readonly string[]).includes(field)) {
    return null;
  }
  if (typeof code !== 'string' || typeof message !== 'string') return null;
  return { field: field as InviteField, code: code as InviteInputError['code'], message };
}

/** Role defaults to Manager, the least access; with no league, tournament, camp, or training program in the organization Manager is unavailable and it is Admin. Someone who may not choose the role invites managers only. */
export class InviteForm {
  readonly model: WritableSignal<InviteTextModel> = signal({ email: '' });
  readonly fields: FieldTree<InviteTextModel>;
  readonly chosenRole = signal<Role>('assigned');
  readonly submitting = signal(false);
  readonly alert = signal<InviteFormAlertKind | null>(null);
  readonly assignments: AssignmentChoice;

  readonly canChooseOrganizer: Signal<boolean>;
  readonly role: Signal<Role>;

  private readonly emailError: Signal<string | null>;
  private readonly shownEmail: ShownUntilValid;
  private readonly serverEmailError: WritableSignal<string | null>;

  readonly errors: Record<InviteField, Signal<string | null>>;

  constructor(
    available: () => readonly Id<'leagues'>[],
    availableTournaments: () => readonly Id<'programs'>[],
    availableCamps: () => readonly Id<'programs'>[],
    availableTrainings: () => readonly Id<'programs'>[],
    mayChooseRole: () => boolean,
  ) {
    // `required` puts the attribute on the input; the messages are ours (`inviteInput.ts`), so the
    // form and `invites.create` agree.
    this.fields = form(this.model, (path) => {
      required(path.email);
    });
    this.assignments = new AssignmentChoice(
      available,
      availableTournaments,
      availableCamps,
      availableTrainings,
      () => this.role() === 'assigned',
    );
    this.canChooseOrganizer = computed(
      () =>
        available().length > 0 ||
        this.assignments.offers().tournaments ||
        this.assignments.offers().camps ||
        this.assignments.offers().trainings,
    );
    this.role = computed(() => {
      if (!mayChooseRole()) return 'assigned';
      const chosen = this.chosenRole();
      return chosen === 'assigned' && !this.canChooseOrganizer() ? 'admin' : chosen;
    });
    this.emailError = computed(() => {
      const checked = checkInviteEmail(this.model().email);
      return checked.ok ? null : checked.error.message;
    });
    this.shownEmail = new ShownUntilValid(
      () => this.emailError() !== null,
      () => this.fields.email().dirty(),
    );
    this.serverEmailError = linkedSignal<string, string | null>({
      source: () => this.model().email,
      computation: () => null,
    });
    this.errors = {
      email: computed(() =>
        this.shownEmail.shown() ? this.emailError() : this.serverEmailError(),
      ),
      leagues: this.assignments.error,
    };
  }

  clear(): void {
    this.model.set({ email: '' });
    this.chosenRole.set('assigned');
    this.assignments.clear();
    this.fields().reset();
    this.alert.set(null);
  }

  leftEmail(): void {
    this.shownEmail.left();
  }

  async submit<R>(
    online: boolean,
    send: (values: InviteValues) => Promise<R>,
  ): Promise<InviteSubmitOutcome<R>> {
    this.alert.set(null);
    this.shownEmail.submitted();
    const emailInvalid = this.emailError() !== null;
    const assignmentsInvalid = this.assignments.submitted();
    if (emailInvalid) return { sent: false, focus: 'email' };
    if (assignmentsInvalid) return { sent: false, focus: 'leagues' };

    const pressedOffline = !online;
    if (pressedOffline) return this.showAlert('offline');

    const checked = checkInviteEmail(this.model().email);
    if (!checked.ok) return { sent: false, focus: 'email' };
    const role = this.role();
    const assigns = role === 'assigned';
    const { leagueIds, seasonIds, programIds } = this.assignments.ids();
    const { offers } = this.assignments;
    const values: InviteValues = {
      email: checked.email,
      role,
      leagueIds: assigns ? leagueIds : [],
      ...(assigns && seasonIds.length > 0 && { seasonIds }),
      ...(assigns &&
        (offers().tournaments || offers().camps || offers().trainings) && { programIds }),
    };
    this.submitting.set(true);
    try {
      const result = await send(values);
      return { sent: true, values, result };
    } catch (failure) {
      return this.failed(failure);
    } finally {
      this.submitting.set(false);
    }
  }

  private failed(failure: unknown): InviteSubmitOutcome<never> {
    if (failure instanceof ConvexOfflineError) return this.showAlert('offline');
    const refusal = inputErrorOf(failure);
    if (refusal) {
      if (refusal.field === 'email') this.serverEmailError.set(refusal.message);
      else this.assignments.setServerError(refusal.message);
      return { sent: false, focus: refusal.field };
    }
    return this.showAlert('failed');
  }

  private showAlert(alert: InviteFormAlertKind): InviteSubmitOutcome<never> {
    this.alert.set(alert);
    return { sent: false, alert };
  }
}
