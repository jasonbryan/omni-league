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
import { holdPage, releasePage } from './page-hold';

export interface PanelClose {
  onClosed?: () => void;
  returnFocus?: boolean;
  whenOpenerGone?: () => void;
}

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
            class="flex min-h-16 shrink-0 flex-col justify-center border-b border-border py-3 ps-4 pe-16 md:ps-5"
          >
            <h2 [id]="headingId()" class="text-lg font-semibold tracking-tight wrap-anywhere">
              {{ heading() }}
            </h2>
            @if (description(); as description) {
              <p
                data-autofocus
                tabindex="-1"
                class="text-sm text-muted-foreground wrap-anywhere focus:outline-none"
              >
                {{ description }}
              </p>
            }
          </div>
          <div
            data-slot="form-panel-body"
            class="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          >
            <ng-container [ngTemplateOutlet]="body()" />
          </div>
        </section>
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
  readonly description = input<string>();
  readonly busy = input(false, { transform: booleanAttribute });

  readonly closed = output();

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
  private closing: PanelClose = {};

  constructor() {
    this.destroyRef.onDestroy(() => releasePage(this));
  }

  open(opener: HTMLElement): void {
    this.opener = opener;
    this.closing = {};
    this.refusePresses(false);
    this.sheet().open();
    holdPage(this);
  }

  close(closing: PanelClose = {}): void {
    if (!this.isOpen()) return;
    this.closing = closing;
    this.refusePresses(true);
    this.sheet().close();
  }

  protected async sheetClosed(): Promise<void> {
    releasePage(this);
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
