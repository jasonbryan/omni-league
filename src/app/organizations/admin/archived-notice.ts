import {
  ChangeDetectionStrategy,
  Component,
  afterRenderEffect,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
  Injector,
  afterNextRender,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArchiveRestore } from '@ng-icons/lucide';
import { comingAutoArchiveDay, nextAutoArchiveRunAt } from '../../../../convex/lib/autoArchive';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import type { ProgramType } from '../../../../convex/lib/programs';
import { dateAtUtcMinus12 } from '../../../../convex/lib/registration';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { injectNowAtDeadlines } from '../../core/now-at-deadlines';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import type { ArchivableProgram } from './archive-program';
import { OUTLINE_BUTTON } from './button-classes';
import { formatShortDate } from './format-day';
import { PROGRAM_NOUNS } from './program-nouns';

const AUTOMATICALLY = 'It was archived automatically a week after it finished.';
const ARCHIVED = 'It’s off your public page, and nobody can register for it or change it.';

/** What a program's page says about archiving: the day it will be archived by itself, that it is archived, with Restore for an owner or admin, and that it is restored. */
@Component({
  selector: 'app-archived-notice',
  imports: [AdminAlert, AdminOfflineAlert, HlmSpinner, NgIcon],
  providers: [provideIcons({ lucideArchiveRestore })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block empty:hidden' },
  template: `
    @if (archived()) {
      <app-admin-alert
        #notice
        class="mt-6"
        kind="info"
        [title]="'This ' + noun() + ' is archived'"
        [description]="description()"
      >
        @if (mayRestore()) {
          <div class="mt-3">
            <button
              type="button"
              data-slot="button"
              [class]="outlineButton"
              [class.opacity-50]="!online() && !restoring()"
              [attr.aria-disabled]="restoring() || !online() ? 'true' : null"
              (click)="restore()"
            >
              @if (restoring()) {
                <hlm-spinner data-icon="inline-start" />Restoring…
              } @else {
                <ng-icon
                  name="lucideArchiveRestore"
                  data-icon="inline-start"
                  aria-hidden="true"
                />Restore
              }
            </button>
          </div>
        }
      </app-admin-alert>
      @if (failure() === 'offline') {
        <app-admin-offline-alert #failureAlert class="mt-3" [description]="offlineDescription()" />
      } @else if (failure() === 'failed') {
        <app-admin-alert
          #failureAlert
          class="mt-3"
          kind="error"
          [title]="'The ' + noun() + ' could not be restored.'"
          description="Check your connection and try again."
        />
      }
    } @else if (restored()) {
      <app-admin-alert
        #notice
        class="mt-6"
        kind="success"
        [title]="program().name + ' is restored.'"
        [description]="
          program().status === 'published'
            ? 'It’s published again, and its page is public.'
            : 'It’s a draft, as it was before.'
        "
      />
    }
    @if (autoArchiveDay(); as day) {
      <p data-slot="auto-archive" class="mt-6 text-sm text-muted-foreground">
        This {{ noun() }} has ended. It will be archived on {{ day }}.
      </p>
    }
  `,
})
export class ArchivedNotice {
  readonly programType = input.required<ProgramType>();
  readonly program = input.required<ArchivableProgram>();

  private readonly injector = inject(Injector);
  private readonly restoreCall = injectMutation(api.programs.restore);
  protected readonly online = injectOnline();

  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly noun = computed(() => PROGRAM_NOUNS[this.programType()].one);
  protected readonly archived = computed(() => this.program().status === 'archived');
  protected readonly mayRestore = computed(() =>
    mayInOrganization(this.program().role, 'manageOrganization'),
  );
  protected readonly description = computed(() =>
    [
      ...(this.program().archivedAutomatically ? [AUTOMATICALLY] : []),
      ARCHIVED,
      ...(this.mayRestore() ? [] : ['An owner or admin can restore it.']),
    ].join(' '),
  );

  // Every run can change the line: the program has ended by then, or the run has missed it.
  private readonly now = injectNowAtDeadlines(() => [nextAutoArchiveRunAt(Date.now())]);
  protected readonly autoArchiveDay = computed(() => {
    const { autoArchive } = this.program();
    const now = this.now();
    if (!autoArchive || autoArchive.lastDay >= dateAtUtcMinus12(now)) return null;
    return formatShortDate(comingAutoArchiveDay(autoArchive.finishDay, now));
  });

  protected readonly offlineDescription = computed(
    () => `The ${this.noun()} is still archived. Try again when you're connected.`,
  );

  private readonly programId = computed(() => this.program().programId);
  protected readonly restoring = signal(false);
  protected readonly restored = linkedSignal({ source: this.programId, computation: () => false });
  protected readonly failure = linkedSignal<string, 'offline' | 'failed' | null>({
    source: this.programId,
    computation: () => null,
  });

  private readonly notice = viewChild<AdminAlert>('notice');
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');
  private readonly focusOnce = signal<'archived' | 'restored' | null>(null);

  constructor() {
    // The program's new state can arrive after the answer that asked for the focus.
    afterRenderEffect(() => {
      const notice = this.notice();
      if (!notice || this.focusOnce() !== (this.archived() ? 'archived' : 'restored')) return;
      this.focusOnce.set(null);
      notice.focus();
    });
  }

  focusOnceArchived(): void {
    this.focusOnce.set('archived');
  }

  clear(): void {
    this.restored.set(false);
  }

  protected async restore(): Promise<void> {
    if (this.restoring()) return;
    this.failure.set(null);
    if (!this.online()) return this.fail('offline');
    this.restoring.set(true);
    try {
      await this.restoreCall.run({ programId: this.programId() });
      this.restored.set(true);
      this.focusOnce.set('restored');
    } catch (failure) {
      this.fail(failure instanceof ConvexOfflineError ? 'offline' : 'failed');
    } finally {
      this.restoring.set(false);
    }
  }

  private fail(kind: 'offline' | 'failed'): void {
    this.failure.set(kind);
    afterNextRender(() => this.failureAlert()?.focus(), { injector: this.injector });
  }
}
