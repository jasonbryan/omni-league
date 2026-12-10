import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import { injectOfflineCause, injectOnline, offlineLead } from '../core/data/convex';
import { RELOAD_PAGE } from '../core/service-worker/app-updates';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../ui/button/button-classes';
import { HlmAlert, HlmAlertDescription, HlmAlertTitle } from '../ui/alert';
import { HlmSpinner } from '../ui/spinner';

/**
 * Shown under the slim bar when the sheet's code fails to load. It lives in the shell's own chunk,
 * not the sheet's, because it must render when that chunk cannot load.
 */
@Component({
  selector: 'app-nav-load-alert',
  imports: [HlmAlert, HlmAlertDescription, HlmAlertTitle, HlmSpinner, NgIcon],
  providers: [provideIcons({ lucideCircleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block px-3 pt-3 md:px-4 lg:hidden' },
  template: `
    <div #box hlmAlert variant="destructive" role="alert" tabindex="-1">
      <ng-icon name="lucideCircleAlert" aria-hidden="true" />
      <div hlmAlertTitle>Navigation couldn't load.</div>
      <div hlmAlertDescription>
        <p>{{ description() }}</p>
        <div class="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            data-slot="button"
            [class]="primaryButton"
            [attr.aria-disabled]="pending() ? 'true' : null"
            (click)="tryAgain()"
          >
            @if (pending()) {
              <hlm-spinner data-icon="inline-start" />Loading…
            } @else {
              Try again
            }
          </button>
          @if (online()) {
            <button type="button" data-slot="button" [class]="outlineButton" (click)="reload()">
              Reload
            </button>
          }
        </div>
      </div>
    </div>
  `,
})
export class NavLoadAlert {
  /** True while a press of Try again, or of the menu button, waits for the sheet's code. */
  readonly pending = input(false);
  readonly retry = output<void>();

  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
  private readonly reloadPage = inject(RELOAD_PAGE);
  private readonly cause = injectOfflineCause();
  protected readonly online = injectOnline();
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;

  protected readonly description = computed(() =>
    this.online()
      ? "Try again. If it still doesn't open, reload the page."
      : `${offlineLead(this.cause())} Navigation needs a connection the first time it opens. Try again when you're connected.`,
  );

  focus(): void {
    this.box().nativeElement.focus();
  }

  holdsFocus(): boolean {
    const box = this.box().nativeElement;
    return box.contains(box.ownerDocument.activeElement);
  }

  protected tryAgain(): void {
    if (this.pending()) return;
    this.retry.emit();
  }

  protected reload(): void {
    this.reloadPage();
  }
}
