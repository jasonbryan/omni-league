import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { GoogleSignInStatus } from '../core/auth/google-sign-in-status';
import { MousePressKeepsFocus } from '../core/forms/mouse-press-keeps-focus';
import { HlmSpinner } from '../ui/spinner';

export const CONTINUE_WITH_GOOGLE = 'Continue with Google';

// The button carries the outline `buttonVariants` output unmerged, as the sign-in mockup's Show button does.

/**
 * Drawn only where the deployment has a Google client. Its space is kept, hidden and inert, while that answer loads,
 * so a deployment with Google does not push the page down when it arrives.
 */
@Component({
  selector: 'app-continue-with-google',
  imports: [HlmSpinner, MousePressKeepsFocus],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (status.enabled() !== false) {
      <div
        data-testid="continue-with-google"
        [class.invisible]="loading()"
        [attr.inert]="loading() ? '' : null"
      >
        <div class="mt-6 flex items-center gap-3 text-sm text-muted-foreground" aria-hidden="true">
          <span class="h-px flex-1 bg-border"></span>or<span class="h-px flex-1 bg-border"></span>
        </div>
        <button
          type="button"
          appMousePressKeepsFocus
          data-slot="button"
          class="data-[matches-spartan-invalid=true]:ring-destructive/20 dark:data-[matches-spartan-invalid=true]:ring-destructive/40 data-[matches-spartan-invalid=true]:border-destructive dark:data-[matches-spartan-invalid=true]:border-destructive/50 rounded-lg border border-transparent bg-clip-padding text-sm font-medium active:not-aria-[haspopup]:translate-y-px data-[matches-spartan-invalid=true]:ring-3 [&_ng-icon:not([class*='text-'])]:text-[length:--spacing(4)] group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_ng-icon]:pointer-events-none [&_ng-icon]:shrink-0 border-border bg-background hover:bg-muted hover:text-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50 aria-expanded:bg-muted aria-expanded:text-foreground h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pe-3 has-data-[icon=inline-start]:ps-3 mt-6 w-full"
          [class.opacity-50]="dimmed() && !pending()"
          [attr.aria-disabled]="pending() || dimmed() ? 'true' : null"
          (click)="pressed.emit()"
        >
          @if (pending()) {
            <hlm-spinner data-icon="inline-start" />Opening Google…
          } @else {
            {{ label }}
          }
        </button>
        <p role="status" class="sr-only">{{ pending() ? 'Opening Google.' : '' }}</p>
      </div>
    }
  `,
})
export class ContinueWithGoogle {
  protected readonly status = inject(GoogleSignInStatus);
  protected readonly label = CONTINUE_WITH_GOOGLE;
  protected readonly loading = computed(() => this.status.enabled() === undefined);

  readonly pending = input(false);
  /** Offline, or while the form's own request is in flight: still focusable, as the submit button is. */
  readonly dimmed = input(false);
  readonly pressed = output();
}
