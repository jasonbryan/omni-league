import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { provideIcons } from '@ng-icons/core';
import { lucideGlobe } from '@ng-icons/lucide';
import { ConvexError } from 'convex/values';
import { CAMP_SESSION_PRICE_FIELDS } from '../../../../convex/lib/campSessionPricing';
import { ConvexOfflineError, injectOnline } from '../../core/data/convex';
import {
  isProgramTypeNotOpen,
  programTypeNotOpenMessage,
} from '../../../../convex/lib/programTypesOpen';
import { TRAINING_PRICE_FIELDS } from '../../../../convex/lib/trainingPricing';
import { publishRefusalText } from '../prices/price-text';
import { ConfirmDialog, type ConfirmAlertView } from './confirm-dialog';
import { stripeNotActiveText } from './platform-bill-text';
import { PROGRAM_NOUNS, type PlacesProgramType } from './program-nouns';
import type { PaymentsViewer } from './payments-viewer';

const PRICE_FIELDS: Readonly<
  Record<PlacesProgramType, readonly { field: string; label: string }[]>
> = { camp: CAMP_SESSION_PRICE_FIELDS, training: TRAINING_PRICE_FIELDS };

interface PublishTarget {
  name: string;
  publish: () => Promise<unknown>;
}

@Component({
  selector: 'app-publish-program-dialog',
  imports: [ConfirmDialog],
  providers: [provideIcons({ lucideGlobe })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-confirm-dialog
      icon="lucideGlobe"
      cancelId="publish-cancel"
      [confirmLabel]="'Publish ' + nouns().one"
      pendingLabel="Publishing…"
      [heading]="heading()"
      [pending]="publishing()"
      [alert]="alert()"
      (confirmed)="publish()"
      (closed)="onClosed()"
    >
      <p>Its page will be public. {{ plural() }} can’t be unpublished yet.</p>
    </app-confirm-dialog>
  `,
})
export class PublishProgramDialog {
  readonly programType = input.required<PlacesProgramType>();
  readonly paymentsViewer = input.required<PaymentsViewer>();
  readonly dismissed = output<{ published: boolean }>();

  protected readonly online = injectOnline();

  protected readonly target = signal<PublishTarget | null>(null);
  protected readonly publishing = signal(false);
  protected readonly alert = signal<ConfirmAlertView | null>(null);
  protected readonly nouns = computed(() => PROGRAM_NOUNS[this.programType()]);
  protected readonly plural = computed(() => {
    const { many } = this.nouns();
    return `${many.charAt(0).toUpperCase()}${many.slice(1)}`;
  });
  protected readonly heading = computed(() => `Publish ${this.target()?.name}?`);

  private readonly dialog = viewChild.required(ConfirmDialog);
  private published = false;

  readonly isOpen = computed(() => this.dialog().isOpen());

  open(target: PublishTarget): void {
    this.target.set(target);
    this.alert.set(null);
    this.published = false;
    this.dialog().open();
  }

  protected async publish(): Promise<void> {
    const target = this.target();
    if (!target || this.publishing()) return;
    this.alert.set(null);
    if (!this.online()) return this.fail(this.offlineView());
    this.publishing.set(true);
    try {
      await target.publish();
    } catch (failure) {
      this.publishing.set(false);
      return this.fail(this.failureView(failure));
    }
    this.publishing.set(false);
    this.published = true;
    this.dialog().close();
  }

  protected onClosed(): void {
    if (!this.target()) return;
    this.dismissed.emit({ published: this.published });
  }

  private fail(view: ConfirmAlertView): void {
    this.alert.set(view);
    this.dialog().focusAlert();
  }

  private offlineView(): ConfirmAlertView {
    return {
      kind: 'offline',
      description: `The ${this.nouns().one} is still a draft. Try again when you're connected.`,
    };
  }

  private failureView(failure: unknown): ConfirmAlertView {
    if (failure instanceof ConvexOfflineError) return this.offlineView();
    const title = `The ${this.nouns().one} could not be published.`;
    if (isProgramTypeNotOpen(failure)) {
      return { kind: 'failed', title, description: programTypeNotOpenMessage(this.programType()) };
    }
    const notActive = stripeNotActiveText(failure, this.paymentsViewer());
    if (notActive !== null) return { kind: 'failed', title, ...notActive };
    const priceRefusal = publishRefusalText(failure, {
      noun: this.nouns().one,
      fields: PRICE_FIELDS[this.programType()],
    });
    if (priceRefusal) return { kind: 'failed', title, description: priceRefusal };
    const refusal = failure instanceof ConvexError ? (failure.data as { message?: unknown }) : null;
    const message = typeof refusal?.message === 'string' ? refusal.message : '';
    return {
      kind: 'failed',
      title,
      description: message || 'Check your connection and try again.',
    };
  }
}
