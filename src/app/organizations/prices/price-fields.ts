import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { FormField, type FieldTree } from '@angular/forms/signals';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import type { PriceRule } from '../../../../convex/lib/priceFields';
import { HlmFieldImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { priceDescription, priceFieldId, PRICES_UNAVAILABLE, type PriceTexts } from './price-text';

// The hint takes two lines in a narrow form, so the fields stay where they are when it arrives.
const ROOM_FOR_HINT = 'min-h-10.5 sm:max-lg:min-h-5.25';
const ROOM_FOR_HINT_IN_PANEL = 'min-h-10.5 sm:min-h-5.25';

/** The hint and the price fields, for the caller's own group, which names the hint in its `aria-describedby`. */
@Component({
  selector: 'app-price-fields',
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
export class PriceFields<F extends string = string> {
  readonly idPrefix = input('');
  readonly rules = input.required<readonly PriceRule<F>[]>();
  readonly fields = input.required<Readonly<Record<NoInfer<F>, FieldTree<string> | undefined>>>();
  readonly errors = input.required<Readonly<Record<NoInfer<F>, () => string | null>>>();
  readonly texts = input.required<PriceTexts>();
  /** Undefined until the server has answered. */
  readonly floorCents = input.required<number | undefined>();
  readonly unavailable = input(false);
  /** The form is in a side panel, which is as wide on a large screen as on a small one. */
  readonly inPanel = input(false);
  readonly left = output<F>();

  protected readonly hint = computed(() => {
    if (this.unavailable()) return PRICES_UNAVAILABLE;
    const floorCents = this.floorCents();
    return floorCents === undefined ? '' : this.texts().freeHint(floorCents);
  });
  protected readonly hintClass = computed(() => {
    if (this.hint() !== '') return '';
    return this.inPanel() ? ROOM_FOR_HINT_IN_PANEL : ROOM_FOR_HINT;
  });

  protected readonly rows = computed(() =>
    this.rules().flatMap(({ field, label, minimumCents }) => {
      const tree = this.fields()[field];
      if (!tree) return [];
      const id = `${this.idPrefix()}${priceFieldId(field)}`;
      const error = this.errors()[field]();
      return {
        field,
        id,
        error,
        tree,
        label: `${label} (USD)`,
        description: priceDescription(minimumCents),
        describedBy: `${id}-description${error ? ` ${id}-error` : ''}`,
      };
    }),
  );
}
