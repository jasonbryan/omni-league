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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCircleAlert,
  lucideCircleCheck,
  lucideClock,
  lucideKeyRound,
  lucideLink2Off,
  lucideMailX,
} from '@ng-icons/lucide';
import { HomeShape } from '../account/home-shape';
import { AuthService } from '../core/auth/auth.service';
import { EmailVerificationRequests } from '../core/auth/email-verification-requests';
import { requestSignIn, type SignInResult } from '../core/auth/password-auth';
import { AFTER_AUTH_DEFAULT, returnToOrApp, verificationCallbackUrl } from '../core/auth/return-to';
import { SendingStatus } from '../core/auth/sending-status';
import { api, injectOnline, injectQuery, skipToken } from '../core/data/convex';
import { ACCEPT_INVITE_PATH, JOIN_TEAM_PATH } from '../invites/capture-invite-token';
import { InviteOfflineAlert } from '../invites/invite-offline-alert';
import { InviteTokenStore, TeamInviteTokenStore } from '../invites/invite-token-store';
import { PageLoadStatus } from '../public-layout/page-load-status';
import { injectPageLoadWait } from '../public-layout/page-load-wait';
import { PublicLayout } from '../public-layout/public-layout';
import { ServerErrorView } from '../server-error/server-error-view';
import { throttleAlert, type AlertText } from '../sign-in/sign-in-messages';
import { HlmAlertImports } from '../ui/alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../ui/button/button-classes';
import { HlmCard } from '../ui/card';
import { HlmFieldImports } from '../ui/field';
import { HlmInputImports } from '../ui/input';
import { HlmSkeleton } from '../ui/skeleton';
import { HlmSpinner } from '../ui/spinner';
import { VERIFY_EMAIL_PATH } from './capture-verification-token';
import { ResendEmail } from './resend-email';
import { SupportContact } from './support-contact';
import { isPastExpiry, readVerificationClaims } from './verification-token';
import { VerificationTokenStore } from './verification-token-store';

export const VERIFY_MESSAGES = {
  formTitle: 'Finish verifying your email',
  formLead: (email: string) => `Enter the password for ${email} to verify it and sign in.`,
  otherAccount: (other: string, email: string) =>
    `You're signed in as ${other}. Continuing signs you in as ${email} instead.`,
  passwordEmpty: 'Enter your password.',
  incorrect: "That password doesn't match this account.",
  offline: 'Connect and try again.',
  unexpected: 'Something went wrong. Try again.',
  unavailable: 'Email verification is not available on this site.',
  expiredTitle: 'This link has expired',
  expiredLead: 'Links work for 1 hour.',
  invalidTitle: "This link can't be used",
  invalidLead: "Sign up again, or sign in if you've already verified your email.",
  verifiedSignInTitle: 'Your email is verified',
  verifiedSignInLead: 'Sign in to continue.',
  inviteElsewhereTitle: 'Email verified',
  inviteElsewhereLead:
    'To accept your invite, go back to the tab where you signed up, or open your invite link again.',
} as const;

type Outcome = 'expired' | 'invalid' | 'verifiedSignInFailed' | 'inviteElsewhere';

type View = 'checking' | 'loadFailed' | 'unavailable' | 'leaving' | 'form' | Outcome;

type FormAlert = 'offline' | 'unexpected' | AlertText;

/**
 * Opening the link alone never verifies an account or changes who is signed in: the token goes to the server only after the account's
 * password, entered here, gets `EMAIL_NOT_VERIFIED`. The session then comes from a second sign-in, never from the token.
 */
@Component({
  selector: 'app-verify-email-page',
  imports: [
    HlmAlertImports,
    HlmCard,
    HlmFieldImports,
    HlmInputImports,
    HlmSkeleton,
    HlmSpinner,
    InviteOfflineAlert,
    NgIcon,
    PageLoadStatus,
    PublicLayout,
    ResendEmail,
    RouterLink,
    ServerErrorView,
    SupportContact,
  ],
  providers: [
    provideIcons({
      lucideCircleAlert,
      lucideCircleCheck,
      lucideClock,
      lucideKeyRound,
      lucideLink2Off,
      lucideMailX,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-public-layout>
      @if (view() === 'loadFailed') {
        <app-server-error-view [retryHref]="retryHref" />
      } @else {
        <div class="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-16">
          @switch (view()) {
            @case ('form') {
              <div hlmCard size="bare" class="mx-auto w-full max-w-md overflow-hidden">
                <div class="px-5 pt-6 md:px-8 md:pt-8">
                  <span
                    class="flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground"
                  >
                    <ng-icon name="lucideKeyRound" class="text-xl" aria-hidden="true" />
                  </span>
                  <h1 id="verify-heading" class="mt-4 text-2xl font-semibold tracking-tight">
                    {{ messages.formTitle }}
                  </h1>
                  <p class="mt-2 text-sm text-muted-foreground">{{ formLead() }}</p>
                  @if (otherAccount(); as other) {
                    <p data-testid="other-account" class="mt-2 text-sm text-muted-foreground">
                      {{ other }}
                    </p>
                  }
                </div>
                <form
                  novalidate
                  aria-labelledby="verify-heading"
                  class="px-5 pt-5 pb-6 md:px-8 md:pb-8"
                  (submit)="submit($event)"
                >
                  @if (formAlert(); as shown) {
                    @if (shown === 'offline') {
                      <app-invite-offline-alert
                        #offline
                        [description]="messages.offline"
                        class="mb-3"
                      />
                    } @else {
                      <div
                        #alert
                        hlmAlert
                        variant="destructive"
                        role="alert"
                        id="form-error"
                        tabindex="-1"
                        class="mb-3 outline-offset-2 focus:outline-2 focus:outline-ring"
                      >
                        <ng-icon name="lucideCircleAlert" aria-hidden="true" />
                        @if (shown === 'unexpected') {
                          <div hlmAlertTitle>{{ messages.unexpected }}</div>
                        } @else {
                          <div hlmAlertTitle>{{ shown.title }}</div>
                          <div hlmAlertDescription>{{ shown.description }}</div>
                        }
                      </div>
                    }
                    @if (shown === 'offline' || shown === 'unexpected') {
                      <button
                        type="submit"
                        data-slot="button"
                        [class]="outlineButton + ' mb-5 w-full'"
                      >
                        Try again
                      </button>
                    }
                  }
                  <div hlmFieldGroup>
                    <div hlmField>
                      <label hlmFieldLabel for="email">Email</label>
                      <input
                        hlmInput
                        id="email"
                        type="email"
                        autocomplete="username"
                        readonly
                        [value]="claims()?.email ?? ''"
                      />
                    </div>
                    <div
                      hlmField
                      [attr.data-matches-spartan-invalid]="passwordError() ? 'true' : null"
                      [attr.data-invalid]="passwordError() ? 'true' : null"
                    >
                      <label hlmFieldLabel for="password">Password</label>
                      <!-- No maxlength: a long paste is never cut silently (WCAG 3.3.8). -->
                      <input
                        hlmInput
                        #passwordField
                        id="password"
                        type="password"
                        autocomplete="current-password"
                        spellcheck="false"
                        autocapitalize="none"
                        [value]="password()"
                        (input)="typed($event)"
                        (blur)="passwordLeft.set(true)"
                        [attr.aria-describedby]="passwordError() ? 'password-error' : null"
                        [attr.aria-invalid]="passwordError() ? 'true' : null"
                        [attr.data-invalid]="passwordError() ? 'true' : null"
                        [attr.data-matches-spartan-invalid]="passwordError() ? 'true' : null"
                      />
                      @if (passwordError(); as error) {
                        <div hlmFieldError id="password-error">
                          <ng-icon
                            name="lucideCircleAlert"
                            class="mt-0.5 shrink-0 text-base"
                            aria-hidden="true"
                          />
                          <span>{{ error }}</span>
                        </div>
                      }
                    </div>
                  </div>
                  <button
                    type="submit"
                    data-slot="button"
                    [class]="primaryButton + ' mt-6 w-full'"
                    [class.opacity-50]="!online() && !verifying()"
                    [attr.aria-disabled]="verifying() || !online() ? 'true' : null"
                  >
                    @if (verifying()) {
                      <hlm-spinner data-icon="inline-start" />Verifying…
                    } @else {
                      Verify and sign in
                    }
                  </button>
                  <p role="status" class="sr-only">
                    {{ verifying() ? 'Verifying your email.' : '' }}
                  </p>
                </form>
              </div>
            }
            @case ('unavailable') {
              <div
                hlmCard
                size="bare"
                class="mx-auto flex max-w-lg flex-col items-center px-6 py-10 text-center md:py-12"
              >
                <span
                  class="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground"
                >
                  <ng-icon name="lucideMailX" class="text-2xl" aria-hidden="true" />
                </span>
                <h1
                  class="mt-6 rounded-md text-2xl font-semibold tracking-tight text-balance md:text-3xl focus:outline-2 focus:outline-offset-2 focus:outline-ring"
                >
                  {{ messages.unavailable }}
                </h1>
                <a routerLink="/sign-in" data-slot="button" [class]="primaryButton + ' mt-8'"
                  >Sign in</a
                >
              </div>
            }
            @case ('expired') {
              <div
                hlmCard
                size="bare"
                class="mx-auto flex max-w-lg flex-col items-center px-6 py-10 text-center md:py-12"
              >
                <span
                  class="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground"
                >
                  <ng-icon name="lucideClock" class="text-2xl" aria-hidden="true" />
                </span>
                <h1
                  #heading
                  tabindex="-1"
                  class="mt-6 rounded-md text-2xl font-semibold tracking-tight text-balance md:text-3xl focus:outline-2 focus:outline-offset-2 focus:outline-ring"
                >
                  {{ messages.expiredTitle }}
                </h1>
                <p class="mt-3 text-balance text-muted-foreground">{{ messages.expiredLead }}</p>
                @if (claims(); as claims) {
                  <app-resend-email
                    class="mt-8 w-full max-w-xs"
                    label="Send a new link"
                    [email]="claims.email"
                    [callbackURL]="callbackURL"
                  />
                }
                <app-support-contact class="mt-4" />
              </div>
            }
            @case ('invalid') {
              <div
                hlmCard
                size="bare"
                class="mx-auto flex max-w-lg flex-col items-center px-6 py-10 text-center md:py-12"
              >
                <span
                  class="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground"
                >
                  <ng-icon name="lucideLink2Off" class="text-2xl" aria-hidden="true" />
                </span>
                <h1
                  #heading
                  tabindex="-1"
                  class="mt-6 rounded-md text-2xl font-semibold tracking-tight text-balance md:text-3xl focus:outline-2 focus:outline-offset-2 focus:outline-ring"
                >
                  {{ messages.invalidTitle }}
                </h1>
                <p class="mt-3 text-balance text-muted-foreground">{{ messages.invalidLead }}</p>
                <div class="mt-8 flex flex-wrap justify-center gap-2">
                  <a
                    routerLink="/sign-up"
                    [queryParams]="returnToParams"
                    data-slot="button"
                    [class]="primaryButton"
                    >Sign up</a
                  >
                  <a
                    routerLink="/sign-in"
                    [queryParams]="returnToParams"
                    data-slot="button"
                    [class]="outlineButton"
                    >Sign in</a
                  >
                </div>
              </div>
            }
            @case ('verifiedSignInFailed') {
              <div
                hlmCard
                size="bare"
                class="mx-auto flex max-w-lg flex-col items-center px-6 py-10 text-center md:py-12"
              >
                <span
                  class="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground"
                >
                  <ng-icon name="lucideCircleCheck" class="text-2xl" aria-hidden="true" />
                </span>
                <h1
                  #heading
                  tabindex="-1"
                  class="mt-6 rounded-md text-2xl font-semibold tracking-tight text-balance md:text-3xl focus:outline-2 focus:outline-offset-2 focus:outline-ring"
                >
                  {{ messages.verifiedSignInTitle }}
                </h1>
                <p class="mt-3 text-balance text-muted-foreground">
                  {{ messages.verifiedSignInLead }}
                </p>
                <a
                  routerLink="/sign-in"
                  [queryParams]="returnToParams"
                  [state]="{ email: claims()?.email ?? '' }"
                  [replaceUrl]="true"
                  data-slot="button"
                  [class]="primaryButton + ' mt-8'"
                  >Sign in</a
                >
              </div>
            }
            @case ('inviteElsewhere') {
              <div
                hlmCard
                size="bare"
                class="mx-auto flex max-w-lg flex-col items-center px-6 py-10 text-center md:py-12"
              >
                <span
                  class="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground"
                >
                  <ng-icon name="lucideCircleCheck" class="text-2xl" aria-hidden="true" />
                </span>
                <h1
                  #heading
                  tabindex="-1"
                  class="mt-6 rounded-md text-2xl font-semibold tracking-tight text-balance md:text-3xl focus:outline-2 focus:outline-offset-2 focus:outline-ring"
                >
                  {{ messages.inviteElsewhereTitle }}
                </h1>
                <p class="mt-3 text-balance text-muted-foreground">
                  {{ messages.inviteElsewhereLead }}
                </p>
                <a routerLink="/app" data-slot="button" [class]="primaryButton + ' mt-8'"
                  >Go to your home page</a
                >
              </div>
            }
            @default {
              <div
                data-testid="verify-skeleton"
                data-page-loading
                hlmCard
                size="bare"
                class="mx-auto w-full max-w-md overflow-hidden"
              >
                <p role="status" class="sr-only">Checking your link…</p>
                <div aria-hidden="true" class="px-5 pt-6 md:px-8 md:pt-8">
                  <div hlmSkeleton class="size-10 rounded-lg"></div>
                  <div hlmSkeleton class="mt-4 h-8 w-64 max-w-full rounded-md"></div>
                  <div hlmSkeleton class="mt-2 h-5 w-full rounded-md"></div>
                </div>
                <div aria-hidden="true" class="px-5 pt-5 pb-6 md:px-8 md:pb-8">
                  <div hlmSkeleton class="h-5 w-16 rounded-md"></div>
                  <div hlmSkeleton class="mt-2 h-9 w-full rounded-lg"></div>
                  <div hlmSkeleton class="mt-5 h-5 w-20 rounded-md"></div>
                  <div hlmSkeleton class="mt-2 h-9 w-full rounded-lg"></div>
                  <div hlmSkeleton class="mt-6 h-9 w-full rounded-lg"></div>
                </div>
              </div>
            }
          }
        </div>
      }
      <app-page-load-status [stalled]="stalled()" />
    </app-public-layout>
  `,
})
export class VerifyEmailPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly store = inject(VerificationTokenStore);
  private readonly inviteTokens = inject(InviteTokenStore);
  private readonly teamInviteTokens = inject(TeamInviteTokenStore);
  private readonly requests = inject(EmailVerificationRequests);
  private readonly sendingStatus = inject(SendingStatus);
  private readonly homeShape = inject(HomeShape);
  private readonly returnTo = inject(ActivatedRoute).snapshot.queryParamMap.get('returnTo');

  protected readonly messages = VERIFY_MESSAGES;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly destination = returnToOrApp(this.returnTo);
  protected readonly returnToParams = { returnTo: this.destination };
  protected readonly callbackURL = verificationCallbackUrl(this.returnTo);
  protected readonly retryHref =
    this.returnTo === null
      ? VERIFY_EMAIL_PATH
      : `${VERIFY_EMAIL_PATH}?returnTo=${encodeURIComponent(this.returnTo)}`;

  private readonly token = linkedSignal({
    source: this.store.captured,
    computation: () => this.store.read(),
  });
  protected readonly claims = computed(() => {
    const token = this.token();
    return token === null ? null : readVerificationClaims(token);
  });

  // Asked only once Convex has accepted the token, so the first answer is the caller's own row.
  private readonly me = injectQuery(api.users.me, () =>
    this.auth.convexAuthenticated() ? {} : skipToken,
  );

  protected readonly online = injectOnline();
  private readonly sessionKnown = signal(false);
  private readonly outcome = linkedSignal<string | null, Outcome | null>({
    source: this.token,
    computation: () => null,
  });
  private readonly leaving = signal(false);
  protected readonly verifying = signal(false);
  protected readonly formAlert = signal<FormAlert | null>(null);
  protected readonly password = signal('');
  protected readonly passwordLeft = signal(false);
  private readonly submitted = signal(false);
  private readonly passwordRefusal = linkedSignal<string, string | null>({
    source: this.password,
    computation: () => null,
  });

  protected readonly passwordError = computed(() => {
    const empty = this.password() === '';
    if (empty && (this.passwordLeft() || this.submitted())) return VERIFY_MESSAGES.passwordEmpty;
    return this.passwordRefusal();
  });

  private readonly signedInEmail = computed(() => this.me.value()?.email?.toLowerCase() ?? null);

  private readonly phase = computed<Exclude<View, 'loadFailed'>>(() => {
    const outcome = this.outcome();
    if (outcome !== null) return outcome;
    if (this.leaving()) return 'leaving';
    const status = this.sendingStatus.status();
    if (status === undefined) return 'checking';
    if (!status.enabled) return 'unavailable';
    const claims = this.claims();
    if (claims === null) return 'invalid';
    if (this.verifying() || this.formAlert() !== null) return 'form';
    if (!this.sessionKnown()) return 'checking';
    if (this.auth.signedIn()) {
      if (!this.auth.convexAuthenticated() || this.me.value() === undefined) return 'checking';
      if (this.signedInEmail() === claims.email.toLowerCase()) return 'leaving';
    }
    if (isPastExpiry(claims, Date.now())) return 'expired';
    return 'form';
  });

  private readonly waits = computed(
    () => this.phase() === 'checking' || this.phase() === 'leaving',
  );

  // Offline, the offline note already explains the wait, so none runs.
  private readonly waitedOut = injectPageLoadWait(
    () => this.waits() && this.online(),
    () => this.token(),
  );
  protected readonly stalled = computed(() => this.waits() && this.waitedOut());
  protected readonly view = computed<View>(() => (this.stalled() ? 'loadFailed' : this.phase()));

  protected readonly formLead = computed(() =>
    VERIFY_MESSAGES.formLead(this.claims()?.email ?? ''),
  );
  protected readonly otherAccount = computed(() => {
    const other = this.signedInEmail();
    const email = this.claims()?.email;
    if (!this.auth.signedIn() || other === null || email === undefined) return null;
    return other === email.toLowerCase() ? null : VERIFY_MESSAGES.otherAccount(other, email);
  });

  private readonly passwordInput = viewChild<ElementRef<HTMLInputElement>>('passwordField');
  private readonly alert = viewChild<ElementRef<HTMLElement>>('alert');
  private readonly offlineAlert = viewChild<InviteOfflineAlert>('offline');
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  constructor() {
    void this.auth.isSignedIn().then(() => this.sessionKnown.set(true));
    effect(() => {
      if (this.phase() === 'leaving' && !this.verifying()) void this.leave();
    });
  }

  protected typed(event: Event): void {
    this.password.set((event.target as HTMLInputElement).value);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    const token = this.token();
    const claims = this.claims();
    if (this.verifying() || token === null || claims === null) return;
    this.submitted.set(true);
    this.formAlert.set(null);
    if (this.password() === '') {
      this.focusAfterRender('password');
      return;
    }
    if (!this.online()) {
      this.showAlert('offline');
      return;
    }
    this.verifying.set(true);
    try {
      await this.verifyWithPassword(token, claims.email, this.password());
    } finally {
      this.verifying.set(false);
    }
  }

  private async verifyWithPassword(token: string, email: string, password: string) {
    const first = await this.auth.authenticate(requestSignIn, { email, password });
    if (first.ok) {
      this.store.clear();
      await this.leave();
      return;
    }
    if (first.error !== 'unverified') {
      this.showSignInFailure(first);
      return;
    }
    const verified = await this.requests.verify(token);
    if (verified === 'expired' || verified === 'invalid') {
      this.showOutcome(verified);
      return;
    }
    if (verified === 'failed') {
      this.showAlert('unexpected');
      return;
    }
    this.store.clear();
    const second = await this.auth.authenticate(requestSignIn, { email, password });
    if (!second.ok) {
      this.showOutcome('verifiedSignInFailed');
      return;
    }
    // The account was created at sign-up but first signs in here, so its home has nothing yet.
    if (this.destination === AFTER_AUTH_DEFAULT) this.homeShape.record('new');
    await this.leave();
  }

  private showSignInFailure(result: Exclude<SignInResult, { ok: true }>): void {
    if (result.error === 'incorrect') {
      this.passwordRefusal.set(VERIFY_MESSAGES.incorrect);
      this.focusAfterRender('password');
      return;
    }
    if (result.error === 'invalid-email') {
      this.showOutcome('invalid');
      return;
    }
    this.showAlert(throttleAlert(result) ?? 'unexpected');
  }

  /** An invite page needs its token in this tab; without one, landing there would show an unusable invite. */
  private async leave(): Promise<void> {
    if (this.leaving()) return;
    if (this.invitePageWithoutToken()) {
      this.showOutcome('inviteElsewhere');
      return;
    }
    this.leaving.set(true);
    // The router's navigation error handler reports a failure, and the page-load wait then offers Try again.
    await this.router.navigateByUrl(this.destination, { replaceUrl: true }).catch(() => false);
  }

  private invitePageWithoutToken(): boolean {
    const path = this.destination.split(/[?#]/, 1)[0];
    if (path === ACCEPT_INVITE_PATH) return this.inviteTokens.read() === null;
    if (path === JOIN_TEAM_PATH) return this.teamInviteTokens.read() === null;
    return false;
  }

  private showOutcome(outcome: Outcome): void {
    this.outcome.set(outcome);
    this.focusAfterRender('heading');
  }

  private showAlert(alert: FormAlert): void {
    this.formAlert.set(alert);
    this.focusAfterRender('alert');
  }

  private focusAfterRender(target: 'password' | 'alert' | 'heading'): void {
    afterNextRender(
      () => {
        if (target === 'password') this.passwordInput()?.nativeElement.focus();
        else if (target === 'heading') this.heading()?.nativeElement.focus();
        else if (this.formAlert() === 'offline') this.offlineAlert()?.focus();
        else this.alert()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
