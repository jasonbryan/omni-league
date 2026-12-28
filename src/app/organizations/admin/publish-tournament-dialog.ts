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
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import {
  isProgramTypeNotOpen,
  programTypeNotOpenMessage,
} from '../../../../convex/lib/programTypesOpen';
import { isPaymentRefusal } from '../../../../convex/lib/paymentRefusal';
import { teamPriceFields } from '../../../../convex/lib/teamPricing';
import { publishRefusalText } from '../prices/price-text';
import type { AlertTexts } from './alert-text';
import { confirmAlertView, ConfirmDialog, type ConfirmAlertView } from './confirm-dialog';
import { pastDueBillText } from './platform-bill-text';

export interface PublishTournamentTarget {
  tournamentId: Id<'tournaments'>;
  name: string;
}

export interface PublishTournamentOutcome extends PublishTournamentTarget {
  published: boolean;
}

type PublishAlert = 'failed' | 'notOpen' | 'offline';

export const PUBLISH_TOURNAMENT_ALERTS = {
  failed: {
    title: 'The tournament could not be published.',
    description: 'Check your connection and try again.',
  },
  notOpen: {
    title: 'The tournament could not be published.',
    description: programTypeNotOpenMessage('tournament'),
  },
  offline: {
    description: "The tournament is still a draft. Try again when you're connected.",
  },
} as const satisfies AlertTexts<PublishAlert>;

const OFFLINE = confirmAlertView('offline', PUBLISH_TOURNAMENT_ALERTS);
const PRICED_TOURNAMENT = { noun: 'tournament', fields: teamPriceFields(1) };

@Component({
  selector: 'app-publish-tournament-dialog',
  imports: [ConfirmDialog],
  providers: [provideIcons({ lucideGlobe })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-confirm-dialog
      icon="lucideGlobe"
      cancelId="publish-cancel"
      confirmLabel="Publish tournament"
      pendingLabel="Publishing…"
      [heading]="heading()"
      [pending]="publishing()"
      [alert]="alert()"
      (confirmed)="publish()"
      (closed)="onClosed()"
    >
      <p>Its page will be public. Tournaments can’t be unpublished yet.</p>
    </app-confirm-dialog>
  `,
})
export class PublishTournamentDialog {
  private readonly publishTournament = injectMutation(api.tournaments.publish);

  /** The Payments page; `null` for a viewer who is not an org admin. */
  readonly payBillHref = input.required<string | null>();
  readonly dismissed = output<PublishTournamentOutcome>();

  protected readonly online = injectOnline();

  protected readonly target = signal<PublishTournamentTarget | null>(null);
  protected readonly publishing = signal(false);
  protected readonly alert = signal<ConfirmAlertView | null>(null);
  protected readonly heading = computed(() => `Publish ${this.target()?.name}?`);

  private readonly dialog = viewChild.required(ConfirmDialog);
  private published = false;

  readonly isOpen = computed(() => this.dialog().isOpen());

  open(tournament: PublishTournamentTarget): void {
    this.target.set(tournament);
    this.alert.set(null);
    this.published = false;
    this.dialog().open();
  }

  protected async publish(): Promise<void> {
    const target = this.target();
    if (!target || this.publishing()) return;
    this.alert.set(null);
    if (!this.online()) return this.fail(OFFLINE);
    this.publishing.set(true);
    try {
      await this.publishTournament.run({ tournamentId: target.tournamentId });
    } catch (failure) {
      this.publishing.set(false);
      return this.fail(failureView(failure, this.payBillHref()));
    }
    this.publishing.set(false);
    this.published = true;
    this.dialog().close();
  }

  protected onClosed(): void {
    const target = this.target();
    if (!target) return;
    this.dismissed.emit({ ...target, published: this.published });
  }

  private fail(view: ConfirmAlertView): void {
    this.alert.set(view);
    this.dialog().focusAlert();
  }
}

function failureView(failure: unknown, payBillHref: string | null): ConfirmAlertView {
  if (failure instanceof ConvexOfflineError) return OFFLINE;
  if (isProgramTypeNotOpen(failure)) {
    return { kind: 'failed', ...PUBLISH_TOURNAMENT_ALERTS.notOpen };
  }
  const { title, description } = PUBLISH_TOURNAMENT_ALERTS.failed;
  if (isPaymentRefusal(failure, 'platform_bill_past_due')) {
    return { kind: 'failed', title, ...pastDueBillText(payBillHref) };
  }
  return {
    kind: 'failed',
    title,
    description: publishRefusalText(failure, PRICED_TOURNAMENT) ?? description,
  };
}
