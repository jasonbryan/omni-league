import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import type { FunctionReturnType } from 'convex/server';
import { api, injectQuery } from '../core/data/convex';
import { injectOfflineWithoutAnswer } from '../offline/offline-without-answer';
import { CheckoutPanel, PAID_ANOTHER_WAY, type CheckoutCopy } from '../payments/checkout-panel';
import {
  CANCELLED,
  injectCheckoutReturn,
  NOT_OPENED,
  REGISTER_NOT_OPENED,
} from '../payments/checkout-return';
import { PaymentCard } from '../payments/payment-card';

export type PlayerPayments = FunctionReturnType<typeof api.payments.playerPayments>;
type OwnPayment = NonNullable<PlayerPayments>['own'][number];

/** What the address holds for an entry it names in `entry`. */
const NAMED_BY_ENTRY: readonly string[] = [CANCELLED, NOT_OPENED, REGISTER_NOT_OPENED];

function notOpened(done: string): string {
  return `Checkout didn't open. ${done} Press Pay to try again.`;
}

const COPY: CheckoutCopy = {
  price: 'Player price',
  loading: 'Loading the player price.',
  cancelled: "Payment not finished. You're on the team; pay when you're ready.",
  expiring: 'Your last checkout is still closing. Try again later.',
  paidAnotherWay: PAID_ANOTHER_WAY,
  registeredNotOpened: notOpened("You're on the team."),
};

const activeOncePaid = (who: string) => `${who} be active on the team once this is paid.`;

function copyOf({ minorName, active }: OwnPayment, isOnlyEntry: boolean): CheckoutCopy {
  const copy =
    minorName === undefined
      ? COPY
      : {
          ...COPY,
          price: `Player price for ${minorName}`,
          cancelled: `Payment not finished. ${minorName} is on the team; pay when you're ready.`,
          registeredNotOpened: notOpened(`${minorName} is on the team.`),
        };
  return {
    ...copy,
    ...(!active && {
      untilPaid: activeOncePaid(minorName === undefined ? "You'll" : `${minorName} will`),
    }),
    ...(!isOnlyEntry && { payFor: minorName ?? 'yourself' }),
  };
}

/** For anyone with an entry on a team in a season or tournament with a player price: their own, and each of their minors'. */
@Component({
  selector: 'app-player-price-section',
  imports: [CheckoutPanel, PaymentCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (loaded() !== null) {
      <app-payment-card
        name="player-price"
        heading="Player price"
        offlineText="The player price shows when you're connected."
        [failed]="failed()"
        [offline]="offlineWithoutAnswer()"
        [simulated]="simulated() && loaded() !== undefined"
        [retryHref]="retryHref"
      >
        @for (entry of entries(); track entry.rosterEntryId) {
          <app-checkout-panel
            [class]="$first ? '' : 'border-t border-border pt-4'"
            [target]="entry.target"
            [payment]="entry.payment"
            [copy]="entry.copy"
            [organizationName]="organizationName()"
            [returnedWith]="entry.returnedWith"
          />
        } @empty {
          <app-checkout-panel
            [target]="loadingTarget"
            [payment]="undefined"
            [copy]="loadingCopy()"
            [organizationName]="organizationName()"
            [returnedWith]="null"
          />
        }
      </app-payment-card>
    }
  `,
})
export class PlayerPriceSection {
  /** The team page asks, because the roster shows each player's state too. `undefined` while it loads. */
  readonly payments = input.required<PlayerPayments | undefined>();
  readonly failed = input.required<boolean>();
  readonly offline = input.required<boolean>();
  readonly organizationName = input.required<string>();
  /** Whether the first of the viewer's entries is not active, which the page knows before the payments load. */
  readonly firstEntryInactive = input.required<boolean>();
  /** An entry added on this page whose Checkout did not open. */
  readonly notOpenedEntry = input.required<OwnPayment['rosterEntryId'] | null>();

  private readonly configured = injectQuery(api.payments.configured, {});
  private readonly configuredOffline = injectOfflineWithoutAnswer(() => [this.configured]);
  protected readonly offlineWithoutAnswer = computed(
    () => this.offline() || this.configuredOffline(),
  );
  protected readonly simulated = computed(() => this.configured.value()?.simulated === true);
  /** Waits until the notice above the prices is known, so they never move down for it. */
  protected readonly loaded = computed(() => {
    const payments = this.payments();
    const noticeKnown =
      this.configured.value() !== undefined || this.configured.error() !== undefined;
    return payments === null || noticeKnown ? payments : undefined;
  });
  /** Nothing below the section moves any more. */
  readonly settled = computed(
    () => this.loaded() !== undefined || this.failed() || this.offlineWithoutAnswer(),
  );

  private readonly returned = injectCheckoutReturn(
    ['playerPayment', 'entry'],
    () => !!this.loaded(),
  );

  protected readonly entries = computed(() => {
    const payments = this.loaded();
    if (!payments) return [];
    const { own, availability } = payments;
    return own.map((entry) => ({
      rosterEntryId: entry.rosterEntryId,
      target: { kind: 'player' as const, rosterEntryId: entry.rosterEntryId },
      payment: { ...entry, availability },
      copy: { ...copyOf(entry, own.length === 1), ...this.registeredCopy(entry) },
      returnedWith: this.returnedTo(entry),
    }));
  });

  protected readonly loadingTarget = { kind: 'player' as const };
  protected readonly loadingCopy = computed<CheckoutCopy>(() => ({
    ...COPY,
    ...(this.firstEntryInactive() && { untilPaid: activeOncePaid("You'll") }),
  }));
  protected readonly retryHref = inject(Router).url;

  /** The address names the entry of a Checkout the payer left or that did not open; a payment's id names its own. */
  private returnedTo({ rosterEntryId }: OwnPayment): string | null {
    if (this.notOpenedEntry() === rosterEntryId) return NOT_OPENED;
    const { playerPayment, entry } = this.returned;
    if (
      playerPayment !== null &&
      NAMED_BY_ENTRY.includes(playerPayment) &&
      entry !== rosterEntryId
    ) {
      return null;
    }
    return playerPayment === REGISTER_NOT_OPENED ? NOT_OPENED : playerPayment;
  }

  private registeredCopy({ rosterEntryId }: OwnPayment): Partial<CheckoutCopy> {
    const { playerPayment, entry } = this.returned;
    return playerPayment === REGISTER_NOT_OPENED && entry === rosterEntryId
      ? { registeredNotOpened: notOpened('Your team is registered.') }
      : {};
  }
}
