import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  linkedSignal,
  signal,
  viewChild,
  type Signal,
} from '@angular/core';
import { FormField, form, required, validate } from '@angular/forms/signals';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert, lucideEye, lucideEyeOff, lucideWifiOff } from '@ng-icons/lucide';
import { AuthService } from '../core/auth/auth.service';
import { requestSignIn, type SignInResult } from '../core/auth/password-auth';
import { injectContinueToReturnTo } from '../core/auth/continue-to-return-to';
import { googleCallbackUrls, returnToOrApp, verificationCallbackUrl } from '../core/auth/return-to';
import {
  type GoogleReturnError,
  googleReturnError,
  requestGoogleSignIn,
} from '../core/auth/google-auth';
import { GoogleSignInStatus } from '../core/auth/google-sign-in-status';
import { ContinueWithGoogle } from './continue-with-google';
import { MESSAGES, type ResettableAlert, resetAlert, throttleAlert } from './sign-in-messages';
import { SendingStatus } from '../core/auth/sending-status';
import { EMAIL_SHAPE } from '../core/auth/email-shape';
import { ResendEmail } from '../verify-email/resend-email';
import { SupportContact } from '../verify-email/support-contact';
import { injectOfflineTitle, injectOnline } from '../core/data/convex';
import { ShownUntilValid } from '../core/forms/shown-errors';
import { PublicLayout } from '../public-layout/public-layout';
import { MousePressKeepsFocus } from '../core/forms/mouse-press-keeps-focus';
import { HlmAlertImports } from '../ui/alert';
import { HlmCard } from '../ui/card';
import { HlmFieldImports } from '../ui/field';
import { HlmInputImports } from '../ui/input';
import { HlmSpinner } from '../ui/spinner';

export { MESSAGES };

type FieldName = 'email' | 'password';
const FIELDS: readonly FieldName[] = ['email', 'password'];

interface SignInModel {
  email: string;
  password: string;
}

type FormAlert =
  | { title: string; description: string }
  | ResettableAlert
  | 'offline'
  | { unverified: string }
  | { google: GoogleReturnError };

function googleAlert(error: string | null): FormAlert | null {
  const google = googleReturnError(error);
  return google === null ? null : { google };
}

/** The address the sign-up page passes in navigation state, so the field is filled after verifying elsewhere. */
function emailFromState(state: unknown): string {
  if (typeof state !== 'object' || state === null) return '';
  const email: unknown = (state as Record<string, unknown>)['email'];
  return typeof email === 'string' ? email : '';
}

// Class strings are the approved mockup's, written as static attributes so Angular sets them before the element is inserted: a `[class]` binding could land after the first style pass, and `transition-all` would then animate it.
// The buttons carry `buttonVariants` output unmerged, as the mockup draws it, so `border-transparent` stays beside `border-border` and the outline button shows no edge.

/** A wrong password and an address with no account get the same alert, with neither field marked invalid, so the page reveals nothing about which addresses exist. */
@Component({
  selector: 'app-sign-in-page',
  imports: [
    ContinueWithGoogle,
    HlmSpinner,
    MousePressKeepsFocus,
    FormField,
    HlmAlertImports,
    HlmCard,
    HlmFieldImports,
    HlmInputImports,
    NgIcon,
    RouterLink,
    PublicLayout,
    ResendEmail,
    SupportContact,
  ],
  providers: [provideIcons({ lucideCircleAlert, lucideEye, lucideEyeOff, lucideWifiOff })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-public-layout>
      <div class="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-16">
        <div hlmCard size="bare" class="mx-auto w-full max-w-md overflow-hidden">
          <div class="px-5 pt-6 md:px-8 md:pt-8">
            <h1 id="sign-in-heading" class="text-2xl font-semibold tracking-tight">Sign in</h1>
            <p class="mt-2 text-sm text-muted-foreground">
              Pick up where you left off: register for a season, manage your team, or run your
              organization.
            </p>
          </div>
          <form
            novalidate
            aria-labelledby="sign-in-heading"
            class="px-5 pt-5 pb-6 md:px-8 md:pb-8"
            (submit)="submit($event)"
          >
            @if (formAlert(); as alert) {
              <div
                #alert
                hlmAlert
                variant="destructive"
                role="alert"
                id="form-error"
                tabindex="-1"
                class="mb-5"
              >
                <ng-icon
                  [name]="alert === 'offline' ? 'lucideWifiOff' : 'lucideCircleAlert'"
                  aria-hidden="true"
                />
                @if (alert === 'offline') {
                  <div hlmAlertTitle>{{ offlineTitle() }}</div>
                  <div hlmAlertDescription>{{ messages.offlineDescription }}</div>
                } @else if ('google' in alert) {
                  @switch (alert.google) {
                    @case ('no-account') {
                      <div hlmAlertTitle>{{ messages.googleNoAccountTitle }}</div>
                      <div hlmAlertDescription>
                        <p>
                          <a
                            routerLink="/sign-up"
                            [queryParams]="{ returnTo: signUpReturnTo }"
                            [replaceUrl]="true"
                            class="font-medium"
                            >{{ messages.googleNoAccountLink }}</a>.
                        </p>
                      </div>
                    }
                    @case ('password-account') {
                      <div hlmAlertTitle>{{ messages.googlePasswordAccountTitle }}</div>
                      <div hlmAlertDescription>
                        {{ messages.googlePasswordAccountDescription }}
                      </div>
                    }
                    @case ('google-email-not-verified') {
                      <div hlmAlertTitle>{{ messages.googleEmailNotVerifiedTitle }}</div>
                      <div hlmAlertDescription>
                        <p>
                          {{ messages.googleEmailNotVerifiedLead }}
                          <a
                            routerLink="/sign-up"
                            [queryParams]="{ returnTo: signUpReturnTo }"
                            [replaceUrl]="true"
                            class="font-medium"
                            >{{ messages.googleEmailNotVerifiedLink }}</a>.
                        </p>
                      </div>
                    }
                    @default {
                      <div hlmAlertTitle>{{ messages.googleFailedTitle }}</div>
                      <div hlmAlertDescription>{{ messages.googleFailedDescription }}</div>
                    }
                  }
                } @else if ('unverified' in alert) {
                  <div hlmAlertTitle>{{ messages.unverifiedTitle }}</div>
                  <div hlmAlertDescription>
                    <p>{{ messages.unverifiedDescription(alert.unverified) }}</p>
                  </div>
                } @else if (resetText(); as reset) {
                  <div hlmAlertTitle>{{ alert.title }}</div>
                  <div hlmAlertDescription>
                    <p>
                      {{ reset.description }}&ngsp;<a
                        routerLink="/forgot-password"
                        [queryParams]="{ returnTo: signUpReturnTo }"
                        [state]="forgotState()"
                        class="font-medium"
                        >{{ messages.resetLink }}</a
                      >&ngsp;{{ reset.tail }}
                    </p>
                  </div>
                } @else {
                  <div hlmAlertTitle>{{ alert.title }}</div>
                  <div hlmAlertDescription>{{ alert.description }}</div>
                }
              </div>
              @if (unverifiedEmail(); as unverified) {
                <div class="-mt-2 mb-5">
                  <app-resend-email [email]="unverified" [callbackURL]="callbackURL" />
                  <app-support-contact class="mt-3" />
                </div>
              }
            }
            <div hlmFieldGroup>
              <div
                hlmField
                [attr.data-matches-spartan-invalid]="errors.email() ? 'true' : null"
                [attr.data-invalid]="errors.email() ? 'true' : null"
              >
                <label hlmFieldLabel for="email">Email</label>
                <input
                  hlmInput
                  #email
                  id="email"
                  type="email"
                  autocomplete="email"
                  spellcheck="false"
                  autocapitalize="none"
                  [formField]="fields.email"
                  (blur)="left('email')"
                  [attr.aria-describedby]="describedBy('email')"
                  [attr.aria-invalid]="errors.email() ? 'true' : null"
                  [attr.data-invalid]="errors.email() ? 'true' : null"
                  [attr.data-matches-spartan-invalid]="errors.email() ? 'true' : null"
                />
                @if (errors.email(); as error) {
                  <div hlmFieldError id="email-error">
                    <ng-icon
                      name="lucideCircleAlert"
                      class="mt-0.5 shrink-0 text-base"
                      aria-hidden="true"
                    />
                    <span>{{ error }}</span>
                  </div>
                }
              </div>
              <div
                hlmField
                [attr.data-matches-spartan-invalid]="errors.password() ? 'true' : null"
                [attr.data-invalid]="errors.password() ? 'true' : null"
              >
                <label hlmFieldLabel for="password">Password</label>
                <div class="flex items-center gap-2">
                  <!-- No maxlength: a long paste is never cut silently (WCAG 3.3.8). -->
                  <input
                    hlmInput
                    #password
                    id="password"
                    autocomplete="current-password"
                    spellcheck="false"
                    autocapitalize="none"
                    [type]="showPassword() ? 'text' : 'password'"
                    [formField]="fields.password"
                    (blur)="left('password')"
                    [attr.aria-describedby]="describedBy('password')"
                    [attr.aria-invalid]="errors.password() ? 'true' : null"
                    [attr.data-invalid]="errors.password() ? 'true' : null"
                    [attr.data-matches-spartan-invalid]="errors.password() ? 'true' : null"
                    class="flex-1"
                  />
                  <!-- The space after the sr-only span (&ngsp;) is kept on purpose: Chrome lays it out as a flex item, so the button gets the approved mockup's width. -->
                  <button
                    type="button"
                    data-slot="button"
                    aria-controls="password"
                    class="data-[matches-spartan-invalid=true]:ring-destructive/20 dark:data-[matches-spartan-invalid=true]:ring-destructive/40 data-[matches-spartan-invalid=true]:border-destructive dark:data-[matches-spartan-invalid=true]:border-destructive/50 rounded-lg border border-transparent bg-clip-padding text-sm font-medium active:not-aria-[haspopup]:translate-y-px data-[matches-spartan-invalid=true]:ring-3 [&_ng-icon:not([class*='text-'])]:text-[length:--spacing(4)] group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_ng-icon]:pointer-events-none [&_ng-icon]:shrink-0 border-border bg-background hover:bg-muted hover:text-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50 aria-expanded:bg-muted aria-expanded:text-foreground h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pe-3 has-data-[icon=inline-start]:ps-3"
                    (click)="showPassword.set(!showPassword())"
                  >
                    @if (showPassword()) {
                      <ng-icon
                        name="lucideEyeOff"
                        data-icon="inline-start"
                        aria-hidden="true"
                      />Hide<span class="sr-only"> password</span>&ngsp;
                    } @else {
                      <ng-icon
                        name="lucideEye"
                        data-icon="inline-start"
                        aria-hidden="true"
                      />Show<span class="sr-only"> password</span>&ngsp;
                    }
                  </button>
                </div>
                @if (errors.password(); as error) {
                  <div hlmFieldError id="password-error">
                    <ng-icon
                      name="lucideCircleAlert"
                      class="mt-0.5 shrink-0 text-base"
                      aria-hidden="true"
                    />
                    <span>{{ error }}</span>
                  </div>
                }
                <p role="status" class="sr-only">
                  {{ showPassword() ? 'Your password is shown.' : '' }}
                </p>
              </div>
            </div>
            @if (forgotLinkSpaceKept()) {
              <!-- Sized for the link while the email status loads, so the submit button does not shift. -->
              <p class="mt-3 flex min-h-5 text-sm pointer-coarse:min-h-11">
                @if (sendingOn()) {
                  <a
                    id="forgot-password-link"
                    routerLink="/forgot-password"
                    [queryParams]="{ returnTo: signUpReturnTo }"
                    [state]="forgotState()"
                    class="inline-flex items-center rounded-sm font-medium text-primary underline underline-offset-4 pointer-coarse:min-h-11"
                    >{{ messages.forgotPassword }}</a
                  >
                }
              </p>
            }
            <button
              type="submit"
              appMousePressKeepsFocus
              data-slot="button"
              class="data-[matches-spartan-invalid=true]:ring-destructive/20 dark:data-[matches-spartan-invalid=true]:ring-destructive/40 data-[matches-spartan-invalid=true]:border-destructive dark:data-[matches-spartan-invalid=true]:border-destructive/50 rounded-lg border border-transparent bg-clip-padding text-sm font-medium active:not-aria-[haspopup]:translate-y-px data-[matches-spartan-invalid=true]:ring-3 [&_ng-icon:not([class*='text-'])]:text-[length:--spacing(4)] group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_ng-icon]:pointer-events-none [&_ng-icon]:shrink-0 bg-primary text-primary-foreground [a]:hover:bg-primary/90 h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pe-3 has-data-[icon=inline-start]:ps-3 mt-6 w-full"
              [class.opacity-50]="!online() && !submitting()"
              [attr.aria-disabled]="submitting() || !online() ? 'true' : null"
            >
              @if (submitting()) {
                <hlm-spinner data-icon="inline-start" />Signing in…
              } @else {
                Sign in
              }
            </button>
            <p role="status" class="sr-only">{{ submitting() ? 'Signing in.' : '' }}</p>
            <app-continue-with-google
              [pending]="googlePending()"
              [dimmed]="!online() || submitting()"
              (pressed)="continueWithGoogle()"
            />
          </form>
          <p class="border-t border-border bg-muted/50 px-5 py-4 text-center text-sm md:px-8">
            New to Omni League?
            <a
              routerLink="/sign-up"
              [queryParams]="{ returnTo: signUpReturnTo }"
              [replaceUrl]="true"
              class="font-medium text-primary underline underline-offset-4"
              >Create an account</a
            >
          </p>
        </div>
      </div>
    </app-public-layout>
  `,
})
export class SignInPage {
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;
  private readonly returnTo = this.query.get('returnTo');
  private readonly continueToReturnTo = injectContinueToReturnTo();
  private readonly google = inject(GoogleSignInStatus);

  protected readonly signUpReturnTo = returnToOrApp(this.returnTo);
  protected readonly callbackURL = verificationCallbackUrl(this.returnTo);

  private readonly model = signal<SignInModel>({
    email: emailFromState(inject(Router).currentNavigation()?.extras.state),
    password: '',
  });
  protected readonly fields = form(this.model, (path) => {
    required(path.email, { message: MESSAGES.emailEmpty });
    validate(path.email, ({ value }) => {
      const email = value().trim();
      if (email === '') return { kind: 'blank', message: MESSAGES.emailEmpty };
      return EMAIL_SHAPE.test(email)
        ? undefined
        : { kind: 'email', message: MESSAGES.emailMalformed };
    });
    // No length check: older passwords are not re-checked against today's policy.
    required(path.password, { message: MESSAGES.passwordEmpty });
  });

  protected readonly messages = MESSAGES;
  private readonly sendingStatus = inject(SendingStatus);
  protected readonly sendingOn = computed(() => this.sendingStatus.status()?.enabled === true);
  protected readonly forgotLinkSpaceKept = computed(
    () => this.sendingStatus.status()?.enabled !== false,
  );
  /** The address goes in navigation state, so it never reaches a URL. */
  protected readonly forgotState = computed(() => ({ email: this.model().email.trim() }));
  protected readonly online = injectOnline();
  protected readonly offlineTitle = injectOfflineTitle();
  protected readonly showPassword = signal(false);
  protected readonly submitting = signal(false);
  protected readonly googlePending = signal(false);
  protected readonly formAlert = signal<FormAlert | null>(googleAlert(this.query.get('error')));
  protected readonly unverifiedEmail = computed(() => {
    const alert = this.formAlert();
    return typeof alert === 'object' && alert !== null && 'unverified' in alert
      ? alert.unverified
      : null;
  });
  protected readonly resetText = computed(() => {
    const alert = this.formAlert();
    if (!this.sendingOn() || typeof alert !== 'object' || alert === null || !('reset' in alert)) {
      return null;
    }
    return alert.reset;
  });

  private readonly clientErrors: Record<FieldName, Signal<string | null>> = {
    email: computed(() => this.fields.email().errors()[0]?.message ?? null),
    password: computed(() => this.fields.password().errors()[0]?.message ?? null),
  };

  private readonly shown: Record<FieldName, ShownUntilValid> = {
    email: this.shownUntilValid('email'),
    password: this.shownUntilValid('password'),
  };

  private readonly serverEmailError = linkedSignal<string, string | null>({
    source: () => this.model().email,
    computation: () => null,
  });

  protected readonly errors: Record<FieldName, Signal<string | null>> = {
    email: computed(() =>
      this.shown.email.shown() ? this.clientErrors.email() : this.serverEmailError(),
    ),
    password: computed(() => (this.shown.password.shown() ? this.clientErrors.password() : null)),
  };

  private readonly emailInput = viewChild.required<ElementRef<HTMLInputElement>>('email');
  private readonly passwordInput = viewChild.required<ElementRef<HTMLInputElement>>('password');
  private readonly alert = viewChild<ElementRef<HTMLElement>>('alert');

  protected describedBy(field: FieldName): string | null {
    return this.errors[field]() ? `${field}-error` : null;
  }

  protected left(field: FieldName): void {
    this.shown[field].left();
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.submitting() || this.googlePending()) return;
    this.formAlert.set(null);
    this.showPassword.set(false);

    let firstInvalid: FieldName | null = null;
    for (const field of FIELDS) {
      this.shown[field].submitted();
      if (this.clientErrors[field]() !== null) firstInvalid ??= field;
    }
    if (firstInvalid) {
      this.focusAfterRender(firstInvalid);
      return;
    }

    if (!this.online()) {
      this.formAlert.set('offline');
      this.focusAfterRender('alert');
      return;
    }

    const { email, password } = this.model();
    this.submitting.set(true);
    const result = await this.auth.authenticate(requestSignIn, { email: email.trim(), password });
    this.submitting.set(false);
    if (this.continueToReturnTo.underway()) return;
    if (result.ok) {
      await this.continueToReturnTo.go();
      return;
    }
    this.showFailure(result);
  }

  protected async continueWithGoogle(): Promise<void> {
    if (this.submitting() || this.googlePending()) return;
    this.formAlert.set(null);
    if (!this.online()) {
      this.formAlert.set('offline');
      this.focusAfterRender('alert');
      return;
    }
    this.googlePending.set(true);
    const result = await this.auth.continueWithGoogle(requestGoogleSignIn, {
      ...googleCallbackUrls(this.returnTo),
      signUp: false,
    });
    this.googlePending.set(false);
    if (result.ok) return;
    this.formAlert.set(
      result.error === 'rate-limited'
        ? { title: MESSAGES.rateLimitedTitle, description: MESSAGES.rateLimitedDescription }
        : { google: 'failed' },
    );
    this.focusAfterRender('alert');
  }

  private showFailure(result: Exclude<SignInResult, { ok: true }>): void {
    switch (result.error) {
      case 'invalid-email':
        this.serverEmailError.set(MESSAGES.emailMalformed);
        this.focusAfterRender('email');
        return;
      case 'unverified':
        this.formAlert.set({ unverified: this.model().email.trim() });
        break;
      case 'incorrect':
        // Shown on every such answer, so it says nothing about whether the address has an account.
        this.formAlert.set({
          title: MESSAGES.incorrectTitle,
          description:
            this.google.enabled() === true
              ? `${MESSAGES.incorrectDescription} ${MESSAGES.googleHint}`
              : MESSAGES.incorrectDescription,
        });
        break;
      case 'throttled':
      case 'locked':
        this.formAlert.set(resetAlert(result));
        break;
      case 'rate-limited':
        this.formAlert.set(throttleAlert(result));
        break;
      case 'unexpected':
        this.formAlert.set({
          title: MESSAGES.unexpectedTitle,
          description: MESSAGES.unexpectedDescription,
        });
        break;
    }
    this.focusAfterRender('alert');
  }

  private focusAfterRender(target: FieldName | 'alert'): void {
    afterNextRender(
      () => {
        if (target === 'alert') this.alert()?.nativeElement.focus();
        else if (target === 'email') this.emailInput().nativeElement.focus();
        else this.passwordInput().nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  private shownUntilValid(field: FieldName): ShownUntilValid {
    return new ShownUntilValid(
      () => this.clientErrors[field]() !== null,
      () => this.fields[field]().dirty(),
    );
  }
}
