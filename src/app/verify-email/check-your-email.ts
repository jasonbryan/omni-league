import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  output,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideMailCheck } from '@ng-icons/lucide';
import { UNVERIFIED_REMOVAL_NOTICE } from '../../../convex/lib/unverifiedAccounts';
import { ResendEmail } from './resend-email';
import { SupportContact } from './support-contact';

export const CHECK_EMAIL_MESSAGES = {
  lead: (email: string) =>
    `We sent a link to ${email}. Open it within 1 hour and enter your password to finish creating your account. It can take a minute; check spam. ${UNVERIFIED_REMOVAL_NOTICE}`,
} as const;

/** A plain click on Sign in is the page's to follow, so it can first look for a session another tab stored; any other click is the browser's. */
function isPlainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
}

@Component({
  selector: 'app-check-your-email',
  imports: [NgIcon, ResendEmail, SupportContact],
  providers: [provideIcons({ lucideMailCheck })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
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
        Check your email
      </h1>
      <p class="mt-2 text-sm text-muted-foreground">{{ lead() }}</p>
      <app-resend-email
        class="mt-5"
        [email]="email()"
        [callbackURL]="callbackURL()"
        [sentAt]="sentAt()"
        (sent)="sent.emit($event)"
      />
      <app-support-contact class="mt-4" />
    </div>
    <p class="border-t border-border bg-muted/50 px-5 py-4 text-center text-sm md:px-8">
      Verified, or already have an account?
      <a
        [href]="signInHref()"
        class="font-medium text-primary underline underline-offset-4"
        (click)="followSignIn($event)"
        >Sign in</a
      >
    </p>
  `,
})
export class CheckYourEmail {
  readonly email = input.required<string>();
  readonly sentAt = input<number | null>(null);
  readonly callbackURL = input<string | undefined>(undefined);
  /** The validated `returnTo` the sign-in link keeps. */
  readonly returnTo = input.required<string>();
  readonly sent = output<number>();
  readonly signIn = output<void>();

  protected readonly lead = computed(() => CHECK_EMAIL_MESSAGES.lead(this.email()));
  protected readonly signInHref = computed(
    () => `/sign-in?returnTo=${encodeURIComponent(this.returnTo())}`,
  );

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  focus(): void {
    this.heading().nativeElement.focus();
  }

  protected followSignIn(event: MouseEvent): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    this.signIn.emit();
  }
}
