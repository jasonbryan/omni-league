import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { MarkOfflineDialog, type MarkOfflineOutcome } from '../../payments/mark-offline-dialog';
import { markedOfflineText, type MarkOfflineTarget } from '../../payments/mark-offline-text';
import type { AlertText } from './alert-text';

/**
 * The one dialog of a page with several registrants lists. A list is named by the id of the element that holds it, because a
 * series registrant is in the list of every class.
 */
@Component({
  selector: 'app-registrant-marks',
  imports: [MarkOfflineDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-mark-offline-dialog
    [organizationSlug]="organizationSlug()"
    [program]="program()"
    (dismissed)="dismissed($event)"
  />`,
})
export class RegistrantMarks {
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);

  readonly organizationSlug = input.required<string>();
  readonly program = input.required<'camp' | 'training'>();

  private readonly dialog = viewChild.required(MarkOfflineDialog);
  private readonly listId = signal<string | null>(null);
  private readonly marked = signal<AlertText | null>(null);

  readonly isOpen = computed(() => this.dialog().isOpen());

  markedIn(listId: string): AlertText | null {
    return this.listId() === listId ? this.marked() : null;
  }

  open(listId: string, target: MarkOfflineTarget): void {
    this.marked.set(null);
    this.listId.set(listId);
    this.dialog().open(target);
  }

  protected dismissed({ target, feeCents }: MarkOfflineOutcome): void {
    if (feeCents !== null) this.marked.set(markedOfflineText(target.name, feeCents));
    afterNextRender(() => this.focusIn(this.listId()!, target, feeCents !== null), {
      injector: this.injector,
    });
  }

  /** The row's button is gone after a mark, and when the registrant has paid since. */
  private focusIn(listId: string, target: MarkOfflineTarget, isMarked: boolean): void {
    const list = this.document.getElementById(listId);
    const place = list?.querySelector<HTMLElement>(
      isMarked
        ? '[data-slot="registrant-marked"] [role="status"]'
        : `[data-mark-offline-registration-id="${registrationIdOf(target)}"]`,
    );
    const disclosure = this.document.querySelector<HTMLElement>(`[aria-controls="${listId}"]`);
    (place ?? disclosure)?.focus();
  }
}

function registrationIdOf(target: MarkOfflineTarget): string | null {
  if (target.kind !== 'registration') return null;
  const { registration } = target;
  return 'campRegistrationId' in registration
    ? registration.campRegistrationId
    : registration.trainingRegistrationId;
}
