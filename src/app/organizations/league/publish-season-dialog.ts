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
import { isPaymentRefusal } from '../../../../convex/lib/paymentRefusal';
import { formatCalendarDate } from '../../../../convex/lib/seasonInput';
import { teamPriceFields } from '../../../../convex/lib/teamPricing';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import type { AlertText } from '../admin/alert-text';
import { ConfirmDialog, type ConfirmAlertView } from '../admin/confirm-dialog';
import { pastDueBillText } from '../admin/platform-bill-text';
import { publishRefusalText } from '../prices/price-text';

export interface PublishSeasonTarget {
  seasonId: Id<'seasons'>;
  name: string;
  registrationDeadline: string;
  leagueName: string;
}

export interface PublishSeasonOutcome {
  seasonId: Id<'seasons'>;
  name: string;
  published: boolean;
}

type PublishFailure =
  { kind: 'offline' } | ({ kind: 'failed' } & Pick<AlertText, 'description' | 'payBillHref'>);

const PRICED_SEASON = { noun: 'season', fields: teamPriceFields(1) };

function alertText(failure: PublishFailure, name: string): ConfirmAlertView {
  return failure.kind === 'offline'
    ? {
        kind: 'offline',
        description: `${name} is still a draft. Try again when you're connected.`,
      }
    : {
        kind: 'failed',
        title: 'The season could not be published.',
        description: failure.description,
        payBillHref: failure.payBillHref ?? null,
      };
}

@Component({
  selector: 'app-publish-season-dialog',
  imports: [ConfirmDialog],
  providers: [provideIcons({ lucideGlobe })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-confirm-dialog
      icon="lucideGlobe"
      cancelId="publish-season-cancel"
      confirmLabel="Publish season"
      pendingLabel="Publishing…"
      [heading]="heading()"
      [pending]="publishing()"
      [alert]="alert()"
      (confirmed)="publish()"
      (closed)="onClosed()"
    >
      <p>
        It will appear on {{ target()?.leagueName }}’s public page, and players can register until
        {{ deadline() }}. Seasons can’t be unpublished yet.
      </p>
    </app-confirm-dialog>
  `,
})
export class PublishSeasonDialog {
  private readonly publishSeason = injectMutation(api.seasons.publish);

  /** The Payments page; `null` for a viewer who is not an org admin. */
  readonly payBillHref = input.required<string | null>();
  readonly dismissed = output<PublishSeasonOutcome>();

  protected readonly online = injectOnline();

  protected readonly target = signal<PublishSeasonTarget | null>(null);
  protected readonly publishing = signal(false);
  private readonly failure = signal<PublishFailure | null>(null);
  protected readonly heading = computed(() => `Publish ${this.target()?.name}?`);
  protected readonly alert = computed(() => {
    const failure = this.failure();
    const target = this.target();
    return failure && target ? alertText(failure, target.name) : null;
  });
  protected readonly deadline = computed(() => {
    const target = this.target();
    return target ? formatCalendarDate(target.registrationDeadline) : '';
  });

  private readonly dialog = viewChild.required(ConfirmDialog);
  private published = false;

  readonly isOpen = computed(() => this.dialog().isOpen());

  open(season: PublishSeasonTarget): void {
    this.target.set(season);
    this.failure.set(null);
    this.published = false;
    this.dialog().open();
  }

  protected async publish(): Promise<void> {
    const target = this.target();
    if (!target || this.publishing()) return;
    this.failure.set(null);
    if (!this.online()) return this.fail({ kind: 'offline' });
    this.publishing.set(true);
    try {
      await this.publishSeason.run({ seasonId: target.seasonId });
    } catch (error) {
      this.publishing.set(false);
      return this.fail(
        error instanceof ConvexOfflineError
          ? { kind: 'offline' }
          : { kind: 'failed', ...this.refusalText(error) },
      );
    }
    this.publishing.set(false);
    this.published = true;
    this.dialog().close();
  }

  protected onClosed(): void {
    const target = this.target();
    if (!target) return;
    this.dismissed.emit({
      seasonId: target.seasonId,
      name: target.name,
      published: this.published,
    });
  }

  private refusalText(error: unknown): Pick<AlertText, 'description' | 'payBillHref'> {
    if (isPaymentRefusal(error, 'platform_bill_past_due')) {
      return pastDueBillText(this.payBillHref());
    }
    return {
      description:
        publishRefusalText(error, PRICED_SEASON) ?? 'Check your connection and try again.',
    };
  }

  private fail(failure: PublishFailure): void {
    this.failure.set(failure);
    this.dialog().focusAlert();
  }
}
