import {
  ChangeDetectionStrategy,
  Component,
  computed,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { provideIcons } from '@ng-icons/core';
import { lucideGlobe } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { formatCalendarDate } from '../../../../convex/lib/seasonInput';
import { SEASON_PRICE_LABELS } from '../../../../convex/lib/seasonPricing';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { ConfirmDialog, type ConfirmAlertView } from '../admin/confirm-dialog';
import { priceRefusalOf, type PriceRefusal } from './season-price-text';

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

type PublishFailure = { kind: 'offline' } | { kind: 'failed'; refusal: PriceRefusal | null };

function failedDescription(refusal: PriceRefusal | null): string {
  switch (refusal?.kind) {
    case 'field':
      return `${SEASON_PRICE_LABELS[refusal.field]}: ${refusal.message} Edit the prices, then publish.`;
    case 'settings':
      return "Payment settings aren't ready, so the season stays a draft. Try again later.";
    default:
      return 'Check your connection and try again.';
  }
}

function alertText(failure: PublishFailure, name: string): ConfirmAlertView {
  return failure.kind === 'offline'
    ? {
        kind: 'offline',
        description: `${name} is still a draft. Try again when you're connected.`,
      }
    : {
        kind: 'failed',
        title: 'The season could not be published.',
        description: failedDescription(failure.refusal),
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
          : { kind: 'failed', refusal: priceRefusalOf(error) },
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

  private fail(failure: PublishFailure): void {
    this.failure.set(failure);
    this.dialog().focusAlert();
  }
}
