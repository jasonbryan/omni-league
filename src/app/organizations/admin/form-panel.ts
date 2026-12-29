import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  TemplateRef,
  afterNextRender,
  booleanAttribute,
  computed,
  contentChild,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideX } from '@ng-icons/lucide';
import { HlmSheet, HlmSheetContent, HlmSheetPortal } from '../../ui/sheet';

/**
 * A form that slides over the page from the end side: full width on a phone, a column on a wider screen.
 * A press outside does not close it, so a stray press never loses what was typed. Escape is handled here, because the brain dialog reads `disableClose` only when it opens.
 */
@Component({
  selector: 'app-form-panel',
  imports: [HlmSheet, HlmSheetContent, HlmSheetPortal, NgIcon, NgTemplateOutlet],
  providers: [provideIcons({ lucideX })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <hlm-sheet
      side="right"
      [aria-labelledby]="headingId()"
      [disableClose]="true"
      [autoFocus]="firstControl"
      [restoreFocus]="false"
      (closed)="focusOpener()"
    >
      <hlm-sheet-content
        *hlmSheetPortal
        [showCloseButton]="false"
        class="w-full! gap-0! bg-card! text-base! sm:max-w-lg!"
        (keydown.escape)="escape($event)"
      >
        <section
          [id]="panelId()"
          tabindex="-1"
          [attr.aria-labelledby]="headingId()"
          class="flex min-h-0 flex-1 flex-col focus:outline-none"
        >
          <div
            class="flex min-h-16 shrink-0 items-center border-b border-border py-3 ps-4 pe-16 md:ps-5"
          >
            <h2 [id]="headingId()" class="text-lg font-semibold tracking-tight wrap-anywhere">
              {{ heading() }}
            </h2>
          </div>
          <div
            data-slot="form-panel-body"
            class="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          >
            <ng-container [ngTemplateOutlet]="body()" />
          </div>
        </section>
        <!-- After the form, so the first Tab stop of the panel is the form's. -->
        <button
          type="button"
          data-slot="button"
          aria-label="Close"
          [class]="closeButton"
          [attr.aria-disabled]="busy() ? 'true' : null"
          (click)="dismiss()"
        >
          <ng-icon name="lucideX" class="text-xl" aria-hidden="true" />
        </button>
      </hlm-sheet-content>
    </hlm-sheet>
  `,
})
export class FormPanel {
  private readonly injector = inject(Injector);

  readonly panelId = input.required<string>();
  readonly heading = input.required<string>();
  /** A save is running, so the panel stays open until it can show how the save ended. */
  readonly busy = input(false, { transform: booleanAttribute });

  protected readonly firstControl = ':is(input, textarea, select, button):enabled, a[href]';
  protected readonly body = contentChild.required(TemplateRef);
  protected readonly headingId = computed(() => `${this.panelId()}-heading`);
  protected readonly closeButton =
    'absolute end-2 top-2.5 inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground';

  private readonly sheet = viewChild.required(HlmSheet);
  readonly isOpen = computed(() => this.sheet().stateComputed() === 'open');

  private opener: HTMLElement | null = null;

  /** Focus goes back to `opener` on close. It is passed in, because Safari does not focus a button that is pressed. */
  open(opener: HTMLElement | null): void {
    this.opener = opener;
    this.sheet().open();
  }

  close(): void {
    this.sheet().close();
  }

  protected focusOpener(): void {
    afterNextRender(() => this.opener?.focus(), { injector: this.injector });
  }

  protected dismiss(): void {
    if (!this.busy()) this.close();
  }

  protected escape(event: Event): void {
    if (!event.defaultPrevented) this.dismiss();
  }
}
