import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, form, required } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowLeft,
  lucideCalendarX,
  lucideCircleAlert,
  lucideCircleCheck,
  lucideUsers,
} from '@ng-icons/lucide';
import { ConvexError } from 'convex/values';
import {
  SELF_PARTICIPANT,
  ageConfirmationLabel,
  ageNotConfirmedMessage,
  childNameError,
  type Participant,
} from '../../../../convex/lib/individualRegistration';
import { isBillingRefusal, isPaymentRefusal } from '../../../../convex/lib/paymentRefusal';
import { formatUsd } from '../../../../convex/lib/price';
import { SIGN_IN_PATH } from '../../core/auth/guards';
import { ConvexOfflineError, injectOnline } from '../../core/data/convex';
import { ShownUntilValid } from '../../core/forms/shown-errors';
import { PageTitle } from '../../core/page-title';
import { NotFoundView } from '../../not-found/not-found-view';
import { injectRegistrationNotSavedBody } from '../../offline/not-saved-body';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { injectCheckoutAfterForm } from '../../payments/checkout-after-form';
import { NOT_OPENED } from '../../payments/checkout-return';
import { SimulatedPaymentsNotice } from '../../payments/simulated-payments-notice';
import { NotSavedView } from '../../offline/not-saved-view';
import { ServerErrorView } from '../../server-error/server-error-view';
import { Shell } from '../../shell';
import { registeringPausedText } from '../../teams/joining-paused';
import { MinorNameErrorText } from '../../teams/minor-name-error-text';
import { MinorNameForm } from '../../teams/minor-name-form';
import { RegisterSkeleton } from '../../teams/register-card';
import {
  injectRegisterPayments,
  registerRefusal,
  type ShownCharge,
} from '../../teams/register-payments';
import { HlmAlertImports } from '../../ui/alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../../ui/button/button-classes';
import { Checkbox } from '../../ui/checkbox';
import { HlmFieldImports, HlmFieldSetImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { HlmRadioGroupImports } from '../../ui/radio-group';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import type { AlertText } from '../admin/alert-text';
import { StickyFooter, STICKY_FOOTER_CLEARANCE } from '../admin/sticky-footer';
import { StickyFooterFocus } from '../admin/sticky-footer-focus';
import { HeldLines } from './held-lines';
import {
  classesCoverSeries,
  costLines,
  everyPlaceCost,
  placeCost,
  waitlistCostLines,
  type PlaceCost,
} from './place-cost';
import {
  ProgramRegistration,
  type Attending,
  type Notice,
  type NoticeState,
  type RegisteredPlace,
  type RegisterProgramState,
  type RegistrationOffer,
} from './program-registration';
import { RegisterProgramCard } from './register-program-card';

const MESSAGES = {
  failedTitle: 'You could not be registered.',
  failedDescription: 'No place was taken. Check your connection and try again.',
  offlineDescription: "Your answers are still here. Try again when you're connected.",
  joinWaitlist: 'Join the waitlist',
  joinFailedTitle: 'You could not be added to the waitlist.',
  joinFailedDescription: 'You were not added. Check your connection and try again.',
  paymentsUnavailable: (organization: string) =>
    `${organization} isn't taking payments right now, so you can't register for this.`,
  chooseSomeoneElse: 'Choose someone else',
  childNameDescription: 'Only the name is stored. It is never shown on public pages.',
} as const;

const ATTENDING_LABELS: Readonly<Record<Attending, string>> = { self: 'Me', minor: 'My child' };

type FormAlert = 'offline' | 'paused' | 'failed';

/** What the form was at a press, held until the press ends: the answer to the press itself changes who can still register. */
interface Pressed {
  state: 'form' | 'waitlist';
  joining: boolean;
  offer: RegistrationOffer;
  cost: PlaceCost;
}

const payAtHomePath = ({ registrationId }: RegisteredPlace): string =>
  `/app?registrationPayment=${NOT_OPENED}&registration=${registrationId}`;

const SHARED_REFUSALS: Readonly<Record<string, NoticeState>> = {
  registrationClosed: 'closed',
  alreadyRegistered: 'registered',
  alreadyWaiting: 'waitlisted',
  adultNotAllowed: 'adult-not-allowed',
  minorNotAllowed: 'minor-not-allowed',
};

function refusalData(failure: unknown): Record<string, unknown> | null {
  if (!(failure instanceof ConvexError)) return null;
  const data: unknown = failure.data;
  return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : null;
}

/** The registration form of a program people join one by one. The page that hosts it provides the `ProgramRegistration`. */
@Component({
  selector: 'app-register-program',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    Checkbox,
    FormField,
    HeldLines,
    HlmAlertImports,
    HlmFieldImports,
    HlmFieldSetImports,
    HlmInputImports,
    HlmRadioGroupImports,
    HlmSpinner,
    MinorNameErrorText,
    NgIcon,
    NotFoundView,
    NotSavedView,
    RegisterProgramCard,
    RegisterSkeleton,
    RouterLink,
    ServerErrorView,
    Shell,
    SimulatedPaymentsNotice,
    StickyFooter,
    StickyFooterFocus,
  ],
  providers: [
    provideIcons({
      lucideArrowLeft,
      lucideCalendarX,
      lucideCircleAlert,
      lucideCircleCheck,
      lucideUsers,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-shell>
      @if (offlineWithoutAnswer()) {
        <app-not-saved-view [body]="notSavedBody()" [retryHref]="program.path()" />
      } @else {
        @switch (state()) {
          @case ('not-found') {
            <app-not-found-view />
          }
          @case ('error') {
            <app-server-error-view [retryHref]="program.path()" />
          }
          @case ('loading') {
            <app-register-skeleton [subject]="program.skeletonSubject" />
          }
          @default {
            @if (program.heading(); as heading) {
              <app-register-program-card
                [name]="heading.name"
                [organizationName]="heading.organizationName"
                [programHref]="program.programHref()"
                [kicker]="program.kicker(joining())"
                [facts]="heading.facts"
              >
                @if (notice(); as notice) {
                  <div class="px-4 pt-5 pb-6 md:px-8 md:pb-8">
                    <div
                      #cardAlert
                      hlmAlert
                      [attr.role]="refused() ? 'alert' : 'status'"
                      tabindex="-1"
                      class="outline-offset-2 focus:outline-2 focus:outline-ring"
                    >
                      <ng-icon [name]="notice.icon" aria-hidden="true" />
                      <div hlmAlertTitle>
                        <span class="wrap-anywhere">{{ notice.title }}</span>
                      </div>
                      @if (notice.description) {
                        <div hlmAlertDescription>
                          <span class="wrap-anywhere">{{ notice.description }}</span>
                        </div>
                      }
                    </div>
                    @if (notice.action; as action) {
                      <button
                        type="button"
                        data-slot="button"
                        data-testid="refusal-action"
                        [class]="primaryButton + ' mt-4 w-full'"
                        (click)="showForm(action.asksWaitlist === true)"
                      >
                        {{ action.label }}
                      </button>
                    }
                    <a
                      [routerLink]="program.programHref()"
                      data-slot="button"
                      [class]="outlineButton + ' mt-4 w-full'"
                      ><ng-icon
                        name="lucideArrowLeft"
                        data-icon="inline-start"
                        aria-hidden="true"
                      />Back to the {{ program.kind }} page</a
                    >
                  </div>
                } @else if (offer(); as offer) {
                  <form
                    appStickyFooterFocus
                    novalidate
                    aria-labelledby="register-heading"
                    class="px-4 pt-5 pb-4 md:px-8 md:pb-8"
                    (submit)="submit($event)"
                  >
                    @if (joining()) {
                      <div hlmAlert role="note" class="mb-5">
                        <ng-icon name="lucideUsers" aria-hidden="true" />
                        <div hlmAlertTitle>{{ offer.waitlistNote.title }}</div>
                        <div hlmAlertDescription>
                          <p>{{ offer.waitlistNote.description }}</p>
                          @if (waitlistPrices(); as prices) {
                            <app-held-lines [lines]="prices.lines" [all]="prices.all" />
                          }
                        </div>
                      </div>
                    }
                    @if (formAlert(); as alert) {
                      @if (alert === 'offline') {
                        <app-admin-offline-alert
                          #formAlertBox
                          [description]="messages.offlineDescription"
                          class="mb-5"
                        />
                      } @else {
                        <app-admin-alert
                          #formAlertBox
                          kind="error"
                          [title]="failureText(alert).title"
                          [description]="failureText(alert).description"
                          class="mb-5"
                        />
                      }
                    }
                    <div hlmFieldGroup [class]="clearanceClass">
                      <fieldset #participantField hlmFieldSet id="participant">
                        <legend hlmFieldLegend id="participant-legend" variant="label">
                          Who's attending
                        </legend>
                        <hlm-radio-group
                          name="participant"
                          aria-labelledby="participant-legend"
                          [value]="attending()"
                          (valueChange)="choose($event)"
                        >
                          @for (option of options(); track option) {
                            <div hlmField orientation="horizontal">
                              <hlm-radio [inputId]="'participant-' + option" [value]="option">
                                <hlm-radio-indicator />
                              </hlm-radio>
                              <div hlmFieldContent>
                                <label hlmFieldLabel [for]="'participant-' + option">{{
                                  attendingLabels[option]
                                }}</label>
                              </div>
                            </div>
                          }
                        </hlm-radio-group>
                      </fieldset>
                      @if (attending() === 'minor') {
                        <div
                          hlmField
                          [attr.data-matches-spartan-invalid]="child.error() ? 'true' : null"
                          [attr.data-invalid]="child.error() ? 'true' : null"
                        >
                          <label hlmFieldLabel for="minor-name">Child's name</label>
                          <input
                            hlmInput
                            #nameInput
                            id="minor-name"
                            type="text"
                            autocomplete="off"
                            [formField]="child.fields.name"
                            (blur)="child.left()"
                            [attr.aria-describedby]="
                              child.error()
                                ? 'minor-name-description minor-name-error'
                                : 'minor-name-description'
                            "
                            [attr.aria-invalid]="child.error() ? 'true' : null"
                            [attr.data-invalid]="child.error() ? 'true' : null"
                            [attr.data-matches-spartan-invalid]="child.error() ? 'true' : null"
                          />
                          <p hlmFieldDescription id="minor-name-description">
                            {{ messages.childNameDescription }}
                          </p>
                          @if (child.error(); as nameError) {
                            <div hlmFieldError id="minor-name-error">
                              <ng-icon
                                name="lucideCircleAlert"
                                class="mt-0.5 shrink-0 text-base"
                                aria-hidden="true"
                              />
                              <span class="min-w-0 wrap-anywhere"
                                ><app-minor-name-error-text [error]="nameError"
                              /></span>
                            </div>
                          }
                        </div>
                      }
                      @if (hasAgeRange()) {
                        <div
                          hlmField
                          orientation="horizontal"
                          [attr.data-matches-spartan-invalid]="error() ? 'true' : null"
                          [attr.data-invalid]="error() ? 'true' : null"
                        >
                          <app-checkbox
                            controlId="age-confirmed"
                            [formField]="fields.ageConfirmed"
                            (touch)="shown.left()"
                            [describedBy]="error() ? 'age-confirmed-error' : null"
                            [showInvalid]="!!error()"
                          />
                          <div hlmFieldContent class="min-w-0">
                            <label hlmFieldLabel for="age-confirmed" class="wrap-anywhere">{{
                              ageLabel()
                            }}</label>
                            @if (error(); as error) {
                              <div hlmFieldError id="age-confirmed-error">
                                <ng-icon
                                  name="lucideCircleAlert"
                                  class="mt-0.5 shrink-0 text-base"
                                  aria-hidden="true"
                                />
                                <span class="min-w-0 wrap-anywhere">{{ error }}</span>
                              </div>
                            }
                          </div>
                        </div>
                      }
                    </div>
                    @if (takesPayments() && simulated()) {
                      <app-simulated-payments-notice class="mt-6" />
                    }
                    <div appStickyFooter>
                      <button
                        type="submit"
                        data-slot="button"
                        [class]="primaryButton + ' w-full'"
                        [class.opacity-50]="!online() && !submitting()"
                        [attr.aria-disabled]="submitting() || !online() ? 'true' : null"
                        [attr.aria-describedby]="prices()?.lines?.length ? 'price-lines' : null"
                      >
                        @if (submitting()) {
                          <hlm-spinner data-icon="inline-start" />{{ pendingLabel() }}
                        } @else {
                          {{ submitLabel() }}
                        }
                      </button>
                      @if (prices(); as prices) {
                        <app-held-lines
                          class="mt-2 text-sm text-muted-foreground"
                          linesId="price-lines"
                          [lines]="prices.lines"
                          [all]="prices.all"
                        />
                      }
                    </div>
                    <p role="status" class="sr-only">
                      {{ submitting() ? pendingStatus(offer.pendingName) : '' }}
                    </p>
                  </form>
                }
              </app-register-program-card>
            }
          }
        }
      }
    </app-shell>
  `,
})
export class RegisterProgram {
  protected readonly program = inject(ProgramRegistration);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly pageTitle = inject(PageTitle);
  private readonly openCheckout = injectCheckoutAfterForm();

  protected readonly messages = MESSAGES;
  protected readonly attendingLabels = ATTENDING_LABELS;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly clearanceClass = STICKY_FOOTER_CLEARANCE;
  protected readonly online = injectOnline();
  protected readonly notSavedBody = injectRegistrationNotSavedBody();

  private readonly pressed = signal<Pressed | null>(null);
  protected readonly submitting = computed(() => this.pressed() !== null);
  private readonly openingCheckout = signal(false);

  protected readonly offer = computed(() => this.pressed()?.offer ?? this.program.offer());
  protected readonly hasAgeRange = computed(() => this.offer()?.hasAgeRange === true);

  private readonly availability = computed(() => this.offer()?.payments);
  private readonly payments = injectRegisterPayments(this.availability);
  protected readonly simulated = this.payments.simulated;
  private readonly noticeOffline = injectOfflineWithoutAnswer(() =>
    this.payments.available() ? [this.payments.configured] : [],
  );
  protected readonly offlineWithoutAnswer = computed(
    () => this.program.offlineWithoutAnswer() || this.noticeOffline(),
  );

  private readonly refusal = registerRefusal<NoticeState>(this.program.route, this.availability);
  protected readonly refused = computed(() => this.refusal() !== null);

  /** Signed out, the page stays on its skeleton while it sends the visitor to sign in. */
  protected readonly state = computed<RegisterProgramState | 'error'>(() => {
    const pressed = this.pressed();
    if (pressed) return pressed.state;
    if (this.program.failed()) return 'error';
    const state = this.program.state();
    if (state === 'signed-out') return 'loading';
    const refusal = this.refusal();
    if (state !== 'form' && state !== 'waitlist') return state;
    if (refusal !== null && refusal !== 'paymentsUnavailable') return refusal;
    if (state === 'waitlist' || this.joinAsked()) return state;
    if (refusal === 'paymentsUnavailable') return 'payments-unavailable';
    if (this.availability() === 'unavailable' && !this.everyCost().some(classesCoverSeries)) {
      return 'payments-unavailable';
    }
    return this.payments.noticePending() ? 'loading' : state;
  });
  /** A refusal can be about the participant while the account's answer reads open, so its join action asks for the waitlist itself. */
  private readonly joinAsked = linkedSignal<unknown, boolean>({
    source: this.program.route,
    computation: () => false,
  });
  protected readonly joining = computed(
    () =>
      this.pressed()?.joining ??
      (this.state() === 'waitlist' || (this.state() === 'form' && this.joinAsked())),
  );

  private readonly everyCost = computed(() => everyPlaceCost(this.offer() ?? {}));
  /** What the place costs the participant who is chosen and named. */
  private readonly cost = computed<PlaceCost>(
    () => this.pressed()?.cost ?? placeCost(this.offer() ?? {}, this.participant()),
  );
  /** Whether a press can pay, for at least one participant it could be for. */
  protected readonly takesPayments = computed(
    () => !this.joining() && this.payments.available() && !!this.offer()?.payment,
  );
  /** What the press pays; `null` when it pays nothing. */
  private readonly payment = computed<ShownCharge | null>(() =>
    this.takesPayments() ? this.cost().payment : null,
  );
  /** What the button's amount holds, for the participant and for every other that a child's name can bring. */
  protected readonly prices = computed(() => {
    const linesOf = (cost: PlaceCost) =>
      !this.joining() && (this.payments.available() || classesCoverSeries(cost))
        ? costLines(cost)
        : [];
    const all = this.everyCost().map(linesOf);
    return all.some((lines) => lines.length > 0) ? { lines: linesOf(this.cost()), all } : null;
  });
  protected readonly waitlistPrices = computed(() => {
    const offer = this.offer();
    if (!offer?.payment || offer.payments === 'not_configured') return null;
    return {
      lines: waitlistCostLines(this.cost()),
      all: this.everyCost().map(waitlistCostLines),
    };
  });

  protected readonly submitLabel = computed(() => {
    if (this.joining()) return MESSAGES.joinWaitlist;
    const payment = this.payment();
    return payment ? `Register and pay ${formatUsd(payment.amountCents)}` : 'Register';
  });
  protected readonly pendingLabel = computed(() => {
    if (this.openingCheckout()) return 'Opening checkout…';
    return this.joining() ? 'Joining…' : 'Registering…';
  });

  protected readonly notice = computed<Notice | null>(() => {
    const state = this.state();
    switch (state) {
      case 'loading':
      case 'not-found':
      case 'signed-out':
      case 'form':
      case 'waitlist':
      case 'error':
        return null;
      case 'payments-unavailable':
        return {
          icon: 'lucideCircleAlert',
          title: MESSAGES.paymentsUnavailable(this.program.heading()?.organizationName ?? ''),
          ...(this.everyCost().some(classesCoverSeries) && {
            action: { label: MESSAGES.chooseSomeoneElse },
          }),
        };
      default:
        return this.program.notice(state);
    }
  });

  protected readonly options = computed(() => this.offer()?.options ?? []);
  private readonly chosen = signal<Attending | null>(null);
  /** The first offered option until the guardian chooses, so a program with one option needs no choice. */
  protected readonly attending = computed<Attending>(() => {
    const chosen = this.chosen();
    const options = this.options();
    return chosen !== null && options.includes(chosen) ? chosen : (options[0] ?? 'self');
  });
  protected readonly child = new MinorNameForm('', childNameError);
  private readonly participant = computed<Participant>(() =>
    this.attending() === 'self'
      ? SELF_PARTICIPANT
      : { kind: 'minor', minorName: this.child.model().name },
  );

  protected readonly ageLabel = computed(() => {
    const offer = this.offer();
    return offer
      ? ageConfirmationLabel(this.participant(), offer.minimumAge, offer.maximumAge, offer.ageOn)
      : '';
  });

  private readonly model = signal({ ageConfirmed: false });
  protected readonly fields = form(this.model, (path) => {
    required(path.ageConfirmed);
  });
  private readonly clientError = computed(() =>
    this.hasAgeRange() && this.fields.ageConfirmed().errors().length > 0
      ? ageNotConfirmedMessage(this.participant())
      : null,
  );
  protected readonly shown = new ShownUntilValid(
    () => this.clientError() !== null,
    () => this.fields.ageConfirmed().dirty(),
  );
  private readonly serverError = linkedSignal<boolean, string | null>({
    source: () => this.model().ageConfirmed,
    computation: () => null,
  });
  protected readonly error = computed(() =>
    this.shown.shown() ? this.clientError() : this.serverError(),
  );

  protected readonly formAlert = signal<FormAlert | null>(null);

  private readonly ageBox = viewChild(Checkbox);
  private readonly participantField = viewChild<ElementRef<HTMLElement>>('participantField');
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly formAlertBox = viewChild<AdminAlert | AdminOfflineAlert>('formAlertBox');
  private readonly cardAlert = viewChild<ElementRef<HTMLElement>>('cardAlert');
  private readonly focusCardAlert = signal(false);

  constructor() {
    effect(() => {
      if (this.program.state() !== 'signed-out') return;
      void this.router.navigate([SIGN_IN_PATH], {
        queryParams: { returnTo: this.program.path() },
        replaceUrl: true,
      });
    });
    // The not-found and server-error views set their own title.
    effect(() => {
      const heading = this.program.heading();
      const offer = this.program.offer();
      if (heading && offer) {
        const verb = this.joining() ? 'Join the waitlist for' : 'Register for';
        this.pageTitle.set([`${verb} ${offer.titleSubject}`, heading.name]);
      }
    });
    effect(() => {
      const alert = this.cardAlert();
      if (!this.focusCardAlert() || !alert) return;
      alert.nativeElement.focus();
      this.focusCardAlert.set(false);
    });
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    const offer = this.offer();
    if (this.submitting() || !offer) return;
    this.formAlert.set(null);
    const participant = this.participant();
    const minorName = participant.kind === 'minor' ? this.child.check() : null;
    const invalidAge = this.clientError() !== null;
    this.shown.submitted();
    if (participant.kind === 'minor' && minorName === null) {
      this.focusNameAfterRender();
      return;
    }
    if (invalidAge) {
      this.focusAgeBoxAfterRender();
      return;
    }
    if (!this.online()) {
      this.showAlert('offline');
      return;
    }
    const joining = this.joining();
    const payment = this.payment();
    this.pressed.set({
      state: this.state() === 'waitlist' ? 'waitlist' : 'form',
      joining,
      offer,
      cost: this.cost(),
    });
    const request = {
      participant: minorName === null ? participant : ({ kind: 'minor', minorName } as const),
      ageConfirmed: this.model().ageConfirmed,
    };
    let registered: RegisteredPlace | null = null;
    try {
      if (joining) await offer.join(request);
      else registered = await offer.register(request);
    } catch (failure) {
      this.pressed.set(null);
      this.showFailure(failure);
      return;
    }
    if (registered && payment) {
      this.openingCheckout.set(true);
      const leaving = await this.openCheckout(registered.checkout, payAtHomePath(registered));
      if (leaving) return;
      this.openingCheckout.set(false);
      this.pressed.set(null);
      return;
    }
    // A finished one-time form is replaced in history, so Back returns to where the visitor came from.
    await this.router.navigateByUrl(this.program.programHref(), { replaceUrl: true });
    this.pressed.set(null);
  }

  protected pendingStatus(name: string): string {
    if (this.openingCheckout()) return 'Opening checkout.';
    return this.joining() ? `Joining the waitlist for ${name}.` : `Registering for ${name}.`;
  }

  protected failureText(alert: Exclude<FormAlert, 'offline'>): AlertText {
    if (alert === 'paused') return registeringPausedText(this.program.kind);
    const { joinFailedTitle, joinFailedDescription, failedTitle, failedDescription } =
      this.messages;
    return this.joining()
      ? { title: joinFailedTitle, description: joinFailedDescription }
      : { title: failedTitle, description: failedDescription };
  }

  protected showForm(asksWaitlist: boolean): void {
    this.joinAsked.set(asksWaitlist);
    this.refusal.set(null);
    afterNextRender(
      () => this.participantField()?.nativeElement.querySelector<HTMLElement>(':checked')?.focus(),
      { injector: this.injector },
    );
  }

  protected choose(kind: string): void {
    if (kind !== 'self' && kind !== 'minor') return;
    this.chosen.set(kind);
    // The ticked box confirmed the other participant's statement.
    this.model.set({ ageConfirmed: false });
    this.fields().reset();
  }

  private showFailure(failure: unknown): void {
    if (failure instanceof ConvexOfflineError) {
      this.showAlert('offline');
      return;
    }
    if (isPaymentRefusal(failure, 'payments_unavailable')) {
      this.refusal.set('paymentsUnavailable');
      this.focusCardAlert.set(true);
      return;
    }
    if (isBillingRefusal(failure)) {
      this.showAlert('paused');
      return;
    }
    const data = refusalData(failure);
    if (data?.['field'] === 'ageConfirmed' && typeof data['message'] === 'string') {
      this.serverError.set(data['message']);
      this.focusAgeBoxAfterRender();
      return;
    }
    if (data?.['field'] === 'minorName' && typeof data['message'] === 'string') {
      this.child.showRefusal({ kind: 'text', text: data['message'] });
      this.focusNameAfterRender();
      return;
    }
    const code = data?.['unconfirmed'] === true ? 'classPaymentUnconfirmed' : data?.['code'];
    const refusal =
      typeof code === 'string' ? (SHARED_REFUSALS[code] ?? this.program.refusals[code]) : undefined;
    if (refusal) {
      this.refusal.set(refusal);
      this.focusCardAlert.set(true);
      return;
    }
    this.showAlert('failed');
  }

  private showAlert(alert: FormAlert): void {
    this.formAlert.set(alert);
    afterNextRender(() => this.formAlertBox()?.focus(), { injector: this.injector });
  }

  private focusNameAfterRender(): void {
    afterNextRender(() => this.nameInput()?.nativeElement.focus(), { injector: this.injector });
  }

  private focusAgeBoxAfterRender(): void {
    afterNextRender(() => this.ageBox()?.focus(), { injector: this.injector });
  }
}
