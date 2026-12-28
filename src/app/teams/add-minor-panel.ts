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
import { FormField } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert, lucidePlus } from '@ng-icons/lucide';
import type { Id } from '../../../convex/_generated/dataModel';
import { isPaymentRefusal } from '../../../convex/lib/paymentRefusal';
import { formatUsd } from '../../../convex/lib/price';
import { MousePressKeepsFocus } from '../core/forms/mouse-press-keeps-focus';
import { keepFocusWhenAlertGoes } from '../core/replaced-focus';
import { api, injectAction, injectMutation, injectOnline } from '../core/data/convex';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { AdminOfflineAlert } from '../organizations/admin/admin-offline-alert';
import { newEntryNote, newEntryPayment, type NewEntryPayment } from '../payments/new-entry-payment';
import { LOAD_PAGE } from '../shell/follow-link';
import { HlmAlertImports } from '../ui/alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../ui/button/button-classes';
import { HlmFieldImports } from '../ui/field';
import { HlmInputImports } from '../ui/input';
import { HlmSkeleton } from '../ui/skeleton';
import { HlmSpinner } from '../ui/spinner';
import { joiningPausedText } from './joining-paused';
import { MinorNameErrorText } from './minor-name-error-text';
import { MinorNameForm, type MinorNameFormAlertKind } from './minor-name-form';
import type { PlayerPayments } from './player-price-section';
import { HlmCard } from '../ui/card';

const PANEL = 'overflow-hidden';

export const ADD_MINOR_ALERTS = {
  failed: {
    title: 'The minor could not be added.',
    description: 'Check your connection and try again.',
  },
  offline: { description: 'The name is still here. Try again when you’re connected.' },
  full: { title: 'The team is full.', description: 'Ask the captain to remove a player first.' },
} as const;

/** Why the server added nobody, where the payments or the platform bill decide it. */
type Refusal = 'unavailable' | 'paused';

type PanelState = NewEntryPayment | 'loading' | 'failed';

@Component({
  selector: 'app-add-minor-panel',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    FormField,
    HlmAlertImports,
    HlmCard,
    HlmFieldImports,
    HlmInputImports,
    HlmSkeleton,
    HlmSpinner,
    MinorNameErrorText,
    MousePressKeepsFocus,
    NgIcon,
  ],
  providers: [provideIcons({ lucideCircleAlert, lucidePlus })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block', '(window:pageshow)': 'pageShown($event)' },
  template: `
    <section
      id="add-minor"
      aria-labelledby="add-minor-heading"
      hlmCard
      size="bare"
      class="${PANEL}"
    >
      <div
        class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
      >
        <h2 id="add-minor-heading" class="font-semibold">Add a minor</h2>
      </div>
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
              {{ organizationName() }} isn't taking payments yet, so minors can't be added.
            </p>
          </div>
        </div>
      } @else {
        <form
          novalidate
          aria-labelledby="add-minor-heading"
          aria-describedby="add-minor-note"
          class="px-4 py-4 md:px-5 md:py-5"
          (submit)="submit($event)"
        >
          @if (added(); as name) {
            <app-admin-alert
              #status
              kind="success"
              [title]="name + ' was added to ' + teamName() + '.'"
              class="mb-4"
            />
          }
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
          <p id="add-minor-note" class="mb-5 text-sm text-muted-foreground">
            For a child you’re responsible for. Only their name is stored, and you manage their
            place on the roster. Players on other teams see their first name and last initial.
          </p>
          <div hlmFieldGroup>
            <div
              hlmField
              [attr.data-matches-spartan-invalid]="form.error() ? 'true' : null"
              [attr.data-invalid]="form.error() ? 'true' : null"
            >
              <label hlmFieldLabel for="minor-name">Minor’s name</label>
              <input
                hlmInput
                #nameInput
                id="minor-name"
                type="text"
                autocomplete="off"
                [formField]="form.fields.name"
                (blur)="form.left()"
                [attr.aria-describedby]="
                  form.error()
                    ? 'minor-name-description minor-name-error'
                    : 'minor-name-description'
                "
                [attr.aria-invalid]="form.error() ? 'true' : null"
                [attr.data-invalid]="form.error() ? 'true' : null"
                [attr.data-matches-spartan-invalid]="form.error() ? 'true' : null"
              />
              <p hlmFieldDescription id="minor-name-description">Up to 60 characters.</p>
              @if (form.error(); as error) {
                <div hlmFieldError id="minor-name-error">
                  <ng-icon
                    name="lucideCircleAlert"
                    class="mt-0.5 shrink-0 text-base"
                    aria-hidden="true"
                  />
                  <app-minor-name-error-text [error]="error" />
                </div>
              }
            </div>
          </div>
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
              [class.opacity-50]="!online() && !submitting()"
              [attr.aria-disabled]="submitting() || !online() ? 'true' : null"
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
    </section>
  `,
})
export class AddMinorPanel {
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly loadPage = inject(LOAD_PAGE);
  private readonly addMinor = injectMutation(api.rosterEntries.addMinor);
  private readonly startPayment = injectAction(api.payments.start);

  readonly teamId = input.required<Id<'teams'>>();
  readonly teamName = input.required<string>();
  readonly organizationName = input.required<string>();
  readonly program = input.required<'season' | 'tournament'>();
  readonly hasPlayerPrice = input.required<boolean>();
  /** The team page asks, for its Player price section too. `undefined` while it loads. */
  readonly payments = input.required<PlayerPayments | undefined>();
  readonly paymentsFailed = input.required<boolean>();
  readonly paymentsOffline = input.required<boolean>();
  /** The minor is on the team, and their Checkout did not open. */
  readonly notOpened = output<Id<'rosterEntries'>>();

  protected readonly online = injectOnline();
  protected readonly form = new MinorNameForm();
  protected readonly alertTexts = computed(() => ({
    ...ADD_MINOR_ALERTS,
    paused: joiningPausedText(this.program()),
  }));
  protected readonly added = signal<string | null>(null);

  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly retryHref = inject(Router).url;

  private readonly quote = computed(() => this.payments()?.newEntry);
  /** What the page offered when it was pressed, which holds until the press ends, whatever the team becomes since. */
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

  /** The server's refusal, until the payments say more themselves. */
  private readonly refusal = linkedSignal<unknown, Refusal | null>({
    source: () => this.payments()?.availability,
    computation: () => null,
  });
  protected readonly refused = computed(() => this.refusal() === 'unavailable');
  protected readonly addsNobody = computed(
    () => this.state() === 'unavailable' || (this.refused() && this.state() !== 'covered'),
  );

  /** Refused before the payments say that the paid places are gone, the form stays and says it failed. */
  protected readonly failure = computed<MinorNameFormAlertKind | 'paused' | null>(() => {
    if (this.refusal() === 'paused') return 'paused';
    return this.form.alert() ?? (this.refused() && this.state() === 'covered' ? 'failed' : null);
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

  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly status = viewChild<AdminAlert>('status');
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
    this.added.set(null);
    this.refusal.set(null);
    this.pressed.set(state);
    const teamId = this.teamId();
    const outcome = await this.form.submit(this.online(), (minorName) =>
      this.addUnlessRefused({ teamId, minorName }),
    );
    const result = outcome.sent ? outcome.result : null;
    if (result !== null && typeof result === 'object') {
      this.form.clear();
      const { rosterEntryId, minorName } = result;
      if (state === 'pay') {
        await this.openCheckout(rosterEntryId, minorName);
        return;
      }
      this.pressed.set(null);
      this.added.set(minorName);
      this.focusAfterRender(() => this.status()?.focus());
      return;
    }
    this.pressed.set(null);
    if (result !== null) {
      this.refusal.set(result);
      this.focusAfterRender(() => (this.notice()?.nativeElement ?? this.failureAlert())?.focus());
    } else if ('focus' in outcome) {
      this.focusAfterRender(() => this.nameInput()?.nativeElement.focus());
    } else {
      this.focusAfterRender(() => this.failureAlert()?.focus());
    }
  }

  /** Back from Checkout can restore this page as it was left, with its button still pending. */
  protected pageShown({ persisted }: PageTransitionEvent): void {
    if (persisted && this.openingCheckout()) this.endPress();
  }

  private async addUnlessRefused(minor: { teamId: Id<'teams'>; minorName: string }) {
    try {
      return await this.addMinor.run(minor);
    } catch (failure) {
      if (isPaymentRefusal(failure, 'payments_unavailable')) return 'unavailable';
      if (isPaymentRefusal(failure, 'platform_bill_past_due')) return 'paused';
      throw failure;
    }
  }

  /** The team page stays in history, because the minor is on it. */
  private async openCheckout(rosterEntryId: Id<'rosterEntries'>, minorName: string): Promise<void> {
    this.openingCheckout.set(true);
    try {
      const { url } = await this.startPayment.run({ kind: 'player', rosterEntryId });
      if (!this.destroyRef.destroyed) this.loadPage(url);
    } catch {
      if (this.destroyRef.destroyed) return;
      this.endPress();
      this.added.set(minorName);
      this.notOpened.emit(rosterEntryId);
    }
  }

  private endPress(): void {
    this.openingCheckout.set(false);
    this.pressed.set(null);
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
