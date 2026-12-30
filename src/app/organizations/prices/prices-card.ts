import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePencil, lucideUndo2 } from '@ng-icons/lucide';
import { centsOf, isFree, samePrices } from '../../../../convex/lib/priceFields';
import { ConvexOfflineError, injectOnline } from '../../core/data/convex';
import { FormPanel } from '../../core/forms/form-panel';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import { OUTLINE_BUTTON } from '../admin/button-classes';
import { injectProgramArchived } from '../admin/program-archived';
import { HlmBadge } from '../../ui/badge';
import { HlmCard } from '../../ui/card';
import { HlmSpinner } from '../../ui/spinner';
import { PriceEditForm, type PriceChange } from './price-edit-form';
import {
  amountText,
  priceFieldId,
  priceRefusalOf,
  PRICES_UNAVAILABLE,
  pricesText,
} from './price-text';
import type { ProgramPricing, SavePrices } from './program-pricing';

const PANEL = 'overflow-clip';

type Notice =
  | ({ kind: 'saved' | 'undoOffline' | 'undoFailed' } & PriceChange)
  | { kind: 'restored' }
  | { kind: 'undoRefused'; message: string };

@Component({
  selector: 'app-prices-card',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    FormPanel,
    HlmBadge,
    HlmCard,
    HlmSpinner,
    NgIcon,
    NgTemplateOutlet,
    PriceEditForm,
  ],
  providers: [provideIcons({ lucidePencil, lucideUndo2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section hlmCard size="bare" aria-labelledby="prices-heading" [class]="panel()">
      <div
        class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
      >
        <div class="flex flex-wrap items-center gap-2">
          <h2 #heading id="prices-heading" tabindex="-1" class="font-semibold">Prices</h2>
          @if (free()) {
            <span hlmBadge variant="secondary">{{ pricing().texts.free }}</span>
          }
        </div>
        @if (editable()) {
          <button
            #editButton
            type="button"
            data-slot="button"
            aria-haspopup="dialog"
            [class]="outlineButton"
            (click)="openEdit($event)"
          >
            <ng-icon name="lucidePencil" data-icon="inline-start" aria-hidden="true" />Edit<span
              class="sr-only"
            >
              prices</span
            >
          </button>
        }
      </div>
      @if (notice(); as notice) {
        <div class="border-b border-border px-4 py-3 md:px-5">
          @switch (notice.kind) {
            @case ('saved') {
              <app-admin-alert
                #noticeAlert
                kind="success"
                title="Prices saved."
                [description]="savedDescription(notice)"
              >
                <ng-container [ngTemplateOutlet]="undoAction" />
              </app-admin-alert>
            }
            @case ('restored') {
              <app-admin-alert
                #noticeAlert
                kind="success"
                title="Prices restored."
                description="They are back to what they were."
              />
            }
            @case ('undoOffline') {
              <app-admin-offline-alert
                #noticeAlert
                description="The new prices are still saved. Try again when you're connected."
              >
                <ng-container [ngTemplateOutlet]="undoAction" />
              </app-admin-offline-alert>
            }
            @case ('undoFailed') {
              <app-admin-alert
                #noticeAlert
                kind="error"
                title="Prices not restored."
                description="Check your connection and try again."
              >
                <ng-container [ngTemplateOutlet]="undoAction" />
              </app-admin-alert>
            }
            @case ('undoRefused') {
              <app-admin-alert
                #noticeAlert
                kind="error"
                title="Prices not restored."
                [description]="notice.message"
              />
            }
          }
        </div>
      }
      <dl class="divide-y divide-border">
        @for (row of rows(); track row.label) {
          <div class="flex items-baseline justify-between gap-3 px-4 py-3.5 md:px-5">
            <dt class="font-medium">{{ row.label }}</dt>
            <dd class="tabular-nums text-muted-foreground" [attr.data-testid]="row.testId">
              {{ row.amount }}
            </dd>
          </div>
        }
      </dl>
      @if (note(); as note) {
        <p
          data-testid="prices-note"
          class="border-t border-border px-4 py-3 text-sm text-muted-foreground md:px-5"
        >
          {{ note }}
        </p>
      }
    </section>
    <app-form-panel
      #editPanel
      panelId="prices-form"
      heading="Edit prices"
      [busy]="form()?.saving() ?? false"
      (closed)="panelClosed()"
    >
      <ng-template>
        <app-price-edit-form
          [pricing]="pricing()"
          [save]="save()"
          (cancelled)="editPanel.close()"
          (saved)="savedPrices($event)"
        />
      </ng-template>
    </app-form-panel>
    <ng-template #undoAction>
      @if (undoable(); as change) {
        <div class="mt-2">
          <button
            type="button"
            data-slot="button"
            [class]="outlineButton"
            [class.opacity-50]="!online() && !undoing()"
            [attr.aria-disabled]="undoing() || !online() ? 'true' : null"
            (click)="undo(change)"
          >
            @if (undoing()) {
              <hlm-spinner data-icon="inline-start" />Undoing…
            } @else {
              <ng-icon name="lucideUndo2" data-icon="inline-start" aria-hidden="true" />Undo<span
                class="sr-only"
              >
                saving the prices</span
              >
            }
          </button>
        </div>
      }
    </ng-template>
  `,
})
export class PricesCard {
  private readonly injector = inject(Injector);

  readonly pricing = input.required<ProgramPricing>();
  readonly save = input.required<SavePrices>();

  /** For a page whose cards carry their own margin; elsewhere the host element takes it. */
  readonly margin = input('');

  protected readonly panel = computed(() => `${this.margin()} ${PANEL}`.trim());
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly online = injectOnline();
  private readonly archived = injectProgramArchived();
  protected readonly undoing = signal(false);
  protected readonly notice = signal<Notice | null>(null);

  protected readonly free = computed(() => isFree(this.pricing().prices, this.pricing().rules));
  protected readonly rows = computed(() => {
    const { prices, rules } = this.pricing();
    return rules.map(({ field, label }) => ({
      label,
      amount: amountText(centsOf(prices, field)),
      testId: priceFieldId(field),
    }));
  });
  protected readonly note = computed(() => {
    if (this.archived()) return null;
    const { locked, available, texts } = this.pricing();
    if (locked) return texts.lockedNote;
    return available ? null : PRICES_UNAVAILABLE;
  });
  protected readonly editable = computed(() => this.note() === null && !this.archived());

  /** Someone else's save leaves the program holding neither set of prices, and Undo would revert it. */
  protected readonly undoable = computed<PriceChange | null>(() => {
    const notice = this.notice();
    if (!notice || !('previous' in notice) || this.archived()) return null;
    const { prices: held, rules } = this.pricing();
    const holdsEither =
      samePrices(held, notice.written, rules) || samePrices(held, notice.previous, rules);
    return holdsEither ? notice : null;
  });

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly editButton = viewChild<ElementRef<HTMLButtonElement>>('editButton');
  private readonly noticeAlert = viewChild<AdminAlert | AdminOfflineAlert>('noticeAlert');
  protected readonly form = viewChild(PriceEditForm);
  private readonly editPanel = viewChild.required<FormPanel>('editPanel');
  private opener: HTMLElement | null = null;

  constructor() {
    effect(() => {
      if (!this.editable()) this.moveFocusFromEdit();
    });
  }

  protected savedDescription({ written }: PriceChange): string {
    return pricesText(written, this.pricing().rules);
  }

  protected openEdit({ currentTarget }: Event): void {
    if (this.undoing()) return;
    this.notice.set(null);
    this.opener = currentTarget as HTMLElement;
    this.editPanel().open(this.opener);
  }

  /** The prices can have locked while the form was open, and then Edit has gone. */
  protected panelClosed(): void {
    if (this.opener?.isConnected !== false) return;
    this.focusAfterRender(() => (this.editButton() ?? this.heading()).nativeElement.focus());
  }

  /** The notice takes focus, so the panel does not return it to Edit. */
  protected savedPrices(change: PriceChange): void {
    this.editPanel().close({
      returnFocus: false,
      onClosed: () => this.show({ kind: 'saved', ...change }),
    });
  }

  protected async undo({ previous, written }: PriceChange): Promise<void> {
    if (this.undoing()) return;
    if (!this.online()) return this.show({ kind: 'undoOffline', previous, written });
    this.undoing.set(true);
    try {
      await this.save()({ prices: previous, expected: written });
    } catch (failure) {
      this.undoing.set(false);
      return this.showUndoFailure(failure, { previous, written });
    }
    this.undoing.set(false);
    this.show({ kind: 'restored' });
  }

  /** Runs before the template removes the button, which would drop focus to the page. */
  private moveFocusFromEdit(): void {
    if (!untracked(this.editButton)?.nativeElement.matches(':focus')) return;
    this.focusAfterRender(() => this.heading().nativeElement.focus({ preventScroll: true }));
  }

  private showUndoFailure(failure: unknown, change: PriceChange): void {
    if (failure instanceof ConvexOfflineError) {
      return this.show({ kind: 'undoOffline', ...change });
    }
    const { rules, texts } = this.pricing();
    const refusal = priceRefusalOf(failure, rules, texts);
    this.show(
      refusal
        ? { kind: 'undoRefused', message: refusal.message }
        : { kind: 'undoFailed', ...change },
    );
  }

  private show(notice: Notice): void {
    this.notice.set(notice);
    this.focusAfterRender(() => this.noticeAlert()?.focus());
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
