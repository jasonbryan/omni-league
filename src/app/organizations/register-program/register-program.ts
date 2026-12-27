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
import { SIGN_IN_PATH } from '../../core/auth/guards';
import { ConvexOfflineError, injectOnline } from '../../core/data/convex';
import { ShownUntilValid } from '../../core/forms/shown-errors';
import { PageTitle } from '../../core/page-title';
import { NotFoundView } from '../../not-found/not-found-view';
import { injectRegistrationNotSavedBody } from '../../offline/not-saved-body';
import { NotSavedView } from '../../offline/not-saved-view';
import { ServerErrorView } from '../../server-error/server-error-view';
import { Shell } from '../../shell';
import { MinorNameErrorText } from '../../teams/minor-name-error-text';
import { MinorNameForm } from '../../teams/minor-name-form';
import { RegisterSkeleton } from '../../teams/register-card';
import { HlmAlertImports } from '../../ui/alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../../ui/button/button-classes';
import { Checkbox } from '../../ui/checkbox';
import { HlmFieldImports, HlmFieldSetImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { HlmRadioGroupImports } from '../../ui/radio-group';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import { StickyFooter, STICKY_FOOTER_CLEARANCE } from '../admin/sticky-footer';
import { StickyFooterFocus } from '../admin/sticky-footer-focus';
import {
  ProgramRegistration,
  type Attending,
  type Notice,
  type NoticeState,
  type RegisterProgramState,
} from './program-registration';
import { RegisterProgramCard } from './register-program-card';

const MESSAGES = {
  failedTitle: 'You could not be registered.',
  failedDescription: 'No place was taken. Check your connection and try again.',
  offlineDescription: "Your answers are still here. Try again when you're connected.",
  joinWaitlist: 'Join the waitlist',
  joinFailedTitle: 'You could not be added to the waitlist.',
  joinFailedDescription: 'You were not added. Check your connection and try again.',
  childNameDescription: 'Only the name is stored. It is never shown on public pages.',
} as const;

const ATTENDING_LABELS: Readonly<Record<Attending, string>> = { self: 'Me', minor: 'My child' };

type FormAlert = 'offline' | 'failed';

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
      @if (program.offlineWithoutAnswer()) {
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
                      <div hlmAlertDescription>
                        <span class="wrap-anywhere">{{ notice.description }}</span>
                      </div>
                    </div>
                    @if (notice.action; as action) {
                      <button
                        type="button"
                        data-slot="refusal-action"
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
                } @else if (program.offer(); as offer) {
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
                        <div hlmAlertDescription>{{ offer.waitlistNote.description }}</div>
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
                          [title]="joining() ? messages.joinFailedTitle : messages.failedTitle"
                          [description]="
                            joining() ? messages.joinFailedDescription : messages.failedDescription
                          "
                          class="mb-5"
                        />
                      }
                    }
                    <div hlmFieldGroup [class]="clearanceClass">
                      <fieldset hlmFieldSet id="participant">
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
                    <div appStickyFooter>
                      <button
                        type="submit"
                        data-slot="button"
                        [class]="primaryButton + ' w-full'"
                        [class.opacity-50]="!online() && !submitting()"
                        [attr.aria-disabled]="submitting() || !online() ? 'true' : null"
                      >
                        @if (submitting()) {
                          <hlm-spinner data-icon="inline-start" />{{
                            joining() ? 'Joining…' : 'Registering…'
                          }}
                        } @else {
                          {{ joining() ? messages.joinWaitlist : 'Register' }}
                        }
                      </button>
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

  protected readonly messages = MESSAGES;
  protected readonly attendingLabels = ATTENDING_LABELS;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly clearanceClass = STICKY_FOOTER_CLEARANCE;
  protected readonly online = injectOnline();
  protected readonly notSavedBody = injectRegistrationNotSavedBody();

  protected readonly hasAgeRange = computed(() => {
    const offer = this.program.offer();
    return offer !== null && (offer.minimumAge !== undefined || offer.maximumAge !== undefined);
  });

  private readonly refusal = linkedSignal<unknown, NoticeState | null>({
    source: this.program.route,
    computation: () => null,
  });
  protected readonly refused = computed(() => this.refusal() !== null);

  /** Signed out, the page stays on its skeleton while it sends the visitor to sign in. */
  protected readonly state = computed<RegisterProgramState | 'error'>(() => {
    if (this.program.failed()) return 'error';
    const state = this.program.state();
    if (state === 'signed-out') return 'loading';
    const refusal = this.refusal();
    return (state === 'form' || state === 'waitlist') && refusal !== null ? refusal : state;
  });
  /** A refusal can be about the participant while the account's answer reads open, so its join action asks for the waitlist itself. */
  private readonly joinAsked = linkedSignal<unknown, boolean>({
    source: this.program.route,
    computation: () => false,
  });
  protected readonly joining = computed(
    () => this.state() === 'waitlist' || (this.state() === 'form' && this.joinAsked()),
  );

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
      default:
        return this.program.notice(state);
    }
  });

  protected readonly options = computed(() => this.program.offer()?.options ?? []);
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
    const offer = this.program.offer();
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

  protected readonly submitting = signal(false);
  protected readonly formAlert = signal<FormAlert | null>(null);

  private readonly ageBox = viewChild(Checkbox);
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
    const offer = this.program.offer();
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
    this.submitting.set(true);
    const request = {
      participant: minorName === null ? participant : ({ kind: 'minor', minorName } as const),
      ageConfirmed: this.model().ageConfirmed,
    };
    try {
      await (this.joining() ? offer.join(request) : offer.register(request));
    } catch (failure) {
      this.submitting.set(false);
      this.showFailure(failure);
      return;
    }
    // A finished one-time form is replaced in history, so Back returns to where the visitor came from.
    await this.router.navigateByUrl(this.program.programHref(), { replaceUrl: true });
    this.submitting.set(false);
  }

  protected pendingStatus(name: string): string {
    return this.joining() ? `Joining the waitlist for ${name}.` : `Registering for ${name}.`;
  }

  protected showForm(asksWaitlist: boolean): void {
    this.joinAsked.set(asksWaitlist);
    this.refusal.set(null);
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
    const code = data?.['code'];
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
