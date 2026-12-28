import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideClock } from '@ng-icons/lucide';
import { registrationIsOpen } from '../../../convex/lib/registration';
import { formatCalendarDate } from '../../../convex/lib/seasonInput';
import { SimulatedPaymentsNotice } from '../payments/simulated-payments-notice';
import { HlmBadge } from '../ui/badge';
import { HlmCardImports } from '../ui/card';
import {
  HomeFreeAgentPayment,
  owesRefund,
  type FreeAgentReturn,
  type HomeFreeAgent,
} from './home-free-agent-payment';

/** Nothing records cash given back, so one marked paid offline is always owed it. */
const getsMoneyBack = (payment: HomeFreeAgent['payment']): boolean =>
  payment?.paidOffline === true || owesRefund(payment);

@Component({
  selector: 'app-home-free-agents',
  imports: [HlmBadge, HlmCardImports, HomeFreeAgentPayment, NgIcon, SimulatedPaymentsNotice],
  providers: [provideIcons({ lucideClock })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block mt-8 md:mt-10' },
  template: `
    <section aria-labelledby="free-agent-heading">
      <h2 id="free-agent-heading" class="text-lg font-semibold tracking-tight">Free agent</h2>
      @if (simulated()) {
        <app-simulated-payments-notice class="mt-4" />
      }
      <ul role="list" class="mt-4 flex flex-col gap-4">
        @for (card of cards(); track card.freeAgentId) {
          <li hlmCard>
            <div hlmCardContent class="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div class="min-w-0 flex-1">
                <p class="text-base font-medium wrap-anywhere">
                  {{ card.leagueName }} &middot; {{ card.seasonName }}
                </p>
                <div class="mt-0.5 grid text-sm text-muted-foreground wrap-anywhere">
                  @if (card.longestNote; as longestNote) {
                    <!-- As tall as the longest text, so the card keeps its height as the payment changes. -->
                    <p class="invisible col-start-1 row-start-1" aria-hidden="true">
                      {{ longestNote }}
                    </p>
                  }
                  <p data-slot="free-agent-note" class="col-start-1 row-start-1">{{ card.note }}</p>
                </div>
              </div>
              <span hlmBadge variant="muted">
                <ng-icon name="lucideClock" data-icon="inline-start" aria-hidden="true" />
                Waiting</span
              >
            </div>
            @if (card.payment; as payment) {
              <div hlmCardContent>
                <app-home-free-agent-payment
                  [registration]="card"
                  [payment]="payment"
                  [returned]="returned()"
                />
              </div>
            }
          </li>
        }
      </ul>
    </section>
  `,
})
export class HomeFreeAgents {
  readonly registrations = input.required<readonly HomeFreeAgent[]>();
  readonly now = input.required<number>();
  /** Whether the notice that payments are simulated is above the cards. */
  readonly simulated = input.required<boolean>();
  readonly returned = input.required<FreeAgentReturn>();

  protected readonly cards = computed(() =>
    this.registrations().map((registration) => {
      const open = registrationIsOpen(
        {
          startDate: registration.seasonStartDate,
          registrationDeadline: registration.registrationDeadline,
        },
        this.now(),
      );
      const { organizationName, payment } = registration;
      const placement = open
        ? `An organizer places you on a team before ${formatCalendarDate(registration.registrationDeadline)}.`
        : 'An organizer places you on a team.';
      const refund = registration.leftTeamAfterStart
        ? `${organizationName}. You're no longer on a team. Ask the organizer about a refund.`
        : `You're not on a team yet. If you aren't placed, ${organizationName} refunds you.`;
      return {
        ...registration,
        note: !open && getsMoneyBack(payment) ? refund : `${organizationName}. ${placement}`,
        longestNote: !open && payment ? refund : null,
      };
    }),
  );
}
