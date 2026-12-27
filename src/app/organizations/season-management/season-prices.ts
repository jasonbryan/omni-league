import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePencil, lucideUndo2 } from '@ng-icons/lucide';
import { formatUsd } from '../../../../convex/lib/price';
import {
  isFreeSeason,
  sameSeasonPrices,
  SEASON_PRICE_LABELS,
} from '../../../../convex/lib/seasonPricing';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import { OUTLINE_BUTTON } from '../admin/button-classes';
import { priceRefusalOf, PRICES_UNAVAILABLE } from '../league/season-price-text';
import { HlmBadge } from '../../ui/badge';
import { HlmCard } from '../../ui/card';
import { HlmSpinner } from '../../ui/spinner';
import { PriceEditForm, type PriceChange } from './price-edit-form';
import type { OrganizerSeason } from './season-context';

const PRICES_LOCKED_NOTE = 'Prices are locked because a team or player has registered.';

// The card clips instead of hiding overflow, which would make it the sticky footer's scroll container.
const PANEL = 'mt-6 overflow-clip';

type Notice =
  | ({ kind: 'saved' | 'undoOffline' | 'undoFailed' } & PriceChange)
  | { kind: 'restored' }
  | { kind: 'undoRefused'; message: string };

const amount = (cents: number | undefined) => (cents ? formatUsd(cents) : 'None');

@Component({
  selector: 'app-season-prices',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    HlmBadge,
    HlmCard,
    HlmSpinner,
    NgIcon,
    NgTemplateOutlet,
    PriceEditForm,
  ],
  providers: [provideIcons({ lucidePencil, lucideUndo2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section hlmCard size="bare" aria-labelledby="prices-heading" [class]="panel">
      <div
        class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
      >
        <div class="flex flex-wrap items-center gap-2">
          <h2 #heading id="prices-heading" tabindex="-1" class="font-semibold">Prices</h2>
          @if (free()) {
            <span hlmBadge variant="secondary">Free season</span>
          }
        </div>
        @if (editable() && !editing()) {
          <button
            #editButton
            type="button"
            data-slot="button"
            [class]="outlineButton"
            (click)="openEdit()"
          >
            <ng-icon name="lucidePencil" data-icon="inline-start" aria-hidden="true" />Edit<span
              class="sr-only"
            >
              prices</span
            >
          </button>
        }
      </div>
      @if (notice(); as notice) {
        <div class="border-b border-border px-4 py-3 md:px-5">
          @switch (notice.kind) {
            @case ('saved') {
              <app-admin-alert
                #noticeAlert
                kind="success"
                title="Prices saved."
                [description]="savedDescription(notice)"
              >
                <ng-container [ngTemplateOutlet]="undoAction" />
              </app-admin-alert>
            }
            @case ('restored') {
              <app-admin-alert
                #noticeAlert
                kind="success"
                title="Prices restored."
                description="They are back to what they were."
              />
            }
            @case ('undoOffline') {
              <app-admin-offline-alert
                #noticeAlert
                description="The new prices are still saved. Try again when you're connected."
              >
                <ng-container [ngTemplateOutlet]="undoAction" />
              </app-admin-offline-alert>
            }
            @case ('undoFailed') {
              <app-admin-alert
                #noticeAlert
                kind="error"
                title="Prices not restored."
                description="Check your connection and try again."
              >
                <ng-container [ngTemplateOutlet]="undoAction" />
              </app-admin-alert>
            }
            @case ('undoRefused') {
              <app-admin-alert
                #noticeAlert
                kind="error"
                title="Prices not restored."
                [description]="notice.message"
              />
            }
          }
        </div>
      }
      @if (editing()) {
        <app-price-edit-form
          [seasonId]="season().seasonId"
          [prices]="season()"
          [limits]="season().priceLimits"
          (cancelled)="closeEdit()"
          (saved)="savedPrices($event)"
        />
      } @else {
        <dl class="divide-y divide-border">
          @for (row of rows(); track row.label) {
            <div class="flex items-baseline justify-between gap-3 px-4 py-3.5 md:px-5">
              <dt class="font-medium">{{ row.label }}</dt>
              <dd class="tabular-nums text-muted-foreground" [attr.data-testid]="row.testId">
                {{ row.amount }}
              </dd>
            </div>
          }
        </dl>
        @if (note(); as note) {
          <p
            data-testid="prices-note"
            class="border-t border-border px-4 py-3 text-sm text-muted-foreground md:px-5"
          >
            {{ note }}
          </p>
        }
      }
    </section>
    <ng-template #undoAction>
      @if (undoable(); as change) {
        <div class="mt-2">
          <button
            type="button"
            data-slot="button"
            [class]="outlineButton"
            [class.opacity-50]="!online() && !undoing()"
            [attr.aria-disabled]="undoing() || !online() ? 'true' : null"
            (click)="undo(change)"
          >
            @if (undoing()) {
              <hlm-spinner data-icon="inline-start" />Undoing…
            } @else {
              <ng-icon name="lucideUndo2" data-icon="inline-start" aria-hidden="true" />Undo<span
                class="sr-only"
              >
                saving the prices</span
              >
            }
          </button>
        </div>
      }
    </ng-template>
  `,
})
export class SeasonPrices {
  private readonly injector = inject(Injector);
  private readonly setPrices = injectMutation(api.seasons.setPrices);

  readonly season =
    input.required<
      Pick<
        OrganizerSeason,
        | 'seasonId'
        | 'teamPriceCents'
        | 'playerPriceCents'
        | 'pricesLocked'
        | 'pricesAvailable'
        | 'priceLimits'
      >
    >();

  protected readonly panel = PANEL;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly online = injectOnline();
  protected readonly editing = signal(false);
  protected readonly undoing = signal(false);
  protected readonly notice = signal<Notice | null>(null);

  protected readonly free = computed(() => isFreeSeason(this.season()));
  protected readonly rows = computed(() => {
    const { teamPriceCents, playerPriceCents } = this.season();
    return [
      {
        label: SEASON_PRICE_LABELS.teamPrice,
        amount: amount(teamPriceCents),
        testId: 'team-price',
      },
      {
        label: SEASON_PRICE_LABELS.playerPrice,
        amount: amount(playerPriceCents),
        testId: 'player-price',
      },
    ];
  });
  protected readonly note = computed(() => {
    const { pricesLocked, pricesAvailable } = this.season();
    if (pricesLocked) return PRICES_LOCKED_NOTE;
    return pricesAvailable ? null : PRICES_UNAVAILABLE;
  });
  protected readonly editable = computed(() => this.note() === null);

  /** Someone else's save leaves the season holding neither set of prices, and Undo would revert it. */
  protected readonly undoable = computed<PriceChange | null>(() => {
    const notice = this.notice();
    if (!notice || !('previous' in notice)) return null;
    const held = this.season();
    const holdsEither =
      sameSeasonPrices(held, notice.written) || sameSeasonPrices(held, notice.previous);
    return holdsEither ? notice : null;
  });

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly editButton = viewChild<ElementRef<HTMLButtonElement>>('editButton');
  private readonly noticeAlert = viewChild<AdminAlert | AdminOfflineAlert>('noticeAlert');

  constructor() {
    effect(() => {
      if (!this.editable()) this.moveFocusFromEdit();
    });
  }

  protected savedDescription({ written }: PriceChange): string {
    return `Team price: ${amount(written.teamPriceCents)}. Player price: ${amount(written.playerPriceCents)}.`;
  }

  protected openEdit(): void {
    if (this.undoing()) return;
    this.notice.set(null);
    this.editing.set(true);
  }

  /** The season can have locked while the form was open, and then it has no Edit. */
  protected closeEdit(): void {
    this.editing.set(false);
    this.focusAfterRender(() => (this.editButton() ?? this.heading()).nativeElement.focus());
  }

  protected savedPrices(change: PriceChange): void {
    this.editing.set(false);
    this.show({ kind: 'saved', ...change });
  }

  protected async undo({ previous, written }: PriceChange): Promise<void> {
    if (this.undoing()) return;
    if (!this.online()) return this.show({ kind: 'undoOffline', previous, written });
    this.undoing.set(true);
    try {
      await this.setPrices.run({ seasonId: this.season().seasonId, ...previous });
    } catch (failure) {
      this.undoing.set(false);
      return this.showUndoFailure(failure, { previous, written });
    }
    this.undoing.set(false);
    this.show({ kind: 'restored' });
  }

  /** Runs before the template removes the button, which would drop focus to the page. */
  private moveFocusFromEdit(): void {
    if (!untracked(this.editButton)?.nativeElement.matches(':focus')) return;
    this.focusAfterRender(() => this.heading().nativeElement.focus({ preventScroll: true }));
  }

  private showUndoFailure(failure: unknown, change: PriceChange): void {
    if (failure instanceof ConvexOfflineError) {
      return this.show({ kind: 'undoOffline', ...change });
    }
    const refusal = priceRefusalOf(failure);
    this.show(
      refusal
        ? { kind: 'undoRefused', message: refusal.message }
        : { kind: 'undoFailed', ...change },
    );
  }

  private show(notice: Notice): void {
    this.notice.set(notice);
    this.focusAfterRender(() => this.noticeAlert()?.focus());
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
