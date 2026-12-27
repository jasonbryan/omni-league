import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { FormField, type FieldTree } from '@angular/forms/signals';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import {
  SEASON_PRICE_FIELDS,
  SEASON_PRICE_LABELS,
  type SeasonPriceField,
  type SeasonPriceLimits,
} from '../../../../convex/lib/seasonPricing';
import { HlmFieldImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { freeSeasonHint, priceDescription, PRICES_UNAVAILABLE } from './season-price-text';

// The hint takes two lines in a narrow form, so the fields stay where they are when it arrives.
const ROOM_FOR_HINT = 'min-h-10.5 sm:max-lg:min-h-5.25';

/** The hint and the two price fields, for the caller's own group, which names the hint in its `aria-describedby`. */
@Component({
  selector: 'app-season-price-fields',
  imports: [FormField, HlmFieldImports, HlmInputImports, NgIcon],
  providers: [provideIcons({ lucideCircleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    <p hlmFieldDescription [id]="idPrefix() + 'prices-hint'" [class]="hintClass()">{{ hint() }}</p>
    @for (row of rows(); track row.field) {
      <div
        hlmField
        [attr.data-disabled]="unavailable() ? 'true' : null"
        [attr.data-matches-spartan-invalid]="row.error ? 'true' : null"
        [attr.data-invalid]="row.error ? 'true' : null"
      >
        <label hlmFieldLabel [for]="row.id">{{ row.label }}</label>
        <input
          hlmInput
          [id]="row.id"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          [formField]="row.tree"
          (blur)="left.emit(row.field)"
          [attr.aria-describedby]="row.describedBy"
          [attr.aria-invalid]="row.error ? 'true' : null"
          [attr.data-invalid]="row.error ? 'true' : null"
          [attr.data-matches-spartan-invalid]="row.error ? 'true' : null"
        />
        <p hlmFieldDescription [id]="row.id + '-description'">{{ row.description }}</p>
        @if (row.error; as error) {
          <div hlmFieldError [id]="row.id + '-error'">
            <ng-icon
              name="lucideCircleAlert"
              class="mt-0.5 shrink-0 text-base"
              aria-hidden="true"
            />
            <span>{{ error }}</span>
          </div>
        }
      </div>
    }
  `,
})
export class SeasonPriceFields {
  readonly idPrefix = input('');
  readonly fields = input.required<Record<SeasonPriceField, FieldTree<string>>>();
  readonly errors = input.required<Record<SeasonPriceField, () => string | null>>();
  /** Undefined until the server has answered. */
  readonly limits = input.required<SeasonPriceLimits | undefined>();
  readonly unavailable = input(false);
  readonly left = output<SeasonPriceField>();

  protected readonly hint = computed(() => {
    if (this.unavailable()) return PRICES_UNAVAILABLE;
    const limits = this.limits();
    return limits ? freeSeasonHint(limits.floorCents) : '';
  });
  protected readonly hintClass = computed(() => (this.hint() === '' ? ROOM_FOR_HINT : ''));

  protected readonly rows = computed(() => {
    const limits = this.limits();
    const minimums = {
      teamPrice: limits?.minimumTeamPriceCents,
      playerPrice: limits?.minimumPlayerPriceCents,
    };
    return SEASON_PRICE_FIELDS.map((field) => {
      const id = `${this.idPrefix()}${field === 'teamPrice' ? 'team-price' : 'player-price'}`;
      const error = this.errors()[field]();
      return {
        field,
        id,
        error,
        tree: this.fields()[field],
        label: `${SEASON_PRICE_LABELS[field]} (USD)`,
        description: priceDescription(minimums[field]),
        describedBy: `${id}-description${error ? ` ${id}-error` : ''}`,
      };
    });
  });
}
