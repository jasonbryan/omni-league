import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  viewChild,
} from '@angular/core';
import { CAMP_SESSION_PRICE_FIELDS } from '../../../../convex/lib/campSessionPricing';
import { centsFromText, priceFieldText } from '../../../../convex/lib/price';
import { centsOf, checkPrices, isFree, priceRules } from '../../../../convex/lib/priceFields';
import {
  CAMP_SESSION_PRICE_TEXTS,
  priceDescription,
  priceRefusalOf,
  PRICES_UNAVAILABLE,
  pricesText,
} from '../prices/price-text';
import type { SavePrices } from '../prices/program-pricing';
import { RowEditor, type RowEditorWords, type RowRefusalOf, type RowSave } from './row-editor';
import type { SavedChange } from './saved-notice';

export type SessionPriceSave = (
  target: string,
  change: Parameters<SavePrices>[0],
) => Promise<unknown>;

const WORDS: RowEditorWords = {
  name: 'price',
  label: 'Price (USD)',
  inputMode: 'decimal',
  save: 'Save price',
  saving: 'Saving the price.',
  failedTitle: 'The price could not be saved.',
  restoreFailed: 'The price could not be restored. Try again.',
};

const pricesIn = (text: string) => ({ priceCents: centsFromText(text) });

@Component({
  selector: 'app-session-price-editor',
  imports: [RowEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <app-row-editor
      [words]="words"
      [target]="target()"
      [subject]="subject()"
      [value]="value()"
      [description]="description"
      [closed]="closed()"
      [check]="check"
      [save]="saveText"
      [refusalOf]="refusalOf"
      (saved)="saved.emit($event)"
      (undone)="undone.emit()"
    />
  `,
})
export class SessionPriceEditor {
  readonly target = input.required<string>();
  readonly subject = input.required<string>();
  readonly priceCents = input.required<number | undefined>();
  readonly locked = input.required<boolean>();
  /** Undefined while the payment settings are not ready. */
  readonly floorCents = input.required<number | undefined>();
  readonly save = input.required<SessionPriceSave>();

  readonly saved = output<SavedChange>();
  readonly undone = output();

  private readonly editor = viewChild(RowEditor);
  readonly saving = computed(() => this.editor()?.saving() ?? false);
  readonly undoing = computed(() => this.editor()?.undoing() ?? false);
  readonly unsaved = computed(() => this.editor()?.unsaved() ?? false);

  protected readonly words = WORDS;
  private readonly rules = computed(() => priceRules(CAMP_SESSION_PRICE_FIELDS, this.floorCents()));
  protected readonly value = computed(() => priceFieldText(this.priceCents()));
  protected readonly closed = computed(() => {
    if (this.locked()) return CAMP_SESSION_PRICE_TEXTS.lockedNote;
    return this.floorCents() === undefined ? PRICES_UNAVAILABLE : null;
  });

  protected readonly description = (text: string) => {
    const floorCents = this.floorCents();
    const lowest = priceDescription(this.rules()[0].minimumCents);
    return floorCents !== undefined && isFree(pricesIn(text), CAMP_SESSION_PRICE_FIELDS)
      ? `${lowest} ${CAMP_SESSION_PRICE_TEXTS.freeHint(floorCents)}`
      : lowest;
  };

  protected readonly check = (text: string) =>
    checkPrices(pricesIn(text), this.rules()).price?.message ?? null;

  protected readonly saveText: RowSave = async (text, seen) => {
    const [written, previous] = [pricesIn(text), pricesIn(seen)];
    const [save, target, subject] = [this.save(), this.target(), this.subject()];
    await save(target, { prices: written, expected: previous });
    return {
      saved: `Price saved for ${subject}.`,
      restored: `Price restored for ${subject}.`,
      undo: () => save(target, { prices: previous, expected: written }),
    };
  };

  protected readonly refusalOf: RowRefusalOf = (failure, action) => {
    const refusal = priceRefusalOf(failure, CAMP_SESSION_PRICE_FIELDS, CAMP_SESSION_PRICE_TEXTS);
    if (refusal === null) return null;
    if (refusal.kind === 'field') return { under: 'field', message: refusal.message };
    if (refusal.kind !== 'changed') return { under: 'alert', message: refusal.message };
    if (action === 'undo') {
      return { under: 'alert', message: 'Someone else has changed the price since.' };
    }
    return {
      under: 'alert',
      message: `Someone else changed the price while you were editing. ${pricesText(refusal.current, CAMP_SESSION_PRICE_FIELDS)} Save again to replace it.`,
      seen: priceFieldText(centsOf(refusal.current, 'price')),
    };
  };
}
