import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert, lucidePlus } from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../convex/_generated/dataModel';
import { isBillingRefusal, isPaymentRefusal } from '../../../convex/lib/paymentRefusal';
import { formatUsd } from '../../../convex/lib/price';
import { MousePressKeepsFocus } from '../core/forms/mouse-press-keeps-focus';
import { keepFocusWhenAlertGoes } from '../core/replaced-focus';
import {
  api,
  ConvexOfflineError,
  injectAction,
  injectMutation,
  injectOnline,
} from '../core/data/convex';
import { PersonChoice } from '../minors/person-choice';
import { PersonPicker } from '../minors/person-picker';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { AdminOfflineAlert } from '../organizations/admin/admin-offline-alert';
import { newEntryNote, newEntryPayment, type NewEntryPayment } from '../payments/new-entry-payment';
import { LOAD_PAGE } from '../shell/follow-link';
import { HlmAlertImports } from '../ui/alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../ui/button/button-classes';
import { HlmSkeleton } from '../ui/skeleton';
import { HlmSpinner } from '../ui/spinner';
import { joiningPausedText } from './joining-paused';
import { minorNameRefusalOf } from './minor-name-form';
import type { PlayerPayments } from './player-price-section';
import { isTeamFull } from './team-invite-form';

export const ADD_MINOR_ALERTS = {
  failed: {
    title: 'The minor could not be added.',
    description: 'Check your connection and try again.',
  },
  offline: { description: 'Your choice is still here. Try again when you’re connected.' },
  full: { title: 'The team is full.', description: 'Ask the captain to remove a player first.' },
} as const;

type Refusal = 'unavailable' | 'paused';
type Alert = 'offline' | 'failed' | 'full';

type PanelState = NewEntryPayment | 'loading' | 'failed';

@Component({
  selector: 'app-add-minor-panel',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    HlmAlertImports,
    HlmSkeleton,
    HlmSpinner,
    MousePressKeepsFocus,
    NgIcon,
    PersonPicker,
  ],
  providers: [provideIcons({ lucideCircleAlert, lucidePlus })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block', '(window:pageshow)': 'pageShown($event)' },
  template: `
    @if (state() === 'failed') {
      <div class="flex flex-col gap-4 px-4 py-4 md:px-5">
        <div hlmAlert variant="destructive" role="note">
          <ng-icon name="lucideCircleAlert" aria-hidden="true" />
          <p hlmAlertTitle>Payment details didn't load.</p>
        </div>
        <div>
          <a [href]="retryHref" data-slot="button" [class]="outlineButton">Try again</a>
        </div>
      </div>
    } @else if (addsNobody()) {
      <div class="px-4 py-4 md:px-5">
        <div #notice hlmAlert [attr.role]="refused() ? 'alert' : 'status'" tabindex="-1">
          <ng-icon name="lucideCircleAlert" aria-hidden="true" />
          <p hlmAlertTitle>
            {{ organizationName() }} isn't taking payments right now, so minors can't be added.
          </p>
        </div>
      </div>
    } @else {
      <form
        novalidate
        aria-labelledby="add-minor-form-heading"
        aria-describedby="add-minor-note"
        class="px-4 py-4 md:px-5 md:py-5"
        (submit)="submit($event)"
      >
        @if (failure(); as kind) {
          @if (kind === 'offline') {
            <app-admin-offline-alert
              #failureAlert
              [description]="alertTexts().offline.description"
              class="mb-5"
            />
          } @else {
            <app-admin-alert
              #failureAlert
              kind="error"
              [title]="alertTexts()[kind].title"
              [description]="alertTexts()[kind].description"
              class="mb-5"
            />
          }
        }
        <p
          id="add-minor-note"
          tabindex="-1"
          [attr.data-autofocus]="choice.status() === 'loading' ? '' : null"
          class="mb-5 text-sm text-muted-foreground focus:outline-none"
        >
          For a child you’re responsible for. Only their name is stored, and you manage their place
          on the roster. Players on other teams see their first name and last initial.
        </p>
        <app-person-picker [choice]="choice" legend="Which minor?" [retryHref]="retryHref" />
        @if (state() === 'loading') {
          <div
            hlmSkeleton
            class="mt-6 h-9 w-full rounded-lg pointer-coarse:h-11"
            aria-hidden="true"
          ></div>
        } @else {
          <button
            type="submit"
            appMousePressKeepsFocus
            data-slot="button"
            [class]="primaryButton + ' mt-6 w-full'"
            [class.opacity-50]="dimmed()"
            [attr.aria-disabled]="submitting() || !canSend() ? 'true' : null"
            [attr.aria-describedby]="note() === null ? null : 'add-minor-price-note'"
          >
            @if (submitting()) {
              <hlm-spinner data-icon="inline-start" />{{ pendingLabel() }}
            } @else {
              <ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />{{
                submitLabel()
              }}
            }
          </button>
          @if (note(); as note) {
            <p id="add-minor-price-note" class="mt-2 text-sm text-muted-foreground">{{ note }}</p>
          }
        }
        <p role="status" class="sr-only">{{ progress() }}</p>
      </form>
    }
  `,
})
export class AddMinorPanel {
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly loadPage = inject(LOAD_PAGE);
  private readonly addMinor = injectMutation(api.rosterEntries.addMinor);
  private readonly startPayment = injectAction(api.payments.start);

  readonly teamId = input.required<Id<'teams'>>();
  readonly organizationName = input.required<string>();
  readonly program = input.required<'season' | 'tournament'>();
  readonly hasPlayerPrice = input.required<boolean>();
  readonly payments = input.required<PlayerPayments | undefined>();
  readonly paymentsFailed = input.required<boolean>();
  readonly paymentsOffline = input.required<boolean>();
  readonly added = output<{ minorName: string; notOpened: Id<'rosterEntries'> | null }>();

  protected readonly online = injectOnline();
  protected readonly choice = new PersonChoice(signal(['minor'] as const), 'Choose a minor.');
  protected readonly canSend = computed(() => this.online() && this.choice.status() === 'ready');
  protected readonly dimmed = computed(
    () =>
      !this.canSend() &&
      !this.submitting() &&
      !(this.online() && this.choice.status() === 'loading'),
  );
  protected readonly alertTexts = computed(() => ({
    ...ADD_MINOR_ALERTS,
    paused: joiningPausedText(this.program()),
  }));

  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly retryHref = inject(Router).url;

  private readonly quote = computed(() => this.payments()?.newEntry);
  private readonly pressed = signal<PanelState | null>(null);
  readonly submitting = computed(() => this.pressed() !== null);
  private readonly openingCheckout = signal(false);

  protected readonly state = computed<PanelState>(() => {
    const pressed = this.pressed();
    if (pressed !== null) return pressed;
    if (!this.hasPlayerPrice()) return 'none';
    if (this.paymentsFailed()) return 'failed';
    const payments = this.payments();
    if (payments === undefined) return this.paymentsOffline() ? 'none' : 'loading';
    return newEntryPayment(payments?.availability, this.quote());
  });

  private readonly refusal = linkedSignal<unknown, Refusal | null>({
    source: () => this.payments()?.availability,
    computation: () => null,
  });
  protected readonly refused = computed(() => this.refusal() === 'unavailable');
  protected readonly addsNobody = computed(
    () => this.state() === 'unavailable' || (this.refused() && this.state() !== 'covered'),
  );

  private readonly alert = signal<Alert | null>(null);
  protected readonly failure = computed<Alert | 'paused' | null>(() => {
    if (this.refusal() === 'paused') return 'paused';
    return this.alert() ?? (this.refused() && this.state() === 'covered' ? 'failed' : null);
  });

  protected readonly submitLabel = computed(() => {
    const quote = this.quote();
    return this.state() === 'pay' && quote
      ? `Add and pay ${formatUsd(quote.amountCents)}`
      : 'Add minor';
  });
  protected readonly pendingLabel = computed(() => {
    if (this.openingCheckout()) return 'Opening checkout…';
    return this.state() === 'pay' ? 'Adding minor…' : 'Adding…';
  });
  protected readonly note = computed(() => {
    const state = this.state();
    if (state === 'loading' || state === 'failed') return null;
    return newEntryNote(state, this.quote(), {
      organizationName: this.organizationName(),
      payAt: 'here',
    });
  });
  protected readonly progress = computed(() => {
    if (this.state() === 'loading') return 'Loading the player price.';
    if (!this.submitting()) return '';
    return this.openingCheckout() ? 'Opening checkout.' : 'Adding the minor.';
  });

  private addedMinor: string | null = null;
  private readonly picker = viewChild(PersonPicker);
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');
  private readonly failureHost = viewChild<string, ElementRef<HTMLElement>>('failureAlert', {
    read: ElementRef,
  });
  private readonly notice = viewChild<ElementRef<HTMLElement>>('notice');

  constructor() {
    keepFocusWhenAlertGoes(
      () => this.failureHost()?.nativeElement,
      () => this.notice()?.nativeElement,
    );
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    const state = this.state();
    if (this.submitting() || state === 'loading') return;
    this.refusal.set(null);
    this.alert.set(null);
    const choiceStatus = this.choice.status();
    if (choiceStatus !== 'ready') {
      if (choiceStatus !== 'loading') this.picker()?.focus();
      return;
    }
    if (!this.choice.check()) {
      this.focusAfterRender(() => this.picker()?.focus());
      return;
    }
    if (!this.online()) {
      this.showAlert('offline');
      return;
    }
    const teamId = this.teamId();
    this.pressed.set(state);
    this.choice.hold();
    let added: FunctionReturnType<typeof api.rosterEntries.addMinor>;
    try {
      const minorId = await this.choice.askedMinorId();
      added = await this.addMinor.run({ teamId, minorId });
    } catch (failure) {
      this.endPress();
      if (!this.destroyRef.destroyed) this.showFailure(failure);
      return;
    }
    const { rosterEntryId, minorName } = added;
    if (state === 'pay') {
      await this.openCheckout(rosterEntryId, minorName);
      return;
    }
    this.endPress();
    if (!this.destroyRef.destroyed) this.added.emit({ minorName, notOpened: null });
  }

  protected pageShown({ persisted }: PageTransitionEvent): void {
    const minorName = this.addedMinor;
    if (!persisted || !this.openingCheckout() || minorName === null) return;
    this.endPress();
    this.added.emit({ minorName, notOpened: null });
  }

  private showFailure(failure: unknown): void {
    if (isPaymentRefusal(failure, 'payments_unavailable')) this.showRefusal('unavailable');
    else if (isBillingRefusal(failure)) this.showRefusal('paused');
    else if (failure instanceof ConvexOfflineError) this.showAlert('offline');
    else if (isTeamFull(failure)) this.showAlert('full');
    else {
      const refusal = minorNameRefusalOf(failure);
      if (refusal === null) {
        this.showAlert('failed');
        return;
      }
      this.choice.showRefusal(refusal);
      this.focusAfterRender(() => this.picker()?.focus());
    }
  }

  private showRefusal(refusal: Refusal): void {
    this.refusal.set(refusal);
    this.focusAfterRender(() => (this.notice()?.nativeElement ?? this.failureAlert())?.focus());
  }

  private showAlert(alert: Alert): void {
    this.alert.set(alert);
    this.focusAfterRender(() => this.failureAlert()?.focus());
  }

  private async openCheckout(rosterEntryId: Id<'rosterEntries'>, minorName: string): Promise<void> {
    this.addedMinor = minorName;
    this.openingCheckout.set(true);
    try {
      const { url } = await this.startPayment.run({ kind: 'player', rosterEntryId });
      if (!this.destroyRef.destroyed) this.loadPage(url);
    } catch {
      if (this.destroyRef.destroyed) return;
      this.endPress();
      this.added.emit({ minorName, notOpened: rosterEntryId });
    }
  }

  private endPress(): void {
    this.openingCheckout.set(false);
    this.pressed.set(null);
    this.choice.release();
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
