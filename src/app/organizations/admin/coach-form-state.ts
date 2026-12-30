import { computed, linkedSignal, signal, type Signal } from '@angular/core';
import { form, required } from '@angular/forms/signals';
import { ConvexError } from 'convex/values';
import type { CoachInputError } from '../../../../convex/lib/coachInput';
import { ConvexOfflineError } from '../../core/data/convex';
import { ShownUntilValid } from '../../core/forms/shown-errors';
import type { AlertTexts } from './alert-text';

export type CoachFormAlertKind = 'offline' | 'failed';

export const COACH_FORM_ALERTS = {
  failed: {
    title: 'The name could not be saved.',
    description: 'Check your connection and try again.',
  },
  offline: {
    description: "The name is still here. Try again when you're connected.",
  },
} as const satisfies AlertTexts<CoachFormAlertKind>;

export type CoachSubmitOutcome =
  { sent: true; name: string } | { sent: false; focus: 'name' | 'alert' };

function nameRefusalOf(failure: unknown): string | null {
  if (!(failure instanceof ConvexError)) return null;
  const { field, message } = failure.data as Partial<Record<keyof CoachInputError, unknown>>;
  return field === 'name' && typeof message === 'string' ? message : null;
}

/** The rules and messages are `convex/lib/coachInput.ts`, which `programCoaches` applies again. */
export class CoachFormState {
  readonly model = signal({ name: '' });
  // `required` puts the attribute on the input; the message comes from the shared rules.
  readonly fields = form(this.model, (path) => {
    required(path.name);
  });
  readonly submitting = signal(false);
  readonly alert = signal<CoachFormAlertKind | null>(null);

  private readonly saved = signal(false);
  private readonly clientError: Signal<string | null>;
  private readonly shown: ShownUntilValid;
  private readonly serverError = linkedSignal<string, string | null>({
    source: () => this.model().name,
    computation: () => null,
  });

  readonly error: Signal<string | null>;

  constructor(check: (name: string) => CoachInputError | null) {
    this.clientError = computed(() => {
      // The list already holds a name that was just added, which is no repeat.
      if (this.submitting() || this.saved()) return null;
      return check(this.model().name)?.message ?? null;
    });
    this.shown = new ShownUntilValid(
      () => this.clientError() !== null,
      () => this.fields.name().dirty(),
    );
    this.error = computed(() => (this.shown.shown() ? this.clientError() : this.serverError()));
  }

  left(): void {
    this.shown.left();
  }

  async submit(
    online: boolean,
    send: (name: string) => Promise<unknown>,
  ): Promise<CoachSubmitOutcome> {
    this.alert.set(null);
    this.shown.submitted();
    if (this.clientError() !== null) return { sent: false, focus: 'name' };
    if (!online) return this.showAlert('offline');

    const name = this.model().name.trim();
    this.submitting.set(true);
    try {
      await send(name);
      this.saved.set(true);
    } catch (failure) {
      return this.failed(failure);
    } finally {
      this.submitting.set(false);
    }
    return { sent: true, name };
  }

  private failed(failure: unknown): CoachSubmitOutcome {
    if (failure instanceof ConvexOfflineError) return this.showAlert('offline');
    const refusal = nameRefusalOf(failure);
    if (refusal === null) return this.showAlert('failed');
    this.serverError.set(refusal);
    return { sent: false, focus: 'name' };
  }

  private showAlert(alert: CoachFormAlertKind): CoachSubmitOutcome {
    this.alert.set(alert);
    return { sent: false, focus: 'alert' };
  }
}
