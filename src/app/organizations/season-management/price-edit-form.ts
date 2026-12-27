import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  type OnInit,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { form } from '@angular/forms/signals';
import type { Id } from '../../../../convex/_generated/dataModel';
import { centsFromText, priceFieldText } from '../../../../convex/lib/price';
import {
  checkSeasonPrices,
  SEASON_PRICE_FIELDS,
  type SeasonPriceField,
  type SeasonPriceLimits,
  type SeasonPrices,
} from '../../../../convex/lib/seasonPricing';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { ShownUntilValid } from '../../core/forms/shown-errors';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../admin/button-classes';
import { STICKY_FOOTER_CLEARANCE, StickyFooter } from '../admin/sticky-footer';
import { StickyFooterFocus } from '../admin/sticky-footer-focus';
import { SeasonPriceFields } from '../league/season-price-fields';
import { priceRefusalOf } from '../league/season-price-text';
import { HlmFieldImports } from '../../ui/field';
import { HlmSpinner } from '../../ui/spinner';

export interface PriceChange {
  previous: Required<SeasonPrices>;
  written: Required<SeasonPrices>;
}

type FormAlert = { kind: 'offline' } | { kind: 'failed'; description: string };

@Component({
  selector: 'app-price-edit-form',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    HlmFieldImports,
    HlmSpinner,
    MousePressKeepsFocus,
    SeasonPriceFields,
    StickyFooter,
    StickyFooterFocus,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <form
      appStickyFooterFocus
      novalidate
      aria-labelledby="edit-prices-heading"
      aria-describedby="edit-prices-hint"
      class="px-4 py-4 md:px-5"
      (submit)="save($event)"
      (keydown.escape)="cancel()"
    >
      <h3 id="edit-prices-heading" class="text-sm font-semibold">Edit prices</h3>
      @if (alert(); as alert) {
        @if (alert.kind === 'offline') {
          <app-admin-offline-alert
            #failureAlert
            description="Your prices are still here. Try again when you're connected."
            class="mt-3"
          />
        } @else {
          <app-admin-alert
            #failureAlert
            kind="error"
            title="The prices could not be saved."
            [description]="alert.description"
            class="mt-3"
          />
        }
      }
      <div hlmFieldGroup [class]="clearanceClass + ' mt-3 max-w-md'">
        <app-season-price-fields
          idPrefix="edit-"
          [fields]="fields"
          [errors]="errors"
          [limits]="limits()"
          (left)="shown[$event].left()"
        />
      </div>
      <div appStickyFooter>
        <div class="flex flex-wrap gap-2">
          <button
            type="submit"
            appMousePressKeepsFocus
            data-slot="button"
            [class]="primaryButton"
            [class.opacity-50]="!online() && !submitting()"
            [attr.aria-disabled]="submitting() || !online() ? 'true' : null"
          >
            @if (submitting()) {
              <hlm-spinner data-icon="inline-start" />Saving…
            } @else {
              Save changes
            }
          </button>
          <button
            type="button"
            appMousePressKeepsFocus
            data-slot="button"
            [class]="outlineButton"
            (click)="cancel()"
          >
            Cancel
          </button>
        </div>
      </div>
      <p role="status" class="sr-only">{{ submitting() ? 'Saving the prices.' : '' }}</p>
    </form>
  `,
})
export class PriceEditForm implements OnInit {
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly setPrices = injectMutation(api.seasons.setPrices);
  private destroyed = false;

  readonly seasonId = input.required<Id<'seasons'>>();
  readonly prices = input.required<SeasonPrices>();
  readonly limits = input.required<SeasonPriceLimits | undefined>();
  readonly cancelled = output();
  readonly saved = output<PriceChange>();

  protected readonly online = injectOnline();
  protected readonly clearanceClass = STICKY_FOOTER_CLEARANCE;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;

  private readonly model = signal({ teamPrice: '', playerPrice: '' });
  protected readonly fields = form(this.model);
  private readonly typed = computed(() => ({
    teamPriceCents: centsFromText(this.model().teamPrice),
    playerPriceCents: centsFromText(this.model().playerPrice),
  }));
  private readonly clientErrors = computed(() => checkSeasonPrices(this.typed(), this.limits()));
  protected readonly shown = {
    teamPrice: this.shownUntilValid('teamPrice'),
    playerPrice: this.shownUntilValid('playerPrice'),
  };
  private readonly serverErrors = {
    teamPrice: this.untilChanged('teamPrice'),
    playerPrice: this.untilChanged('playerPrice'),
  };
  protected readonly errors = {
    teamPrice: computed(() => this.errorOf('teamPrice')),
    playerPrice: computed(() => this.errorOf('playerPrice')),
  };
  protected readonly submitting = signal(false);
  protected readonly alert = signal<FormAlert | null>(null);

  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    effect(() => {
      const prices = this.prices();
      untracked(() => this.followPrices(prices));
    });
  }

  ngOnInit(): void {
    this.focusField('teamPrice');
  }

  /** Save sends both prices, so one the organizer has not typed in must hold what the season has now. */
  private followPrices({ teamPriceCents, playerPriceCents }: SeasonPrices): void {
    this.model.update((typed) => ({
      teamPrice: this.fields.teamPrice().dirty() ? typed.teamPrice : priceFieldText(teamPriceCents),
      playerPrice: this.fields.playerPrice().dirty()
        ? typed.playerPrice
        : priceFieldText(playerPriceCents),
    }));
  }

  protected cancel(): void {
    if (this.submitting()) return;
    this.cancelled.emit();
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.submitting()) return;
    this.alert.set(null);
    for (const field of SEASON_PRICE_FIELDS) this.shown[field].submitted();
    const invalid = SEASON_PRICE_FIELDS.find((field) => this.clientErrors()[field]);
    if (invalid) return this.focusField(invalid);
    if (!this.online()) return this.showAlert({ kind: 'offline' });
    const { teamPriceCents = 0, playerPriceCents = 0 } = this.prices();
    const previous = { teamPriceCents, playerPriceCents };
    const written = this.typed();
    this.submitting.set(true);
    try {
      await this.setPrices.run({ seasonId: this.seasonId(), ...written });
    } catch (failure) {
      this.submitting.set(false);
      if (!this.destroyed) this.showFailure(failure);
      return;
    }
    this.submitting.set(false);
    if (!this.destroyed) this.saved.emit({ previous, written });
  }

  private showFailure(failure: unknown): void {
    if (failure instanceof ConvexOfflineError) return this.showAlert({ kind: 'offline' });
    const refusal = priceRefusalOf(failure);
    if (refusal?.kind === 'field') {
      this.serverErrors[refusal.field].set(refusal.message);
      return this.focusField(refusal.field);
    }
    this.showAlert({
      kind: 'failed',
      description: refusal?.message ?? 'Check your connection and try again.',
    });
  }

  private shownUntilValid(field: SeasonPriceField): ShownUntilValid {
    return new ShownUntilValid(
      () => this.clientErrors()[field] !== undefined,
      () => this.fields[field]().dirty(),
    );
  }

  private untilChanged(field: SeasonPriceField) {
    return linkedSignal<string, string | null>({
      source: () => this.model()[field],
      computation: () => null,
    });
  }

  private errorOf(field: SeasonPriceField): string | null {
    return this.shown[field].shown()
      ? (this.clientErrors()[field]?.message ?? null)
      : this.serverErrors[field]();
  }

  private showAlert(alert: FormAlert): void {
    this.alert.set(alert);
    this.focusAfterRender(() => this.failureAlert()?.focus());
  }

  private focusField(field: SeasonPriceField): void {
    const id = field === 'teamPrice' ? 'edit-team-price' : 'edit-player-price';
    this.focusAfterRender(() =>
      this.host.nativeElement.querySelector<HTMLElement>(`#${id}`)?.focus(),
    );
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
