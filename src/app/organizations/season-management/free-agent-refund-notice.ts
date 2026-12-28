import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { AdminAlert } from '../admin/admin-alert';
import type { AlertText } from '../admin/alert-text';

/** Someone who is owed can be among those who are not listed. */
function nobodyOwedText(hasMore: boolean): AlertText {
  return {
    title: `Nobody ${hasMore ? 'listed' : 'waiting'} here has an online payment to refund.`,
    description: 'Refunds and disputes show here when Stripe reports them.',
  };
}

function owedText(count: number, hasMore: boolean): AlertText {
  const people =
    count === 1
      ? "1 free agent has paid and isn't on a team."
      : `${count} free agents have paid and aren't on a team.`;
  return {
    title: hasMore ? `At least ${people}` : people,
    description: "Place them, or refund them in your organization's Stripe Dashboard.",
  };
}

/** Above the free agents of a season with a player price, once its registration has closed. */
@Component({
  selector: 'app-free-agent-refund-notice',
  imports: [AdminAlert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'grid',
    '[class]': "registrationClosed() ? 'border-b border-border px-4 py-3 md:px-5' : ''",
  },
  template: `
    @if (registrationClosed()) {
      <!-- As tall as the tallest text, so the rows stay where they are as Stripe reports refunds. -->
      @for (text of reserved(); track $index) {
        <app-admin-alert
          class="invisible col-start-1 row-start-1"
          aria-hidden="true"
          kind="info"
          [title]="text.title"
          [description]="text.description"
        />
      }
    }
    <div role="status" class="col-start-1 row-start-1">
      @if (registrationClosed()) {
        <app-admin-alert kind="info" [title]="shown().title" [description]="shown().description" />
      }
    </div>
  `,
})
export class FreeAgentRefundNotice {
  readonly registrationClosed = input.required<boolean>();
  /** The free agents listed who are owed a refund. */
  readonly owedCount = input.required<number>();
  readonly listedCount = input.required<number>();
  /** Whether more free agents wait than are listed. */
  readonly hasMore = input.required<boolean>();

  protected readonly shown = computed(() => {
    const count = this.owedCount();
    return count === 0 ? nobodyOwedText(this.hasMore()) : owedText(count, this.hasMore());
  });
  /** Which one is tallest depends on the width. */
  protected readonly reserved = computed(() => [
    nobodyOwedText(this.hasMore()),
    owedText(Math.max(2, this.listedCount()), this.hasMore()),
  ]);
}
