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
import { ConfirmDialog, type ConfirmAlertView } from './confirm-dialog';

interface CoachWithAccess {
  programCoachId: Id<'programCoaches'>;
  name: string;
}

export interface RemoveCoachOutcome {
  /** The name of the coach who was removed. */
  removed: string | null;
}

const OFFLINE = {
  kind: 'offline',
  description: "They still have access. Try again when you're connected.",
} as const;

/** Removes a coach who has access, which ends it. */
@Component({
  selector: 'app-remove-coach-dialog',
  imports: [ConfirmDialog],
  providers: [provideIcons({ lucideTrash2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-confirm-dialog
      icon="lucideTrash2"
      [heading]="'Remove ' + name() + '?'"
      cancelId="remove-coach-cancel"
      confirmLabel="Remove coach"
      pendingLabel="Removing…"
      variant="destructive"
      [buttonIcon]="false"
      [pending]="removing()"
      [alert]="alert()"
      (confirmed)="remove()"
      (closed)="onClosed()"
    >
      <p class="wrap-anywhere">
        A coach’s access to this {{ noun() }} ends at once, and the name leaves the public page. To
        bring them back, add them again with their email address.
      </p>
    </app-confirm-dialog>
  `,
})
export class RemoveCoachDialog {
  private readonly removeCall = injectMutation(api.programCoaches.remove);

  readonly programId = input.required<Id<'programs'>>();
  readonly noun = input.required<string>();

  readonly dismissed = output<RemoveCoachOutcome>();

  protected readonly online = injectOnline();
  protected readonly removing = signal(false);
  protected readonly alert = signal<ConfirmAlertView | null>(null);
  private readonly coach = signal<CoachWithAccess | null>(null);
  protected readonly name = computed(() => this.coach()?.name ?? '');

  private readonly dialog = viewChild.required(ConfirmDialog);
  private removed: string | null = null;

  open(coach: CoachWithAccess): void {
    this.coach.set(coach);
    this.alert.set(null);
    this.removed = null;
    this.dialog().open();
  }

  protected async remove(): Promise<void> {
    const coach = this.coach();
    if (!coach || this.removing()) return;
    this.alert.set(null);
    if (!this.online()) return this.fail(OFFLINE);
    this.removing.set(true);
    try {
      const { programCoachId } = coach;
      await this.removeCall.run({ programId: this.programId(), programCoachId });
    } catch (failure) {
      this.removing.set(false);
      return this.fail(this.alertFor(coach.name, failure));
    }
    this.removing.set(false);
    this.removed = coach.name;
    this.dialog().close();
  }

  protected onClosed(): void {
    if (this.coach()) this.dismissed.emit({ removed: this.removed });
  }

  private alertFor(name: string, failure: unknown): ConfirmAlertView {
    if (failure instanceof ConvexOfflineError) return OFFLINE;
    return {
      kind: 'failed',
      title: `${name} could not be removed.`,
      description: coachRefusalOf(failure)?.message ?? 'Check your connection and try again.',
    };
  }

  private fail(alert: ConfirmAlertView): void {
    this.alert.set(alert);
    this.dialog().focusAlert();
  }
}
