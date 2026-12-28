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
import { lucideGlobe } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import type { PublishPlan } from '../../../../convex/lib/leagueGameInput';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { ConfirmDialog, confirmAlertView, type ConfirmAlertView } from '../admin/confirm-dialog';
import { refusalOf } from '../league/league-game-refusal';
import { publishQuestion, type QuestionText } from './season-schedule-text';

const CHECK_CONNECTION = 'Check your connection and try again.';

export const PUBLISH_SCHEDULE_TEXTS = {
  offline: { description: "The games are still drafts. Try again when you're connected." },
  failed: { title: 'The games could not be published.', description: CHECK_CONNECTION },
} as const;

const offlineView = () => confirmAlertView('offline', PUBLISH_SCHEDULE_TEXTS);
const failedView = (description: string) =>
  confirmAlertView('failed', {
    ...PUBLISH_SCHEDULE_TEXTS,
    failed: { ...PUBLISH_SCHEDULE_TEXTS.failed, description },
  });

@Component({
  selector: 'app-publish-schedule-dialog',
  imports: [ConfirmDialog],
  providers: [provideIcons({ lucideGlobe })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-confirm-dialog
      icon="lucideGlobe"
      cancelId="publish-schedule-cancel"
      confirmLabel="Publish"
      pendingLabel="Publishing…"
      [heading]="question().heading"
      [pending]="publishing()"
      [alert]="alert()"
      [withoutConfirm]="outOfDate()"
      (confirmed)="publish()"
      (closed)="dismissed.emit({ published: published })"
    >
      <p>{{ question().body }}</p>
    </app-confirm-dialog>
  `,
})
export class PublishScheduleDialog {
  readonly seasonId = input.required<Id<'seasons'>>();
  /** How many games were published, or `null` for a dialog that was cancelled. */
  readonly dismissed = output<{ published: number | null }>();

  private readonly publishCall = injectMutation(api.leagueGames.publishSchedule);
  private readonly online = injectOnline();

  protected readonly question = signal<QuestionText>({ heading: '', body: '' });
  protected readonly publishing = signal(false);
  protected readonly alert = signal<ConfirmAlertView | null>(null);
  /** The question no longer describes the schedule, so there is nothing to confirm. */
  protected readonly outOfDate = signal(false);
  protected published: number | null = null;
  private expected = 0;

  private readonly dialog = viewChild.required(ConfirmDialog);

  readonly isOpen = computed(() => this.dialog().isOpen());

  open(plan: PublishPlan<unknown>): void {
    this.question.set(publishQuestion(plan));
    this.expected = plan.publish.length;
    this.published = null;
    this.outOfDate.set(false);
    this.alert.set(null);
    this.dialog().open();
  }

  protected async publish(): Promise<void> {
    if (this.publishing()) return;
    this.alert.set(null);
    if (!this.online()) return this.fail(offlineView());
    this.publishing.set(true);
    try {
      const { published } = await this.publishCall.run({
        seasonId: this.seasonId(),
        expected: this.expected,
      });
      this.published = published;
    } catch (failure) {
      this.publishing.set(false);
      const refusal = refusalOf(failure);
      this.outOfDate.set(refusal?.code === 'scheduleChanged');
      return this.fail(
        failure instanceof ConvexOfflineError
          ? offlineView()
          : failedView(refusal?.message ?? CHECK_CONNECTION),
      );
    }
    this.publishing.set(false);
    this.dialog().close();
  }

  private fail(view: ConfirmAlertView): void {
    this.alert.set(view);
    this.dialog().focusAlert();
  }
}
