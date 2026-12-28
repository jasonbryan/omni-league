import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { Id } from '../../../../convex/_generated/dataModel';
import { api, injectQuery } from '../../core/data/convex';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import type { MarkOfflineTarget } from '../../payments/mark-offline-text';
import type { AlertText } from './alert-text';
import { RegistrantsList, type RegistrantRow } from './registrants-list';

@Component({
  selector: 'app-camp-registrants',
  imports: [RegistrantsList],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `<app-registrants-list
    [rows]="result.value()"
    [failed]="failed()"
    [offline]="offline()"
    [subject]="sessionName()"
    [retryHref]="retryHref()"
    [registeredCount]="registeredCount()"
    [showPayment]="!!priceCents()"
    [marked]="marked()"
    (markOffline)="emitTarget($event)"
  />`,
})
export class CampRegistrants {
  readonly sessionId = input.required<Id<'campSessions'>>();
  readonly sessionName = input.required<string>();
  readonly retryHref = input.required<string>();
  readonly registeredCount = input.required<number>();
  readonly priceCents = input.required<number | undefined>();
  readonly marked = input<AlertText | null>(null);
  readonly markOffline = output<MarkOfflineTarget>();

  protected readonly result = injectQuery(api.campRegistrations.listForSession, () => ({
    sessionId: this.sessionId(),
  }));
  protected readonly offline = injectOfflineWithoutAnswer(() => [this.result]);
  protected readonly failed = computed(() => this.result.error() !== undefined);

  protected emitTarget({ registrationId, name }: RegistrantRow): void {
    const campRegistrationId = registrationId as Id<'campRegistrations'>;
    this.markOffline.emit({
      ...{ kind: 'registration', place: 'session', name },
      registration: { campRegistrationId },
    });
  }
}
