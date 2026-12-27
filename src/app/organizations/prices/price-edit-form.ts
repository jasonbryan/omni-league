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
  type WritableSignal,
} from '@angular/core';
import { form } from '@angular/forms/signals';
import { centsFromText, priceFieldText } from '../../../../convex/lib/price';
import { centsOf, checkPrices, type Prices } from '../../../../convex/lib/priceFields';
import { ConvexOfflineError, injectOnline } from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { ShownUntilValid } from '../../core/forms/shown-errors';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../admin/button-classes';
import { STICKY_FOOTER_CLEARANCE, StickyFooter } from '../admin/sticky-footer';
import { StickyFooterFocus } from '../admin/sticky-footer-focus';
import { HlmFieldImports } from '../../ui/field';
import { HlmSpinner } from '../../ui/spinner';
import { PriceFields } from './price-fields';
import { priceFieldId, priceRefusalOf, pricesText } from './price-text';
import type { ProgramPricing, SavePrices } from './program-pricing';

export interface PriceChange {
  previous: Prices;
  written: Prices;
}

const ID_PREFIX = 'edit-';

interface PriceEntry {
  shown: ShownUntilValid;
  /** The server's refusal, until the price changes. */
  refused: WritableSignal<string | null>;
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
    PriceFields,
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
      (submit)="submit($event)"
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
        <app-price-fields
          [idPrefix]="idPrefix"
          [rules]="pricing().rules"
          [fields]="fields"
          [errors]="errors()"
          [texts]="pricing().texts"
          [floorCents]="pricing().floorCents"
          (left)="entryOf($event).shown.left()"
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
  private destroyed = false;

  readonly pricing = input.required<ProgramPricing>();
  readonly save = input.required<SavePrices>();
  readonly cancelled = output();
  readonly saved = output<PriceChange>();

  protected readonly idPrefix = ID_PREFIX;
  protected readonly online = injectOnline();
  protected readonly clearanceClass = STICKY_FOOTER_CLEARANCE;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;

  // The keys are the price fields the program offers, which can grow while the form is open.
  private readonly model = signal<Record<string, string>>({});
  protected readonly fields = form(this.model);
  private readonly typed = computed<Prices>(() =>
    Object.fromEntries(
      this.pricing().rules.map(({ field }) => [
        `${field}Cents`,
        centsFromText(this.model()[field] ?? ''),
      ]),
    ),
  );
  private readonly clientErrors = computed(() => checkPrices(this.typed(), this.pricing().rules));
  private readonly entries = new Map<string, PriceEntry>();
  protected readonly errors = computed(() =>
    Object.fromEntries(
      this.pricing().rules.map(({ field }) => [field, () => this.errorOf(field)] as const),
    ),
  );
  protected readonly submitting = signal(false);
  protected readonly alert = signal<FormAlert | null>(null);
  /** The prices each field was last filled from, which the typed ones replace. */
  private seen: Prices = {};
  /** What a Save replaces. A refusal can name newer prices than the live query has. */
  private readonly replaced = linkedSignal<Prices>(() => this.pricing().prices);

  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    effect(() => {
      const { prices, rules } = this.pricing();
      untracked(() => this.followPrices(prices, rules));
    });
  }

  ngOnInit(): void {
    this.focusField(this.pricing().rules[0].field);
  }

  /** Save sends every price, so one the organizer has not typed in must hold what the program has now. */
  private followPrices(prices: Prices, rules: ProgramPricing['rules']): void {
    const typed = rules.filter(({ field }) => this.typedIn(field));
    const untyped = rules.filter(({ field }) => !this.typedIn(field));
    this.seen = {
      ...prices,
      ...Object.fromEntries(typed.map(({ field }) => [`${field}Cents`, centsOf(this.seen, field)])),
    };
    this.model.update((texts) => ({
      ...texts,
      ...Object.fromEntries(
        untyped.map(({ field }) => [field, priceFieldText(centsOf(prices, field))]),
      ),
    }));
  }

  protected cancel(): void {
    if (this.submitting()) return;
    this.cancelled.emit();
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.submitting()) return;
    this.alert.set(null);
    const { rules } = this.pricing();
    for (const { field } of rules) this.entryOf(field).shown.submitted();
    const invalid = rules.find(({ field }) => this.clientErrors()[field]);
    if (invalid) return this.focusField(invalid.field);
    if (!this.online()) return this.showAlert({ kind: 'offline' });
    const written = this.typed();
    const previous = this.replaced();
    this.submitting.set(true);
    try {
      await this.save()({ prices: written, expected: this.seen });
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
    const { rules, texts } = this.pricing();
    const refusal = priceRefusalOf(failure, rules, texts);
    if (refusal?.kind === 'field') {
      this.entryOf(refusal.field).refused.set(refusal.message);
      return this.focusField(refusal.field);
    }
    if (refusal?.kind === 'changed') {
      this.followPrices(refusal.current, rules);
      // The alert shows these, so a second Save replaces them knowingly.
      this.seen = refusal.current;
      this.replaced.set(refusal.current);
      return this.showAlert({
        kind: 'failed',
        description: `Someone else changed the prices while you were editing. ${pricesText(refusal.current, rules)} Save again to replace them.`,
      });
    }
    this.showAlert({
      kind: 'failed',
      description: refusal?.message ?? 'Check your connection and try again.',
    });
  }

  protected entryOf(field: string): PriceEntry {
    const known = this.entries.get(field);
    if (known) return known;
    const entry = {
      shown: new ShownUntilValid(
        () => this.clientErrors()[field] !== undefined,
        () => this.typedIn(field),
      ),
      refused: linkedSignal<string | undefined, string | null>({
        source: () => this.model()[field],
        computation: () => null,
      }),
    };
    this.entries.set(field, entry);
    return entry;
  }

  private typedIn(field: string): boolean {
    return this.fields[field]?.().dirty() ?? false;
  }

  private errorOf(field: string): string | null {
    const { shown, refused } = this.entryOf(field);
    return shown.shown() ? (this.clientErrors()[field]?.message ?? null) : refused();
  }

  private showAlert(alert: FormAlert): void {
    this.alert.set(alert);
    this.focusAfterRender(() => this.failureAlert()?.focus());
  }

  private focusField(field: string): void {
    this.focusAfterRender(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(`#${ID_PREFIX}${priceFieldId(field)}`)
        ?.focus(),
    );
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
