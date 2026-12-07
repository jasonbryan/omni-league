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
import { ActivatedRoute, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCircleAlert,
  lucideCircleCheck,
  lucideEye,
  lucideEyeOff,
  lucideKeyRound,
  lucideLink2Off,
  lucideWifiOff,
} from '@ng-icons/lucide';
import { type ResetResult, PasswordResetRequests } from '../core/auth/password-reset-requests';
import { returnToOrApp } from '../core/auth/return-to';
import { injectOfflineTitle, injectOnline } from '../core/data/convex';
import { MousePressKeepsFocus } from '../core/forms/mouse-press-keeps-focus';
import { ShownUntilValid, focusLeftGroup } from '../core/forms/shown-errors';
import { PublicLayout } from '../public-layout/public-layout';
import { HlmAlertImports } from '../ui/alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../ui/button/button-classes';
import { HlmCard } from '../ui/card';
import { HlmFieldImports } from '../ui/field';
import { HlmInputImports } from '../ui/input';
import { HlmSpinner } from '../ui/spinner';
import { ResetTokenStore } from './reset-token-store';

// Counted as the server counts (`String.length`), as on sign-up.
const MIN_PASSWORD = 15;
const MAX_PASSWORD = 128;

export const RESET_MESSAGES = {
  title: 'Choose a new password',
  lead: 'Every device signed in to this account is signed out when you save it.',
  description: 'At least 15 characters; a phrase of several words works.',
  passwordEmpty: 'Enter a password.',
  passwordShort: (n: number) => `Use at least ${MIN_PASSWORD} characters. This password has ${n}.`,
  passwordLong: (n: number) => `Use ${MAX_PASSWORD} characters or fewer. This password has ${n}.`,
  breached:
    'This password has appeared in a data breach, so it is not safe to use. Choose a different one.',
  checkUnavailable: 'Failed to check password. Please try again later.',
  unexpectedTitle: 'Your password could not be changed.',
  unexpectedDescription: 'Check your connection and try again.',
  offlineDescription: "Your password is still here. Try again when you're connected.",
  submit: 'Save password',
  changedTitle: 'Password changed.',
  changedLead: 'Sign in with your new password.',
  unusableTitle: "This reset link can't be used.",
  unusableLead: 'It may have expired or already been used.',
  requestNew: 'Request a new link',
} as const;

type FormAlert = 'check-unavailable' | 'unexpected' | 'offline';

type View = 'form' | 'changed' | 'unusable';

/** The token goes to the server only in the body of the reset request, after the user has chosen a password. */
@Component({
  selector: 'app-reset-password-page',
  imports: [
    FormField,
    HlmAlertImports,
    HlmCard,
    HlmFieldImports,
    HlmInputImports,
    HlmSpinner,
    MousePressKeepsFocus,
    NgIcon,
    PublicLayout,
    RouterLink,
  ],
  providers: [
    provideIcons({
      lucideCircleAlert,
      lucideCircleCheck,
      lucideEye,
      lucideEyeOff,
      lucideKeyRound,
      lucideLink2Off,
      lucideWifiOff,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-public-layout>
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
                <h1 id="reset-heading" class="mt-4 text-2xl font-semibold tracking-tight">
                  {{ messages.title }}
                </h1>
                <p class="mt-2 text-sm text-muted-foreground">{{ messages.lead }}</p>
              </div>
              <form
                novalidate
                aria-labelledby="reset-heading"
                class="px-5 pt-5 pb-6 md:px-8 md:pb-8"
                (submit)="submit($event)"
              >
                @if (formAlert(); as shown) {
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
                    } @else if (shown === 'check-unavailable') {
                      <div hlmAlertTitle>{{ messages.checkUnavailable }}</div>
                    } @else {
                      <div hlmAlertTitle>{{ messages.unexpectedTitle }}</div>
                      <div hlmAlertDescription>{{ messages.unexpectedDescription }}</div>
                    }
                  </div>
                }
                <div hlmFieldGroup>
                  <div
                    hlmField
                    [attr.data-matches-spartan-invalid]="passwordError() ? 'true' : null"
                    [attr.data-invalid]="passwordError() ? 'true' : null"
                  >
                    <label hlmFieldLabel for="password">New password</label>
                    <!-- Password and Show are one group: the check waits until focus leaves both, so tabbing or clicking to Show does not talk over its status. -->
                    <div
                      class="flex items-center gap-2"
                      (focusout)="focusLeftGroup($event) && shown.left()"
                    >
                      <!-- No maxlength: a long paste is never cut silently (WCAG 3.3.8). -->
                      <input
                        hlmInput
                        #password
                        id="password"
                        autocomplete="new-password"
                        spellcheck="false"
                        autocapitalize="none"
                        [type]="showPassword() ? 'text' : 'password'"
                        [formField]="fields.password"
                        [attr.aria-describedby]="describedBy()"
                        [attr.aria-invalid]="passwordError() ? 'true' : null"
                        [attr.data-invalid]="passwordError() ? 'true' : null"
                        [attr.data-matches-spartan-invalid]="passwordError() ? 'true' : null"
                        class="flex-1"
                      />
                      <button
                        type="button"
                        appMousePressKeepsFocus
                        appTouchKeepsFocus
                        data-slot="button"
                        aria-controls="password"
                        [class]="outlineButton"
                        (click)="showPassword.set(!showPassword())"
                      >
                        @if (showPassword()) {
                          <ng-icon
                            name="lucideEyeOff"
                            data-icon="inline-start"
                            aria-hidden="true"
                          />Hide<span class="sr-only"> password</span>
                        } @else {
                          <ng-icon
                            name="lucideEye"
                            data-icon="inline-start"
                            aria-hidden="true"
                          />Show<span class="sr-only"> password</span>
                        }
                      </button>
                    </div>
                    <p hlmFieldDescription id="password-description">
                      {{ messages.description }}
                    </p>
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
                    <p role="status" class="sr-only">
                      {{ showPassword() ? 'Your password is shown.' : '' }}
                    </p>
                  </div>
                </div>
                <button
                  type="submit"
                  appMousePressKeepsFocus
                  data-slot="button"
                  [class]="primaryButton + ' mt-6 w-full'"
                  [class.opacity-50]="!online() && !saving()"
                  [attr.aria-disabled]="saving() || !online() ? 'true' : null"
                >
                  @if (saving()) {
                    <hlm-spinner data-icon="inline-start" />Saving…
                  } @else {
                    {{ messages.submit }}
                  }
                </button>
                <p role="status" class="sr-only">{{ saving() ? 'Saving your password.' : '' }}</p>
              </form>
            </div>
          }
          @case ('changed') {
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
                {{ messages.changedTitle }}
              </h1>
              <p class="mt-3 text-balance text-muted-foreground">{{ messages.changedLead }}</p>
              <a
                routerLink="/sign-in"
                [queryParams]="returnToParams"
                [replaceUrl]="true"
                data-slot="button"
                [class]="primaryButton + ' mt-8'"
                >Sign in</a
              >
            </div>
          }
          @default {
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
              <div data-testid="reset-unusable">
                <h1
                  #heading
                  tabindex="-1"
                  class="mt-6 rounded-md text-2xl font-semibold tracking-tight text-balance md:text-3xl focus:outline-2 focus:outline-offset-2 focus:outline-ring"
                >
                  {{ messages.unusableTitle }}
                </h1>
                <p class="mt-3 text-balance text-muted-foreground">{{ messages.unusableLead }}</p>
              </div>
              <a
                routerLink="/forgot-password"
                [queryParams]="returnToParams"
                data-slot="button"
                [class]="primaryButton + ' mt-8'"
                >{{ messages.requestNew }}</a
              >
            </div>
          }
        }
      </div>
    </app-public-layout>
  `,
})
export class ResetPasswordPage {
  private readonly requests = inject(PasswordResetRequests);
  private readonly store = inject(ResetTokenStore);
  private readonly injector = inject(Injector);
  private readonly returnTo = inject(ActivatedRoute).snapshot.queryParamMap.get('returnTo');

  protected readonly messages = RESET_MESSAGES;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly returnToParams = { returnTo: returnToOrApp(this.returnTo) };
  protected readonly focusLeftGroup = focusLeftGroup;

  private readonly token = linkedSignal({
    source: this.store.captured,
    computation: () => this.store.read(),
  });
  // Keyed on each capture, not the token: the same link opened again on this page must show the form again.
  private readonly outcome = linkedSignal<number, 'changed' | 'unusable' | null>({
    source: this.store.captured,
    computation: () => null,
  });
  protected readonly view = computed<View>(() => {
    const outcome = this.outcome();
    if (outcome !== null) return outcome;
    return this.token() === null ? 'unusable' : 'form';
  });

  private readonly model = signal({ password: '' });
  protected readonly fields = form(this.model, (path) => {
    validate(path.password, ({ value }) => {
      const length = value().length;
      if (length === 0) return { kind: 'blank', message: RESET_MESSAGES.passwordEmpty };
      if (length < MIN_PASSWORD) {
        return { kind: 'short', message: RESET_MESSAGES.passwordShort(length) };
      }
      if (length > MAX_PASSWORD) {
        return { kind: 'long', message: RESET_MESSAGES.passwordLong(length) };
      }
      return undefined;
    });
  });
  private readonly clientError = computed(
    () => this.fields.password().errors()[0]?.message ?? null,
  );
  protected readonly shown = new ShownUntilValid(
    () => this.clientError() !== null,
    () => this.fields.password().dirty(),
  );
  private readonly serverError = linkedSignal<string, string | null>({
    source: () => this.model().password,
    computation: () => null,
  });
  protected readonly passwordError = computed(() =>
    this.shown.shown() ? this.clientError() : this.serverError(),
  );
  protected readonly describedBy = computed(() =>
    this.passwordError() ? 'password-description password-error' : 'password-description',
  );

  protected readonly online = injectOnline();
  protected readonly offlineTitle = injectOfflineTitle();
  protected readonly showPassword = signal(false);
  protected readonly saving = signal(false);
  protected readonly formAlert = signal<FormAlert | null>(null);

  private readonly passwordInput = viewChild<ElementRef<HTMLInputElement>>('password');
  private readonly alert = viewChild<ElementRef<HTMLElement>>('alert');
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    const token = this.token();
    if (this.saving() || token === null) return;
    this.formAlert.set(null);
    this.showPassword.set(false);
    this.shown.submitted();
    if (this.clientError() !== null) {
      this.focusAfterRender('password');
      return;
    }
    if (!this.online()) {
      this.showAlert('offline');
      return;
    }
    const { password } = this.model();
    this.saving.set(true);
    const result = await this.requests.reset(token, password);
    this.saving.set(false);
    this.show(result, password.length);
  }

  private show(result: ResetResult, length: number): void {
    switch (result) {
      case 'changed':
      case 'unusable':
        this.store.clear();
        this.outcome.set(result);
        this.focusAfterRender('heading');
        return;
      case 'breached':
        this.showFieldError(RESET_MESSAGES.breached);
        return;
      case 'too-short':
        this.showFieldError(RESET_MESSAGES.passwordShort(length));
        return;
      case 'too-long':
        this.showFieldError(RESET_MESSAGES.passwordLong(length));
        return;
      case 'check-unavailable':
        this.showAlert('check-unavailable');
        return;
      case 'failed':
        this.showAlert('unexpected');
        return;
    }
  }

  private showFieldError(message: string): void {
    this.serverError.set(message);
    this.focusAfterRender('password');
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
        else this.alert()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
