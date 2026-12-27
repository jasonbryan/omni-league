import { computed, signal, type Signal } from '@angular/core';
import { disabled, form, type FieldTree } from '@angular/forms/signals';
import { centsFromText } from '../../../../convex/lib/price';
import { checkPrices, type PriceError, type PriceRule } from '../../../../convex/lib/priceFields';
import type { TeamPriceField, TeamPrices } from '../../../../convex/lib/teamPricing';

export type TeamPriceTexts = Record<TeamPriceField, string>;

type TeamPriceTrees = Record<TeamPriceField, FieldTree<string>>;

const NO_PRICES: TeamPriceTexts = { teamPrice: '', playerPrice: '' };

interface TypedPrices {
  /** What the form holds, which stays there for when prices are available again. */
  typed: () => TeamPriceTexts;
  trees: () => TeamPriceTrees;
  unavailable: () => boolean;
  rules: () => readonly PriceRule<TeamPriceField>[];
}

/** The team and player price of a create form: blank and disabled while prices are unavailable. */
export class NewTeamPrices {
  readonly rules: Signal<readonly PriceRule<TeamPriceField>[]>;
  readonly unavailable: Signal<boolean>;
  readonly fields: Signal<TeamPriceTrees>;
  /** The price texts the program would be created with. */
  readonly texts: Signal<TeamPriceTexts>;
  readonly errors: Signal<Partial<Record<TeamPriceField, PriceError<TeamPriceField>>>>;
  private readonly cents: Signal<Required<TeamPrices>>;

  constructor({ typed, trees, unavailable, rules }: TypedPrices) {
    const blank = form(signal(NO_PRICES), (path) => disabled(path));
    this.rules = computed(rules);
    this.unavailable = computed(unavailable);
    this.fields = computed(() => (unavailable() ? blank : trees()));
    this.texts = computed(() => (unavailable() ? NO_PRICES : typed()));
    this.cents = computed(() => ({
      teamPriceCents: centsFromText(this.texts().teamPrice),
      playerPriceCents: centsFromText(this.texts().playerPrice),
    }));
    this.errors = computed(() => checkPrices(this.cents(), this.rules()));
  }

  /** A price is left out for none. */
  values(): { teamPriceCents?: number; playerPriceCents?: number } {
    const { teamPriceCents, playerPriceCents } = this.cents();
    return {
      ...(teamPriceCents !== 0 && { teamPriceCents }),
      ...(playerPriceCents !== 0 && { playerPriceCents }),
    };
  }
}
