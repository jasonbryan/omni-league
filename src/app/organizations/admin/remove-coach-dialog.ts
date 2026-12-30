import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { provideIcons } from '@ng-icons/core';
import { lucideTrash2 } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { coachRefusalOf } from './coach-form-state';
import { withoutCoachingText, type CoachRow } from './coach-row';
import { ConfirmDialog, type ConfirmAlertView } from './confirm-dialog';

export interface RemoveCoachOutcome {
  /** What was done, or `null` when nothing was. */
  saved: string | null;
}

/** A training program needs a coach, so the last one can lose the access and not the name. An archived program keeps every name. */
export type RemoveCoachMode = 'remove' | 'endAccess' | 'endArchivedAccess';

const END_ACCESS = {
  heading: (name: string) => `End ${name}’s coach access?`,
  action: 'End coach access',
  pending: 'Ending access…',
  saved: (name: string) => `${name}’s coach access ended.`,
  failed: (name: string) => `${name}’s coach access could not be ended.`,
};

const TEXTS = {
  remove: {
    heading: (name: string) => `Remove ${name}?`,
    action: 'Remove coach',
    pending: 'Removing…',
    name: 'The name leaves the public page. To bring them back, add them again with their email address.',
    saved: (name: string) => `${name} removed.`,
    failed: (name: string) => `${name} could not be removed.`,
  },
  endAccess: {
    ...END_ACCESS,
    name: 'The name stays on the public page, because a training program needs at least one coach. To remove it too, add another coach first.',
  },
  endArchivedAccess: {
    ...END_ACCESS,
    name: 'The name stays on the program.',
  },
} as const satisfies Record<RemoveCoachMode, object>;

const OFFLINE = {
  kind: 'offline',
  description: "Nothing has changed for them. Try again when you're connected.",
} as const;

/** Removes a coach who has access or an invite, or ends that and keeps the name. */
@Component({
  selector: 'app-remove-coach-dialog',
  imports: [ConfirmDialog],
  providers: [provideIcons({ lucideTrash2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-confirm-dialog
      icon="lucideTrash2"
      [heading]="texts().heading(name())"
      cancelId="remove-coach-cancel"
      [confirmLabel]="texts().action"
      [pendingLabel]="texts().pending"
      variant="destructive"
      [buttonIcon]="false"
      [pending]="removing()"
      [alert]="alert()"
      (confirmed)="confirm()"
      (closed)="onClosed()"
    >
      @if (effect(); as effect) {
        <p class="wrap-anywhere">{{ effect }}</p>
      }
      <p class="mt-2">{{ texts().name }}</p>
    </app-confirm-dialog>
  `,
})
export class RemoveCoachDialog {
  private readonly removeCall = injectMutation(api.programCoaches.remove);
  private readonly endAccessCall = injectMutation(api.programCoaches.endAccess);

  /** The row as the list has it now. */
  readonly coach = input.required<CoachRow | null>();
  readonly programId = input.required<Id<'programs'>>();
  readonly noun = input.required<string>();

  readonly dismissed = output<RemoveCoachOutcome>();

  protected readonly online = injectOnline();
  protected readonly removing = signal(false);
  protected readonly alert = signal<ConfirmAlertView | null>(null);
  // The call changes the row before it answers, so the text stays as it was confirmed.
  private readonly confirmed = signal<CoachRow | null>(null);
  private readonly shown = computed(() => this.confirmed() ?? this.coach());
  private readonly mode = signal<RemoveCoachMode>('remove');
  protected readonly texts = computed(() => TEXTS[this.mode()]);
  protected readonly name = computed(() => this.shown()?.name ?? '');
  protected readonly effect = computed(() => {
    const coach = this.shown();
    return coach ? withoutCoachingText(coach, this.noun()) : '';
  });

  private readonly dialog = viewChild.required(ConfirmDialog);
  private saved: string | null = null;

  open(mode: RemoveCoachMode): void {
    this.confirmed.set(null);
    this.mode.set(mode);
    this.alert.set(null);
    this.saved = null;
    this.dialog().open();
  }

  protected async confirm(): Promise<void> {
    const coach = this.coach();
    if (!coach || this.removing()) return;
    this.alert.set(null);
    if (!this.online()) return this.fail(OFFLINE);
    const call = this.mode() === 'remove' ? this.removeCall : this.endAccessCall;
    this.removing.set(true);
    this.confirmed.set(coach);
    try {
      const { programCoachId } = coach;
      await call.run({ programId: this.programId(), programCoachId });
    } catch (failure) {
      this.removing.set(false);
      this.confirmed.set(null);
      return this.fail(this.alertFor(coach.name, failure));
    }
    this.removing.set(false);
    this.saved = this.texts().saved(coach.name);
    this.dialog().close();
  }

  protected onClosed(): void {
    if (this.coach()) this.dismissed.emit({ saved: this.saved });
  }

  private alertFor(name: string, failure: unknown): ConfirmAlertView {
    if (failure instanceof ConvexOfflineError) return OFFLINE;
    return {
      kind: 'failed',
      title: this.texts().failed(name),
      description: coachRefusalOf(failure)?.message ?? 'Check your connection and try again.',
    };
  }

  private fail(alert: ConfirmAlertView): void {
    this.alert.set(alert);
    this.dialog().focusAlert();
  }
}
