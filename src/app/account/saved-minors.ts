import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePencil, lucidePlus, lucideTrash2, lucideUserRound } from '@ng-icons/lucide';
import { AuthService } from '../core/auth/auth.service';
import {
  ConvexOfflineError,
  api,
  injectMutation,
  injectOfflineCause,
  injectOnline,
  injectQuery,
  offlineTitle,
  skipToken,
} from '../core/data/convex';
import { FormPanel } from '../core/forms/form-panel';
import { OfflineLine } from '../offline/offline-line';
import { injectOfflineWithoutAnswer } from '../offline/offline-without-answer';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { AskFirst } from '../organizations/admin/ask-first';
import { SavedNotice, type SavedChange } from '../organizations/admin/saved-notice';
import { minorNameRefusalOf } from '../teams/minor-name-form';
import { OUTLINE_BUTTON } from '../ui/button/button-classes';
import { HlmCard } from '../ui/card';
import { HlmSkeleton } from '../ui/skeleton';
import { MinorForm, type SavedMinor } from './minor-form';

const TRY_AGAIN = 'Check your connection and try again.';

/** The minors the signed-in guardian has saved on their account. */
@Component({
  selector: 'app-saved-minors',
  imports: [
    AdminAlert,
    AskFirst,
    FormPanel,
    HlmCard,
    HlmSkeleton,
    MinorForm,
    NgIcon,
    OfflineLine,
    SavedNotice,
  ],
  providers: [provideIcons({ lucidePencil, lucidePlus, lucideTrash2, lucideUserRound })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section hlmCard size="bare" aria-labelledby="minors-heading" class="overflow-hidden">
      <div
        class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
      >
        <h2
          #heading
          id="minors-heading"
          tabindex="-1"
          class="scroll-mt-4 font-semibold focus:outline-none"
        >
          Minors
        </h2>
        <button
          #addButton
          type="button"
          data-slot="button"
          aria-haspopup="dialog"
          [class]="outlineButton"
          (click)="openForm(null, addButton)"
        >
          <ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Add a minor
        </button>
      </div>
      <app-saved-notice
        #listNotice
        class="wrap-anywhere"
        [change]="notice()"
        spacing="px-4 pt-4 md:px-5"
      />
      @if (failure(); as failure) {
        <div class="px-4 pt-4 md:px-5">
          <app-admin-alert
            #failureAlert
            class="wrap-anywhere"
            kind="error"
            [title]="failure.title"
            [description]="failure.description"
          />
        </div>
      }
      @if (minors.error()) {
        <div class="px-4 py-4 md:px-5">
          <app-admin-alert
            kind="error"
            title="Your minors could not be loaded."
            [description]="tryAgain"
          >
            <a
              href="/app/account"
              class="mt-1 inline-flex w-fit items-center rounded-md font-medium text-foreground underline underline-offset-4 pointer-coarse:min-h-11"
              >Try again</a
            >
          </app-admin-alert>
        </div>
      } @else if (offlineWithoutAnswer()) {
        <div class="px-4 py-4 md:px-5">
          <app-offline-line text="Your minors show when you're connected." />
        </div>
      } @else if (minors.value() === undefined) {
        <p role="status" class="sr-only">Loading your minors.</p>
        <div aria-hidden="true" class="divide-y divide-border">
          @for (placeholder of placeholders; track placeholder) {
            <div class="flex min-h-16 items-center px-4 py-3.5 pointer-coarse:min-h-18 md:px-5">
              <div hlmSkeleton class="h-4 w-40 max-w-full rounded-md"></div>
            </div>
          }
        </div>
      } @else if (minors.value()?.length === 0) {
        <div class="flex flex-col items-center px-6 py-10 text-center">
          <span
            class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
            ><ng-icon name="lucideUserRound" class="text-xl" aria-hidden="true"
          /></span>
          <p class="mt-4 font-medium">No minors saved yet</p>
          <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
            Add each minor you’re responsible for, and choose them when you register for a camp or
            training. Only their name is stored.
          </p>
        </div>
      } @else {
        <ul id="minors-list" role="list" class="divide-y divide-border">
          @for (minor of minors.value(); track minor.minorId) {
            <li
              class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3.5 md:px-5"
            >
              <div class="min-w-0">
                <p data-slot="minor-name" class="font-medium wrap-anywhere">{{ minor.name }}</p>
                <app-saved-notice [change]="rowNotice(minor)" spacing="mt-2" />
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <button
                  #editButton
                  type="button"
                  data-slot="button"
                  aria-haspopup="dialog"
                  [class]="outlineButton"
                  (click)="openForm(minor, editButton)"
                >
                  <ng-icon
                    name="lucidePencil"
                    data-icon="inline-start"
                    aria-hidden="true"
                  />Edit<span class="sr-only"> {{ minor.name }}</span>
                </button>
                <button
                  #removeButton
                  type="button"
                  data-slot="button"
                  aria-haspopup="dialog"
                  [class]="outlineButton"
                  [class.opacity-50]="!online() && removingId() !== minor.minorId"
                  [attr.aria-disabled]="removingId() !== null || !online() ? 'true' : null"
                  (click)="askToRemove(minor, removeButton)"
                >
                  @if (removingId() === minor.minorId) {
                    Removing…
                  } @else {
                    <ng-icon
                      name="lucideTrash2"
                      data-icon="inline-start"
                      aria-hidden="true"
                    />Remove<span class="sr-only"> {{ minor.name }}</span>
                  }
                </button>
              </div>
            </li>
          }
        </ul>
      }
    </section>
    <app-form-panel
      #panel
      panelId="saved-minor"
      [heading]="editing() ? 'Edit minor' : 'Add a minor'"
      [busy]="form()?.saving() ?? false"
    >
      <ng-template>
        <app-minor-form
          headingId="saved-minor-heading"
          [minor]="editing()"
          (saved)="saved($event)"
          (cancelled)="cancelled()"
        />
      </ng-template>
    </app-form-panel>
    <app-ask-first />
  `,
})
export class SavedMinors {
  private readonly injector = inject(Injector);
  private readonly auth = inject(AuthService);
  private readonly cause = injectOfflineCause();
  private readonly removeCall = injectMutation(api.minors.remove);

  protected readonly minors = injectQuery(api.minors.listMine, () =>
    this.auth.convexAuthenticated() ? {} : skipToken,
  );
  protected readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() => [this.minors]);
  protected readonly online = injectOnline();
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly placeholders = [1, 2];
  protected readonly tryAgain = TRY_AGAIN;

  /** The minor in the panel, or `null` while it adds one. */
  protected readonly editing = signal<SavedMinor | null>(null);
  protected readonly removingId = signal<string | null>(null);
  protected readonly notice = signal<SavedChange | null>(null);
  protected readonly failure = signal<{ title: string; description: string } | null>(null);
  private readonly changedRow = signal<{ id: string; change: SavedChange } | null>(null);

  protected readonly form = viewChild(MinorForm);
  private readonly panel = viewChild.required<FormPanel>('panel');
  private readonly askFirst = viewChild.required(AskFirst);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly listNotice = viewChild.required<SavedNotice>('listNotice');
  private readonly failureAlert = viewChild<AdminAlert>('failureAlert');

  protected rowNotice({ minorId }: SavedMinor): SavedChange | null {
    const changed = this.changedRow();
    return changed?.id === minorId ? changed.change : null;
  }

  protected openForm(minor: SavedMinor | null, opener: HTMLElement): void {
    this.clearMessages();
    this.editing.set(minor);
    this.panel().open(opener);
  }

  protected saved({ minorId, name }: SavedMinor): void {
    const wasEdited = this.editing() !== null;
    this.panel().close({
      onClosed: () => {
        if (wasEdited) this.changedRow.set({ id: minorId, change: { saved: 'Name saved.' } });
        else this.notice.set({ saved: `${name} added.` });
      },
    });
  }

  protected cancelled(): void {
    this.panel().close({ whenOpenerGone: () => this.heading().nativeElement.focus() });
  }

  protected askToRemove(minor: SavedMinor, opener: HTMLElement): void {
    if (this.removingId() !== null) return;
    this.askFirst().ask({
      question: {
        icon: 'lucideTrash2',
        heading: `Remove ${minor.name}?`,
        body: 'They leave your account. Their registrations and their places on teams stay.',
        action: 'Remove minor',
      },
      opener,
      run: () => this.remove(minor),
      whenOpenerGone: () => this.heading().nativeElement.focus(),
    });
  }

  private async remove({ minorId, name }: SavedMinor): Promise<void> {
    if (this.removingId() !== null) return;
    this.clearMessages();
    this.removingId.set(minorId);
    try {
      if (!this.online()) throw new ConvexOfflineError(this.cause());
      await this.removeCall.run({ minorId });
      this.notice.set({ saved: `${name} removed.` });
      // The Remove button that had focus goes with its row.
      this.focusAfterRender(() => this.listNotice().focus());
    } catch (failure) {
      this.failure.set(this.removeFailure(name, failure));
      this.focusAfterRender(() => this.failureAlert()?.focus());
    } finally {
      this.removingId.set(null);
    }
  }

  private removeFailure(name: string, failure: unknown) {
    if (failure instanceof ConvexOfflineError) {
      return {
        title: offlineTitle(this.cause(), 'removed'),
        description: "Try again when you're connected.",
      };
    }
    const refusal = minorNameRefusalOf(failure);
    return {
      title: `${name} could not be removed.`,
      description: refusal?.kind === 'text' ? refusal.text : TRY_AGAIN,
    };
  }

  private clearMessages(): void {
    this.notice.set(null);
    this.changedRow.set(null);
    this.failure.set(null);
  }

  /** Focus stays in a panel that was opened while the removal ran. */
  private focusAfterRender(focus: () => void): void {
    afterNextRender(
      () => {
        if (!this.panel().isOpen()) focus();
      },
      { injector: this.injector },
    );
  }
}
