import { computed, signal, type Signal } from '@angular/core';
import { disabled, form, type FieldTree } from '@angular/forms/signals';
import { centsFromText } from '../../../../convex/lib/price';
import { checkPrices, type PriceError, type PriceRule } from '../../../../convex/lib/priceFields';

type PriceTrees<F extends string> = Record<F, FieldTree<string>>;

interface TypedPrices<F extends string> {
  fields: readonly F[];
  /** What the form holds, which stays there for when prices are available again. */
  typed: () => Readonly<Record<F, string>>;
  trees: () => PriceTrees<F>;
  unavailable: () => boolean;
  rules: () => readonly PriceRule<F>[];
}

/** The prices of a create form: blank and disabled while prices are unavailable. */
export class NewPrices<F extends string> {
  readonly rules: Signal<readonly PriceRule<F>[]>;
  readonly unavailable: Signal<boolean>;
  readonly fields: Signal<PriceTrees<F>>;
  /** The price texts the program would be created with. */
  readonly texts: Signal<Readonly<Record<F, string>>>;
  readonly errors: Signal<Partial<Record<F, PriceError<F>>>>;
  private readonly cents: Signal<Readonly<Record<`${F}Cents`, number>>>;

  constructor({ fields, typed, trees, unavailable, rules }: TypedPrices<F>) {
    const each = <K extends string, V>(entry: (field: F) => readonly [K, V]) =>
      Object.fromEntries(fields.map(entry)) as Record<K, V>;
    const none = each((field) => [field, '']);
    const blank = each((field) => [field, form(signal(''), (path) => disabled(path))]);
    this.rules = computed(rules);
    this.unavailable = computed(unavailable);
    this.fields = computed(() => (unavailable() ? blank : trees()));
    this.texts = computed(() => (unavailable() ? none : typed()));
    this.cents = computed(() => {
      const texts = this.texts();
      return each((field) => [`${field}Cents`, centsFromText(texts[field])]);
    });
    this.errors = computed(() => checkPrices(this.cents(), this.rules()));
  }

  /** A price is left out for none. */
  values(): Partial<Record<`${F}Cents`, number>> {
    const priced = Object.entries(this.cents()).filter(([, cents]) => cents !== 0);
    return Object.fromEntries(priced) as Partial<Record<`${F}Cents`, number>>;
  }
}
