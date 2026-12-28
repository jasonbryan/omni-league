import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { Id } from '../../../../convex/_generated/dataModel';
import { api, injectQuery } from '../../core/data/convex';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import type { MarkOfflineTarget } from '../../payments/mark-offline-text';
import type { AlertText } from './alert-text';
import { RegistrantsList, type RegistrantRow } from './registrants-list';

@Component({
  selector: 'app-training-registrants',
  imports: [RegistrantsList],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `<app-registrants-list
    [rows]="result.value()"
    [failed]="failed()"
    [offline]="offline()"
    [subject]="className()"
    [retryHref]="retryHref()"
    [registeredCount]="registeredCount()"
    [showKind]="true"
    [showPayment]="showPayment()"
    [unpricedKind]="unpricedKind()"
    [marked]="marked()"
    (markOffline)="emitTarget($event)"
  />`,
})
export class TrainingRegistrants {
  readonly trainingClassId = input.required<Id<'trainingClasses'>>();
  readonly className = input.required<string>();
  readonly retryHref = input.required<string>();
  readonly registeredCount = input.required<number>();
  readonly seriesPriceCents = input.required<number | undefined>();
  readonly classPriceCents = input.required<number | undefined>();
  readonly marked = input<AlertText | null>(null);
  readonly markOffline = output<MarkOfflineTarget>();

  protected readonly result = injectQuery(api.trainingRegistrations.listForClass, () => ({
    trainingClassId: this.trainingClassId(),
  }));
  protected readonly showPayment = computed(
    () => !!this.seriesPriceCents() || !!this.classPriceCents(),
  );
  protected readonly unpricedKind = computed(() => {
    if (!this.seriesPriceCents()) return 'series';
    return this.classPriceCents() ? null : 'class';
  });
  protected readonly offline = injectOfflineWithoutAnswer(() => [this.result]);
  protected readonly failed = computed(() => this.result.error() !== undefined);

  protected emitTarget({ registrationId, name, kind = 'class' }: RegistrantRow): void {
    const trainingRegistrationId = registrationId as Id<'trainingRegistrations'>;
    this.markOffline.emit({
      ...{ kind: 'registration', place: kind, name },
      registration: { trainingRegistrationId },
    });
  }
}
