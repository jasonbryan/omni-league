import {
  ChangeDetectionStrategy,
  Component,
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
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import { EmailVerificationRequests } from '../core/auth/email-verification-requests';
import { SendingStatus } from '../core/auth/sending-status';
import { injectOnline } from '../core/data/convex';
import { injectNowAtDeadlines } from '../core/now-at-deadlines';
import { InviteOfflineAlert } from '../invites/invite-offline-alert';
import { HlmAlertImports } from '../ui/alert';
import { OUTLINE_BUTTON } from '../ui/button/button-classes';
import { HlmSpinner } from '../ui/spinner';

/** The server sends one address at most one auth email a minute, so the button waits as long. */
export const RESEND_WAIT_MS = 60_000;

export const RESEND_MESSAGES = {
  sent: (email: string) => `We sent another link to ${email}.`,
  rateLimited: 'Too many requests from this network. Try again in an hour.',
  failed: 'The email could not be sent. Try again.',
  offline: "Resend once you're back online.",
  waiting: 'You can ask for another link a minute after the last one.',
  paused: (until: string, label: string) =>
    `Your account is created, but email is paused until ${until}. Come back after then and choose ${label}.`,
} as const;

const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

type Failure = 'rate-limited' | 'failed' | 'offline';

/**
 * Resend email on Check your email and the sign-in alert, and Send a new link on an expired link. The request goes without this
 * browser's session, and the server answers every address alike, so it asks for no password.
 */
@Component({
  selector: 'app-resend-email',
  imports: [HlmAlertImports, HlmSpinner, InviteOfflineAlert, NgIcon],
  providers: [provideIcons({ lucideCircleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (pausedUntil(); as until) {
      <p data-testid="email-paused" class="mb-3 text-sm text-muted-foreground">
        {{ messages.paused(until, label()) }}
      </p>
    }
    @if (failure(); as failure) {
      @if (failure === 'offline') {
        <app-invite-offline-alert #offline [description]="messages.offline" class="mb-3" />
      } @else {
        <div
          #alert
          hlmAlert
          variant="destructive"
          role="alert"
          tabindex="-1"
          data-testid="resend-error"
          class="mb-3 outline-offset-2 focus:outline-2 focus:outline-ring"
        >
          <ng-icon name="lucideCircleAlert" aria-hidden="true" />
          <div hlmAlertTitle>
            {{ failure === 'rate-limited' ? messages.rateLimited : messages.failed }}
          </div>
        </div>
      }
    }
    <button
      type="button"
      data-slot="button"
      [class]="buttonClasses"
      [class.opacity-50]="blocked() && !sending()"
      [attr.aria-disabled]="blocked() ? 'true' : null"
      [attr.aria-describedby]="waiting() ? hintId : null"
      (click)="resend()"
    >
      @if (sending()) {
        <hlm-spinner data-icon="inline-start" />Sending…
      } @else {
        {{ label() }}
      }
    </button>
    @if (waiting() && !pausedUntil()) {
      <p [id]="hintId" class="mt-2 text-sm text-muted-foreground">{{ messages.waiting }}</p>
    }
    <p role="status" class="mt-2 text-sm empty:hidden">{{ sentMessage() }}</p>
  `,
})
export class ResendEmail {
  private readonly requests = inject(EmailVerificationRequests);
  private readonly sendingStatus = inject(SendingStatus);
  private readonly injector = inject(Injector);

  readonly email = input.required<string>();
  readonly callbackURL = input<string | undefined>(undefined);
  readonly label = input('Resend email');
  /** When the last email to this address went; `null` when this page sent none. */
  readonly sentAt = input<number | null>(null);
  readonly sent = output<number>();

  private static nextId = 0;
  protected readonly hintId = `resend-hint-${ResendEmail.nextId++}`;
  protected readonly messages = RESEND_MESSAGES;
  protected readonly buttonClasses = `${OUTLINE_BUTTON} w-full`;
  protected readonly online = injectOnline();
  protected readonly sending = signal(false);
  protected readonly failure = signal<Failure | null>(null);
  protected readonly sentMessage = signal('');

  private readonly lastSentAt = linkedSignal(() => this.sentAt());
  private readonly availableAt = computed(() => {
    const last = this.lastSentAt();
    return last === null ? 0 : last + RESEND_WAIT_MS;
  });
  private readonly resumesAt = computed(() => {
    const status = this.sendingStatus.status();
    return status?.paused ? status.resumesAt : null;
  });
  private readonly now = injectNowAtDeadlines(() => {
    const resumesAt = this.resumesAt();
    return resumesAt === null ? [this.availableAt()] : [this.availableAt(), resumesAt];
  });

  protected readonly waiting = computed(
    () => Math.max(this.now(), Date.now()) < this.availableAt(),
  );
  protected readonly pausedUntil = computed(() => {
    const resumesAt = this.resumesAt();
    return resumesAt === null ? null : TIME.format(resumesAt);
  });
  protected readonly blocked = computed(
    () => this.sending() || this.waiting() || this.pausedUntil() !== null || !this.online(),
  );

  private readonly alert = viewChild<ElementRef<HTMLElement>>('alert');
  private readonly offlineAlert = viewChild<InviteOfflineAlert>('offline');

  protected async resend(): Promise<void> {
    if (this.sending() || this.waiting() || this.pausedUntil() !== null) return;
    if (!this.online()) {
      this.showFailure('offline');
      return;
    }
    this.failure.set(null);
    this.sentMessage.set('');
    this.sending.set(true);
    const result = await this.requests.resend(this.email(), this.callbackURL());
    this.sending.set(false);
    if (result === 'sent') {
      const at = Date.now();
      this.lastSentAt.set(at);
      this.sentMessage.set(RESEND_MESSAGES.sent(this.email()));
      this.sent.emit(at);
      return;
    }
    this.showFailure(result);
  }

  private showFailure(failure: Failure): void {
    this.failure.set(failure);
    afterNextRender(
      () => {
        if (failure === 'offline') this.offlineAlert()?.focus();
        else this.alert()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
