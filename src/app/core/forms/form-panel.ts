import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  TemplateRef,
  afterNextRender,
  booleanAttribute,
  computed,
  contentChild,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideX } from '@ng-icons/lucide';
import { HlmSheet, HlmSheetContent, HlmSheetPortal } from '../../ui/sheet';

export interface PanelClose {
  /** Runs once the page is no longer hidden from a screen reader, so a status set here is announced. */
  onClosed?: () => void;
  /** `false` when the page moves focus somewhere else itself. */
  returnFocus?: boolean;
  /** Moves focus when the save has taken the opener off the page. */
  whenOpenerGone?: () => void;
}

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
      (closed)="sheetClosed()"
    >
      <hlm-sheet-content
        *hlmSheetPortal
        [showCloseButton]="false"
        class="w-full! gap-0! bg-card! text-base! sm:max-w-lg!"
        (keydown.escape)="escape($event)"
      >
        <section
          #content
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
  private readonly destroyRef = inject(DestroyRef);

  readonly panelId = input.required<string>();
  readonly heading = input.required<string>();
  /** A save is running, so the panel stays open until it can show how the save ended. */
  readonly busy = input(false, { transform: booleanAttribute });

  /** The panel has gone and the page behind it scrolls again. */
  readonly closed = output();

  // `[data-autofocus]` lets a form that is still loading take focus in place of the Close button.
  protected readonly firstControl =
    ':is(input, textarea, select, button):enabled, a[href], [data-autofocus]';
  protected readonly body = contentChild.required(TemplateRef);
  protected readonly headingId = computed(() => `${this.panelId()}-heading`);
  protected readonly closeButton =
    'absolute end-2 top-2.5 inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground';

  private readonly sheet = viewChild.required(HlmSheet);
  private readonly content = viewChild<ElementRef<HTMLElement>>('content');
  readonly isOpen = computed(() => this.sheet().stateComputed() === 'open');

  private opener: HTMLElement | null = null;
  private lastFocused: HTMLElement | null = null;
  private closing: PanelClose = {};

  constructor() {
    this.destroyRef.onDestroy(() => document.removeEventListener('focusin', this.keepFocus));
  }

  /**
   * A late reply on the page focuses its status, which the open panel hides from a screen reader.
   * Focus in another overlay is left alone: a list of a select, or a panel opened over this one.
   */
  private readonly keepFocus = ({ target }: FocusEvent): void => {
    const content = this.content()?.nativeElement;
    const element = target as HTMLElement;
    const sheet = content?.closest('hlm-sheet-content');
    if (!content || !sheet) return;
    if (sheet.contains(element)) this.lastFocused = element;
    else if (this.lastFocused && !element.closest('.cdk-overlay-container')) {
      (this.lastFocused.isConnected ? this.lastFocused : content).focus({ preventScroll: true });
    }
  };

  /** Focus goes back to `opener` on close. It is passed in, because Safari does not focus a button that is pressed. */
  open(opener: HTMLElement): void {
    this.opener = opener;
    this.closing = {};
    this.refusePresses(false);
    this.lastFocused = null;
    document.addEventListener('focusin', this.keepFocus);
    this.sheet().open();
  }

  close(closing: PanelClose = {}): void {
    // A press on Close while the panel slides out must not drop what the save asked for.
    if (!this.isOpen()) return;
    this.closing = closing;
    // The form stays on the screen while the panel slides out, and a second Enter would save twice.
    this.refusePresses(true);
    this.sheet().close();
  }

  protected async sheetClosed(): Promise<void> {
    document.removeEventListener('focusin', this.keepFocus);
    // The dialog shows the page to a screen reader again right after it reports the close.
    await Promise.resolve();
    if (this.destroyRef.destroyed) return;
    const { onClosed, returnFocus = true, whenOpenerGone } = this.closing;
    this.closed.emit();
    onClosed?.();
    if (!returnFocus) return;
    afterNextRender(
      () => {
        if (this.opener?.isConnected) this.opener.focus();
        else whenOpenerGone?.();
      },
      { injector: this.injector },
    );
  }

  protected dismiss(): void {
    if (!this.busy()) this.close();
  }

  protected escape(event: Event): void {
    // A select keeps focus on its trigger and closes its list from a document handler, which runs
    // after this one.
    const closesAList = (event.target as Element).matches(
      '[role="combobox"][aria-expanded="true"]',
    );
    if (!event.defaultPrevented && !closesAList) this.dismiss();
  }

  private refusePresses(refuse: boolean): void {
    const content = this.content()?.nativeElement;
    for (const press of ['click', 'submit']) {
      if (refuse) content?.addEventListener(press, swallow, { capture: true });
      else content?.removeEventListener(press, swallow, { capture: true });
    }
  }
}

function swallow(event: Event): void {
  event.preventDefault();
  event.stopPropagation();
}
