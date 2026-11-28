import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideRotateCw, lucideWifiOff } from '@ng-icons/lucide';
import { focusWhenReplacing } from '../core/replaced-focus';
import { PRIMARY_BUTTON } from '../ui/button/button-classes';
import { HlmCard } from '../ui/card';
import { PageTitle } from '../core/page-title';

/** `public`: pages saved while connected. `signedIn`: pages from an account. `signedOut`: a register page with no stored session. */
export type NotSavedBody = 'public' | 'signedIn' | 'signedOut';

const BODIES: Record<NotSavedBody, string> = {
  public:
    "Pages you open while connected stay available here offline. This one will appear as soon as you're connected, or you can try again.",
  signedIn:
    "Pages from your account are never kept on this device, so this one needs a connection. It will appear as soon as you're connected, or you can try again.",
  signedOut:
    "Registration needs a connection, so this page isn't kept on this device. It will appear as soon as you're connected, or you can try again.",
};

/**
 * The page's live subscription stays open, so the page replaces this view by itself when the connection returns.
 * It renders only in the browser (`online` is always true on the server), so it sets no status.
 */
@Component({
  selector: 'app-not-saved-view',
  imports: [HlmCard, NgIcon],
  providers: [provideIcons({ lucideRotateCw, lucideWifiOff })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-16' },
  template: `
    <div
      hlmCard
      size="bare"
      class="mx-auto flex max-w-lg flex-col items-center px-6 py-10 text-center md:py-12"
    >
      <span
        class="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground"
      >
        <ng-icon name="lucideWifiOff" class="text-2xl" aria-hidden="true" />
      </span>
      <h1
        #heading
        tabindex="-1"
        class="mt-6 text-2xl font-semibold tracking-tight text-balance md:text-3xl"
      >
        This page isn't saved on this device
      </h1>
      <p class="mt-3 text-balance text-muted-foreground">{{ bodyText() }}</p>
      <!-- A plain link to the same path, as the server-error view's. A full load also restarts a connection stuck in back-off. -->
      <a [href]="retryHref()" data-slot="button" [class]="retryClasses">
        <ng-icon name="lucideRotateCw" data-icon="inline-start" aria-hidden="true" />
        Try again
      </a>
    </div>
  `,
})
export class NotSavedView {
  /** The page's own path, built from the route (never the current URL, which can carry `?ott=`). */
  readonly retryHref = input.required<string>();

  readonly body = input<NotSavedBody>('public');

  protected readonly bodyText = computed(() => BODIES[this.body()]);
  protected readonly retryClasses = `${PRIMARY_BUTTON} mt-8`;

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  constructor() {
    focusWhenReplacing(() => this.heading().nativeElement);
    inject(PageTitle).set(['Not saved on this device']);
  }
}
