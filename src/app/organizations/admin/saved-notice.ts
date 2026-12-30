import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCheck, lucideUndo2 } from '@ng-icons/lucide';
import {
  ConvexOfflineError,
  injectOfflineCause,
  injectOnline,
  offlineTitle,
} from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { MainFocusRecord } from '../../core/replaced-focus';
import { injectProgramArchived } from './program-archived';

export interface SavedChange {
  saved: string;
  undo?: {
    restored: string;
    run: () => Promise<unknown>;
    /** `final` when another press could not help, so Undo goes. */
    failureOf: (failure: unknown) => { message: string; final?: boolean };
  };
}

interface Note {
  text: string;
  isOffline: boolean;
}

/** What a page says about a save whose form has closed. */
@Component({
  selector: 'app-saved-notice',
  imports: [MousePressKeepsFocus, NgIcon],
  providers: [provideIcons({ lucideCheck, lucideUndo2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div role="status" data-slot="save-status">
      @if (change(); as change) {
        <div [class]="spacing()">
          <div
            #box
            tabindex="-1"
            class="flex scroll-mb-24 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground md:scroll-mb-0"
          >
            <ng-icon name="lucideCheck" class="shrink-0 text-base" aria-hidden="true" />
            <span class="font-medium">{{ restored() ? change.undo?.restored : change.saved }}</span>
            @if (change.undo && !restored() && !closed() && (undoOffered() || undoing())) {
              <button
                #button
                type="button"
                appMousePressKeepsFocus
                class="inline-flex items-center gap-1 rounded-md font-medium underline underline-offset-4 pointer-coarse:min-h-11"
                [class.opacity-50]="!online() && !undoing()"
                [attr.aria-disabled]="undoing() || !online() ? 'true' : null"
                (click)="undo(change)"
              >
                <ng-icon name="lucideUndo2" class="text-base" aria-hidden="true" />{{
                  undoing() ? 'Undoing…' : 'Undo'
                }}
              </button>
            }
            @if (note(); as note) {
              <span class="basis-full">{{ note.text }}</span>
            }
          </div>
        </div>
      }
    </div>
  `,
})
export class SavedNotice {
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly cause = injectOfflineCause();
  private readonly focusRecord = inject(MainFocusRecord);

  readonly change = input.required<SavedChange | null>();
  /** `false` once the page holds neither what was saved nor what it replaced. */
  readonly offered = input(true);
  readonly spacing = input('');
  readonly undone = output();

  private readonly archived = injectProgramArchived();
  protected readonly undoOffered = computed(() => this.offered() && !this.archived());
  protected readonly online = injectOnline();
  readonly undoing = signal(false);
  protected readonly restored = linkedSignal({ source: () => this.change(), computation: no });
  protected readonly closed = linkedSignal({ source: () => this.change(), computation: no });
  protected readonly note = linkedSignal<SavedChange | null, Note | null>({
    source: () => this.change(),
    computation: () => null,
  });

  private keepsInView = false;
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private readonly button = viewChild<ElementRef<HTMLElement>>('button');

  constructor() {
    effect(() => {
      if (this.undoOffered() || this.undoing()) return;
      // The offline note asks for another press. A refusal can arrive before the change behind it, so it stays.
      if (untracked(this.note)?.isOffline) this.note.set(null);
      if (untracked(this.button)?.nativeElement.matches(':focus'))
        untracked(() => this.focusButtonGone());
    });
  }

  focus(): void {
    this.box()?.nativeElement.focus();
  }

  /** For a notice below the control that keeps focus, where the edge or a sticky footer can hide it. */
  scrollIntoView(): void {
    this.keepsInView = true;
    this.box()?.nativeElement.scrollIntoView({ block: 'nearest' });
  }

  private showNote(text: string, isOffline = false): void {
    this.note.set({ text, isOffline });
    if (!this.keepsInView) return;
    afterNextRender(() => this.scrollIntoView(), { injector: this.injector });
  }

  protected async undo(change: SavedChange): Promise<void> {
    const { undo } = change;
    if (!undo || this.undoing()) return;
    this.note.set(null);
    if (!this.online()) {
      this.showOfflineNote();
      return;
    }
    this.undoing.set(true);
    try {
      await undo.run();
      if (this.change() !== change) return;
      this.restored.set(true);
      if (!this.destroyRef.destroyed) this.undone.emit();
      this.focusButtonGone();
    } catch (failure) {
      if (this.change() !== change) return;
      if (failure instanceof ConvexOfflineError) {
        this.showOfflineNote();
        return;
      }
      const { message, final } = undo.failureOf(failure);
      this.showNote(message);
      if (!final) return;
      this.closed.set(true);
      this.focusButtonGone();
    } finally {
      this.undoing.set(false);
    }
  }

  /** Someone who has pressed or focused another control since keeps their place. */
  private focusButtonGone(): void {
    if (!this.focusRecord.lastIs(this.button()?.nativeElement ?? null)) return;
    afterNextRender(() => this.focus(), { injector: this.injector });
  }

  private showOfflineNote(): void {
    const title = offlineTitle(this.cause(), 'undone');
    this.showNote(`${title} Try again when you're connected.`, true);
  }
}

function no(): boolean {
  return false;
}
