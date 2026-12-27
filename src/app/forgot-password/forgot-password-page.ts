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
} from '@angular/core';
import { FormField, form, validate } from '@angular/forms/signals';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCircleAlert,
  lucideKeyRound,
  lucideMailCheck,
  lucideMailX,
  lucideWifiOff,
} from '@ng-icons/lucide';
import { EMAIL_SHAPE } from '../core/auth/email-shape';
import {
  PasswordResetRequests,
  type ResetRequestResult,
} from '../core/auth/password-reset-requests';
import { returnToOrApp, verificationCallbackUrl } from '../core/auth/return-to';
import { SendingStatus } from '../core/auth/sending-status';
import { injectOfflineTitle, injectOnline } from '../core/data/convex';
import { MousePressKeepsFocus } from '../core/forms/mouse-press-keeps-focus';
import { ShownUntilValid } from '../core/forms/shown-errors';
import { injectNowAtDeadlines } from '../core/now-at-deadlines';
import { PageLoadStatus } from '../public-layout/page-load-status';
import { injectPageLoadWait } from '../public-layout/page-load-wait';
import { PublicLayout } from '../public-layout/public-layout';
import { ServerErrorView } from '../server-error/server-error-view';
import { HlmAlertImports } from '../ui/alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../ui/button/button-classes';
import { HlmCard } from '../ui/card';
import { HlmFieldImports } from '../ui/field';
import { HlmInputImports } from '../ui/input';
import { HlmSkeleton } from '../ui/skeleton';
import { HlmSpinner } from '../ui/spinner';
import { SupportContact } from '../verify-email/support-contact';

export const FORGOT_PASSWORD_PATH = '/forgot-password';

/** The server sends one address at most one auth email a minute, so the button waits as long. */
export const RESEND_WAIT_MS = 60_000;

export const FORGOT_MESSAGES = {
  title: 'Reset your password',
  lead: "Enter your account's email. We'll send a link to choose a new password.",
  emailEmpty: 'Enter your email address.',
  emailMalformed: 'Enter an email address like name@example.com.',
  submit: 'Send reset link',
  sentTitle: 'Check your email',
  sent: (email: string) =>
    `If an account exists for ${email}, we sent a link to reset its password. It expires in 1 hour. It can take a minute; check spam.`,
  resend: 'Resend link',
  resent: (email: string) => `If an account exists for ${email}, we sent another link.`,
  waiting: 'You can ask for another link a minute after the last one.',
  paused: (until: string) =>
    `Email is paused until ${until}; reset links cannot be sent until then.`,
  rateLimited: 'Too many reset requests from this network. Try again in an hour.',
  unexpectedTitle: 'The reset link could not be sent.',
  unexpectedDescription: 'Check your connection and try again.',
  offlineDescription: "Your email is still here. Try again when you're connected.",
  unavailable: 'Password reset is not available on this site.',
  remembered: 'Remembered your password?',
  backToSignIn: 'Back to sign in',
} as const;

const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

type Failure = 'rate-limited' | 'failed' | 'offline';

type View = 'checking' | 'loadFailed' | 'unavailable' | 'form' | 'sent';

/** The address the sign-in page passes in navigation state, so it never reaches a URL. */
function emailFromState(state: unknown): string {
  if (typeof state !== 'object' || state === null) return '';
  const email: unknown = (state as Record<string, unknown>)['email'];
  return typeof email === 'string' ? email : '';
}

/** Every address gets the same answer, so the page reveals nothing about which accounts exist. */
@Component({
  selector: 'app-forgot-password-page',
  imports: [
    FormField,
    HlmAlertImports,
    HlmCard,
    HlmFieldImports,
    HlmInputImports,
    HlmSkeleton,
    HlmSpinner,
    MousePressKeepsFocus,
    NgIcon,
    PageLoadStatus,
    PublicLayout,
    RouterLink,
    ServerErrorView,
    SupportContact,
  ],
  providers: [
    provideIcons({
      lucideCircleAlert,
      lucideKeyRound,
      lucideMailCheck,
      lucideMailX,
      lucideWifiOff,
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
                  <h1 id="forgot-heading" class="mt-4 text-2xl font-semibold tracking-tight">
                    {{ messages.title }}
                  </h1>
                  <p class="mt-2 text-sm text-muted-foreground">{{ messages.lead }}</p>
                  @if (pausedUntil(); as until) {
                    <p data-testid="reset-paused" class="mt-2 text-sm text-muted-foreground">
                      {{ messages.paused(until) }}
                    </p>
                  }
                </div>
                <form
                  novalidate
                  aria-labelledby="forgot-heading"
                  class="px-5 pt-5 pb-6 md:px-8 md:pb-8"
                  (submit)="submit($event)"
                >
                  @if (failure(); as shown) {
                    <div
                      #alert
                      hlmAlert
                      variant="destructive"
                      role="alert"
                      id="form-error"
                      tabindex="-1"
                      class="mb-5 outline-offset-2 focus:outline-2 focus:outline-ring"
                    >
                      <ng-icon
                        [name]="shown === 'offline' ? 'lucideWifiOff' : 'lucideCircleAlert'"
                        aria-hidden="true"
                      />
                      @if (shown === 'offline') {
                        <div hlmAlertTitle>{{ offlineTitle() }}</div>
                        <div hlmAlertDescription>{{ messages.offlineDescription }}</div>
                      } @else if (shown === 'rate-limited') {
                        <div hlmAlertTitle>{{ messages.rateLimited }}</div>
                      } @else {
                        <div hlmAlertTitle>{{ messages.unexpectedTitle }}</div>
                        <div hlmAlertDescription>{{ messages.unexpectedDescription }}</div>
                      }
                    </div>
                  }
                  <div hlmFieldGroup>
                    <div
                      hlmField
                      [attr.data-matches-spartan-invalid]="emailError() ? 'true' : null"
                      [attr.data-invalid]="emailError() ? 'true' : null"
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
                        (blur)="shown.left()"
                        [attr.aria-describedby]="emailError() ? 'email-error' : null"
                        [attr.aria-invalid]="emailError() ? 'true' : null"
                        [attr.data-invalid]="emailError() ? 'true' : null"
                        [attr.data-matches-spartan-invalid]="emailError() ? 'true' : null"
                      />
                      @if (emailError(); as error) {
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
                  </div>
                  <button
                    type="submit"
                    appMousePressKeepsFocus
                    data-slot="button"
                    [class]="primaryButton + ' mt-6 w-full'"
                    [class.opacity-50]="!online() && !sending()"
                    [attr.aria-disabled]="sending() || !online() ? 'true' : null"
                  >
                    @if (sending()) {
                      <hlm-spinner data-icon="inline-start" />Sending…
                    } @else {
                      {{ messages.submit }}
                    }
                  </button>
                  <p role="status" class="sr-only">{{ sending() ? 'Sending.' : '' }}</p>
                </form>
                <p class="border-t border-border bg-muted/50 px-5 py-4 text-center text-sm md:px-8">
                  {{ messages.remembered }}
                  <a
                    routerLink="/sign-in"
                    [queryParams]="returnToParams"
                    [state]="signInState()"
                    class="font-medium text-primary underline underline-offset-4"
                    >Sign in</a
                  >
                </p>
              </div>
            }
            @case ('sent') {
              <div hlmCard size="bare" class="mx-auto w-full max-w-md overflow-hidden">
                <div class="px-5 pt-6 pb-6 md:px-8 md:pt-8 md:pb-8">
                  <span
                    class="flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground"
                  >
                    <ng-icon name="lucideMailCheck" class="text-xl" aria-hidden="true" />
                  </span>
                  <h1
                    #heading
                    tabindex="-1"
                    class="mt-4 rounded-md text-2xl font-semibold tracking-tight focus:outline-2 focus:outline-offset-2 focus:outline-ring"
                  >
                    {{ messages.sentTitle }}
                  </h1>
                  <p data-testid="reset-sent" class="mt-2 text-sm text-muted-foreground">
                    {{ messages.sent(sentTo()) }}
                  </p>
                  @if (pausedUntil(); as until) {
                    <p data-testid="reset-paused" class="mt-2 text-sm text-muted-foreground">
                      {{ messages.paused(until) }}
                    </p>
                  }
                  <div class="mt-5">
                    @if (failure(); as shown) {
                      <div
                        #alert
                        hlmAlert
                        variant="destructive"
                        role="alert"
                        tabindex="-1"
                        class="mb-3 outline-offset-2 focus:outline-2 focus:outline-ring"
                      >
                        <ng-icon
                          [name]="shown === 'offline' ? 'lucideWifiOff' : 'lucideCircleAlert'"
                          aria-hidden="true"
                        />
                        @if (shown === 'offline') {
                          <div hlmAlertTitle>{{ offlineTitle() }}</div>
                        } @else if (shown === 'rate-limited') {
                          <div hlmAlertTitle>{{ messages.rateLimited }}</div>
                        } @else {
                          <div hlmAlertTitle>{{ messages.unexpectedTitle }}</div>
                          <div hlmAlertDescription>{{ messages.unexpectedDescription }}</div>
                        }
                      </div>
                    }
                    <button
                      type="button"
                      data-slot="button"
                      [class]="outlineButton + ' w-full'"
                      [class.opacity-50]="resendBlocked() && !sending()"
                      [attr.aria-disabled]="resendBlocked() ? 'true' : null"
                      [attr.aria-describedby]="waiting() && !pausedUntil() ? 'resend-hint' : null"
                      (click)="resend()"
                    >
                      @if (sending()) {
                        <hlm-spinner data-icon="inline-start" />Sending…
                      } @else {
                        {{ messages.resend }}
                      }
                    </button>
                    @if (waiting() && !pausedUntil()) {
                      <p
                        id="resend-hint"
                        data-testid="resend-hint"
                        class="mt-2 text-sm text-muted-foreground"
                      >
                        {{ messages.waiting }}
                      </p>
                    }
                    <p data-testid="resend-status" role="status" class="mt-2 text-sm empty:hidden">
                      {{ resentMessage() }}
                    </p>
                  </div>
                  <app-support-contact class="mt-4" />
                </div>
                <p class="border-t border-border bg-muted/50 px-5 py-4 text-center text-sm md:px-8">
                  <a
                    routerLink="/sign-in"
                    [queryParams]="returnToParams"
                    [state]="signInState()"
                    class="font-medium text-primary underline underline-offset-4"
                    >{{ messages.backToSignIn }}</a
                  >
                </p>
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
                  #heading
                  tabindex="-1"
                  class="mt-6 rounded-md text-2xl font-semibold tracking-tight text-balance md:text-3xl focus:outline-2 focus:outline-offset-2 focus:outline-ring"
                >
                  {{ messages.unavailable }}
                </h1>
                <a
                  routerLink="/sign-in"
                  [queryParams]="returnToParams"
                  data-slot="button"
                  [class]="primaryButton + ' mt-8'"
                  >Sign in</a
                >
              </div>
            }
            @default {
              <div
                data-testid="forgot-skeleton"
                data-page-loading
                hlmCard
                size="bare"
                class="mx-auto w-full max-w-md overflow-hidden"
              >
                <p role="status" class="sr-only">Loading…</p>
                <div aria-hidden="true" class="px-5 pt-6 md:px-8 md:pt-8">
                  <div hlmSkeleton class="size-10 rounded-lg"></div>
                  <div hlmSkeleton class="mt-4 h-8 w-64 max-w-full rounded-md"></div>
                  <div hlmSkeleton class="mt-2 h-5 w-full rounded-md"></div>
                </div>
                <div aria-hidden="true" class="px-5 pt-5 pb-6 md:px-8 md:pb-8">
                  <div hlmSkeleton class="h-5 w-16 rounded-md"></div>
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
export class ForgotPasswordPage {
  private readonly requests = inject(PasswordResetRequests);
  private readonly sendingStatus = inject(SendingStatus);
  private readonly injector = inject(Injector);
  private readonly returnTo = inject(ActivatedRoute).snapshot.queryParamMap.get('returnTo');

  protected readonly messages = FORGOT_MESSAGES;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly returnToParams = { returnTo: returnToOrApp(this.returnTo) };
  private readonly redirectTo = verificationCallbackUrl(this.returnTo);
  protected readonly retryHref =
    this.returnTo === null
      ? FORGOT_PASSWORD_PATH
      : `${FORGOT_PASSWORD_PATH}?returnTo=${encodeURIComponent(this.returnTo)}`;

  private readonly model = signal({
    email: emailFromState(inject(Router).currentNavigation()?.extras.state),
  });
  protected readonly fields = form(this.model, (path) => {
    validate(path.email, ({ value }) => {
      const email = value().trim();
      if (email === '') return { kind: 'blank', message: FORGOT_MESSAGES.emailEmpty };
      return EMAIL_SHAPE.test(email)
        ? undefined
        : { kind: 'email', message: FORGOT_MESSAGES.emailMalformed };
    });
  });
  private readonly clientError = computed(() => this.fields.email().errors()[0]?.message ?? null);
  protected readonly shown = new ShownUntilValid(
    () => this.clientError() !== null,
    () => this.fields.email().dirty(),
  );
  private readonly serverError = linkedSignal<string, string | null>({
    source: () => this.model().email,
    computation: () => null,
  });
  protected readonly emailError = computed(() =>
    this.shown.shown() ? this.clientError() : this.serverError(),
  );

  protected readonly online = injectOnline();
  protected readonly offlineTitle = injectOfflineTitle();
  protected readonly sending = signal(false);
  protected readonly failure = signal<Failure | null>(null);
  private readonly answer = signal<'sent' | 'unavailable' | null>(null);
  protected readonly sentTo = signal('');
  private readonly lastSentAt = signal(0);
  protected readonly resentMessage = signal('');

  private readonly resumesAt = computed(() => {
    const status = this.sendingStatus.status();
    return status?.paused ? status.resumesAt : null;
  });
  private readonly now = injectNowAtDeadlines(() => {
    const availableAt = this.lastSentAt() + RESEND_WAIT_MS;
    const resumesAt = this.resumesAt();
    return resumesAt === null ? [availableAt] : [availableAt, resumesAt];
  });
  protected readonly waiting = computed(
    () => Math.max(this.now(), Date.now()) < this.lastSentAt() + RESEND_WAIT_MS,
  );
  protected readonly pausedUntil = computed(() => {
    const resumesAt = this.resumesAt();
    return resumesAt === null ? null : TIME.format(resumesAt);
  });
  protected readonly resendBlocked = computed(
    () => this.sending() || this.waiting() || this.pausedUntil() !== null || !this.online(),
  );

  private readonly phase = computed<Exclude<View, 'loadFailed'>>(() => {
    const answer = this.answer();
    if (answer !== null) return answer;
    const status = this.sendingStatus.status();
    if (status === undefined) return 'checking';
    return status.enabled ? 'form' : 'unavailable';
  });
  // Offline, the offline note already explains the wait, so none runs.
  private readonly waitedOut = injectPageLoadWait(
    () => this.phase() === 'checking' && this.online(),
    () => null,
  );
  protected readonly stalled = computed(() => this.phase() === 'checking' && this.waitedOut());
  protected readonly view = computed<View>(() => (this.stalled() ? 'loadFailed' : this.phase()));

  protected readonly signInState = computed(() => ({
    email: this.sentTo() || this.model().email.trim(),
  }));

  private readonly emailInput = viewChild<ElementRef<HTMLInputElement>>('email');
  private readonly alert = viewChild<ElementRef<HTMLElement>>('alert');
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.sending()) return;
    this.failure.set(null);
    this.shown.submitted();
    if (this.clientError() !== null) {
      this.focusAfterRender('email');
      return;
    }
    if (!this.online()) {
      this.showFailure('offline');
      return;
    }
    const email = this.model().email.trim();
    const result = await this.send(email);
    if (result === 'sent') {
      this.sentTo.set(email);
      this.answer.set('sent');
      this.focusAfterRender('heading');
      return;
    }
    if (result === 'invalid-email') {
      this.serverError.set(FORGOT_MESSAGES.emailMalformed);
      this.focusAfterRender('email');
      return;
    }
    this.showResult(result);
  }

  protected async resend(): Promise<void> {
    if (this.sending() || this.waiting() || this.pausedUntil() !== null) return;
    this.failure.set(null);
    this.resentMessage.set('');
    if (!this.online()) {
      this.showFailure('offline');
      return;
    }
    const result = await this.send(this.sentTo());
    if (result === 'sent') {
      this.resentMessage.set(FORGOT_MESSAGES.resent(this.sentTo()));
      return;
    }
    this.showResult(result === 'invalid-email' ? 'failed' : result);
  }

  private async send(email: string): Promise<ResetRequestResult> {
    this.sending.set(true);
    const result = await this.requests.request(email, this.redirectTo);
    this.sending.set(false);
    if (result === 'sent') this.lastSentAt.set(Date.now());
    return result;
  }

  private showResult(result: Exclude<ResetRequestResult, 'sent' | 'invalid-email'>): void {
    if (result === 'unavailable') {
      this.answer.set('unavailable');
      this.focusAfterRender('heading');
      return;
    }
    this.showFailure(result);
  }

  private showFailure(failure: Failure): void {
    this.failure.set(failure);
    this.focusAfterRender('alert');
  }

  private focusAfterRender(target: 'email' | 'alert' | 'heading'): void {
    afterNextRender(
      () => {
        if (target === 'email') this.emailInput()?.nativeElement.focus();
        else if (target === 'heading') this.heading()?.nativeElement.focus();
        else this.alert()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
