import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  TemplateRef,
  afterNextRender,
  computed,
  contentChild,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideGlobe, lucideMapPin, lucideUsers } from '@ng-icons/lucide';
import { mayInProgram } from '../../../../convex/lib/permissions';
import { programTypeClosedNote } from '../../../../convex/lib/programTypesOpen';
import { PageTitle } from '../../core/page-title';
import { NotFoundView } from '../../not-found/not-found-view';
import { ServerErrorView } from '../../server-error/server-error-view';
import { HlmBadge } from '../../ui/badge';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { publicProgramNames } from '../public-program/public-program-names';
import { publicProgramPath } from '../public-program/public-program-path';
import { AdminAlert } from './admin-alert';
import { ArchiveProgram } from './archive-program';
import { ArchivedNotice } from './archived-notice';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import type { ManagedCamp } from './camp-context';
import { injectProgramArchived } from './program-archived';
import { ProgramBreadcrumb } from './program-breadcrumb';
import { ProgramNoAccess } from './program-no-access';
import { PROGRAM_NOUNS, type PlacesProgramType } from './program-nouns';
import { ProgramStatusBadge } from './program-status-badge';
import { PublishProgramDialog } from './publish-program-dialog';
import type { ManagedTraining } from './training-context';
import type { PaymentsViewer } from './payments-viewer';

const STAFF_ONLY = 'Only your staff can see it.';
const DRAFT_DESCRIPTION = `${STAFF_ONLY} Publish it to put its page online.`;

/**
 * The management page of a program type with places: its heading, publishing, details, and the views it shows when it cannot be
 * managed. The page that uses it gives the sections under Details, and the details that only its type has, as templates.
 */
@Component({
  selector: 'app-program-frame',
  imports: [
    AdminAlert,
    ArchiveProgram,
    ArchivedNotice,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    NgIcon,
    NgTemplateOutlet,
    NotFoundView,
    ProgramBreadcrumb,
    ProgramNoAccess,
    ProgramStatusBadge,
    PublishProgramDialog,
    RouterLink,
    ServerErrorView,
  ],
  providers: [
    provideIcons({
      lucideGlobe,
      lucideMapPin,
      lucideUsers,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @switch (state()) {
      @case ('ready') {
        @if (program(); as program) {
          <div class="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
            <app-program-breadcrumb
              [programType]="programType()"
              [role]="program.role"
              [organizationName]="program.organization.name"
              [organizationSlug]="program.organization.slug"
              [name]="program.name"
              [slug]="program.slug"
            />
            <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
              <div class="min-w-0">
                <h1
                  class="mt-1 text-2xl font-semibold tracking-tight text-balance wrap-anywhere md:text-3xl"
                >
                  {{ program.name }}
                </h1>
                <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <app-program-status-badge [status]="program.status" />
                  <span hlmBadge variant="muted">{{ program.sportName }}</span>
                </div>
              </div>
              <div class="flex flex-col items-start gap-1.5 md:items-end">
                <div class="flex flex-wrap items-center gap-2">
                  <app-archive-program
                    [programType]="programType()"
                    [program]="program"
                    [notice]="archivedNotice"
                    (opened)="published.set(false)"
                  />
                  @if (program.status === 'published') {
                    <a
                      [routerLink]="publicPath()"
                      [state]="names()"
                      data-slot="button"
                      [class]="outlineButton"
                      ><ng-icon
                        name="lucideGlobe"
                        data-icon="inline-start"
                        aria-hidden="true"
                      />View public page</a
                    >
                  } @else if (mayChange() && !publishClosed()) {
                    <button
                      #publishButton
                      type="button"
                      data-slot="button"
                      aria-haspopup="dialog"
                      [class]="primaryButton"
                      [class.opacity-50]="unready()"
                      [attr.aria-disabled]="unready() ? 'true' : null"
                      [attr.aria-describedby]="unready() ? 'publish-hint' : null"
                      (click)="publish()"
                    >
                      <ng-icon
                        name="lucideGlobe"
                        data-icon="inline-start"
                        aria-hidden="true"
                      />Publish
                    </button>
                  }
                </div>
                @if (mayChange() && program.status === 'draft' && !publishClosed() && unready()) {
                  <p id="publish-hint" class="text-sm text-muted-foreground">
                    {{ unreadyHint() }}
                  </p>
                }
              </div>
            </div>
            <app-archived-notice
              #archivedNotice
              [programType]="programType()"
              [program]="program"
            />
            @if (published() && program.status !== 'archived') {
              <app-admin-alert
                #publishedNotice
                class="mt-6"
                kind="success"
                [title]="program.name + ' is published.'"
                description="Its page is public now."
                ><a [routerLink]="publicPath()" [state]="names()"
                  >View public page</a
                ></app-admin-alert
              >
            } @else if (program.status === 'draft') {
              <app-admin-alert
                class="mt-6"
                kind="info"
                [title]="'This ' + noun() + ' is a draft'"
                [description]="draftDescription()"
              />
            }
            <section
              id="details"
              aria-labelledby="details-heading"
              hlmCard
              size="bare"
              class="mt-6 overflow-hidden"
            >
              <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
                <h2 id="details-heading" class="font-semibold">Details</h2>
              </div>
              <dl class="grid py-1.5 sm:grid-cols-2">
                <div class="px-4 py-2.5 md:px-5">
                  <dt class="flex items-center gap-2 text-sm text-muted-foreground">
                    <ng-icon name="lucideUsers" class="shrink-0 text-base" aria-hidden="true" />{{
                      agesLabel()
                    }}
                  </dt>
                  <dd class="mt-1 font-medium">{{ ages() }}</dd>
                </div>
                @if (program.locations.length) {
                  <div class="px-4 py-2.5 md:px-5">
                    <dt class="flex items-center gap-2 text-sm text-muted-foreground">
                      <ng-icon
                        name="lucideMapPin"
                        class="shrink-0 text-base"
                        aria-hidden="true"
                      />{{ program.locations.length === 1 ? 'Location' : 'Locations' }}
                    </dt>
                    @for (location of program.locations; track location.name) {
                      <dd class="mt-1">
                        <span class="font-medium wrap-anywhere">{{ location.name }}</span>
                        <span class="block text-sm wrap-anywhere text-muted-foreground">{{
                          location.address
                        }}</span>
                      </dd>
                    }
                  </div>
                }
                <ng-container [ngTemplateOutlet]="detailsAfterLocations() ?? null" />
              </dl>
            </section>
            <ng-container [ngTemplateOutlet]="sections()" />
          </div>
          <app-publish-program-dialog
            [programType]="programType()"
            [paymentsViewer]="paymentsViewer()"
            (dismissed)="publishDismissed($event)"
          />
        }
      }
      @case ('loading') {
        <div class="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
          <p role="status" class="sr-only">Loading the {{ noun() }}.</p>
          <div hlmSkeleton aria-hidden="true" class="rounded-md h-4 w-56 max-w-full"></div>
          <div hlmSkeleton aria-hidden="true" class="rounded-md mt-3 h-8 w-64 max-w-full"></div>
          <div hlmSkeleton aria-hidden="true" class="rounded-md mt-3 h-5 w-40"></div>
          <div aria-hidden="true" hlmCard size="bare" class="mt-6 overflow-hidden">
            <div class="border-b border-border px-4 py-3 md:px-5">
              <div hlmSkeleton aria-hidden="true" class="rounded-md h-5 w-24"></div>
            </div>
            <div class="grid py-1.5 sm:grid-cols-2">
              @for (row of detailRows; track row) {
                <div class="px-4 py-2.5 md:px-5">
                  <div hlmSkeleton aria-hidden="true" class="rounded-md h-3.5 w-24"></div>
                  <div
                    hlmSkeleton
                    aria-hidden="true"
                    class="rounded-md mt-2 h-4 w-48 max-w-full"
                  ></div>
                </div>
              }
            </div>
          </div>
        </div>
      }
      @case ('forbidden') {
        <app-program-no-access [programType]="programType()" />
      }
      @case ('not-found') {
        <app-not-found-view />
      }
      @default {
        <app-server-error-view [retryHref]="retryHref()" />
      }
    }
  `,
})
export class ProgramFrame {
  readonly programType = input.required<PlacesProgramType>();
  readonly state = input.required<'loading' | 'ready' | 'not-found' | 'forbidden' | 'error'>();
  readonly program = input.required<ManagedCamp | ManagedTraining | null>();
  readonly agesLabel = input.required<string>();
  readonly ages = input.required<string>();
  readonly retryHref = input.required<string>();
  readonly publishClosed = input.required<boolean>();
  /** True while the program has nothing to register for, so it cannot be published. */
  readonly unready = input.required<boolean>();
  readonly unreadyHint = input.required<string>();
  readonly paymentsViewer = input.required<PaymentsViewer>();
  readonly publishProgram = input.required<(() => Promise<unknown>) | null>();

  protected readonly detailsAfterLocations = contentChild('detailsAfterLocations', {
    read: TemplateRef,
  });
  protected readonly sections = contentChild.required('sections', { read: TemplateRef });

  private readonly injector = inject(Injector);
  private readonly pageTitle = inject(PageTitle);

  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly detailRows = [1, 2];
  protected readonly noun = computed(() => PROGRAM_NOUNS[this.programType()].one);
  protected readonly mayManage = computed(() => mayInProgram(this.program()?.role, 'manage'));
  private readonly archived = injectProgramArchived();
  protected readonly mayChange = computed(() => this.mayManage() && !this.archived());
  protected readonly draftDescription = computed(() => {
    if (!this.mayManage()) return STAFF_ONLY;
    return this.publishClosed() ? programTypeClosedNote(this.programType()) : DRAFT_DESCRIPTION;
  });
  protected readonly publicPath = computed(() => {
    const program = this.program();
    return program
      ? publicProgramPath(this.programType(), program.organization.slug, program.slug)
      : '';
  });
  protected readonly names = computed(() => {
    const program = this.program();
    return program
      ? publicProgramNames(this.programType(), program.organization, program)
      : undefined;
  });

  private readonly publishButton = viewChild<ElementRef<HTMLButtonElement>>('publishButton');
  private readonly publishDialog = viewChild(PublishProgramDialog);
  private readonly publishedNotice = viewChild<AdminAlert>('publishedNotice');

  protected readonly published = signal(false);
  private readonly archiveProgram = viewChild(ArchiveProgram);
  readonly dialogOpen = computed(
    () => (this.publishDialog()?.isOpen() ?? false) || (this.archiveProgram()?.isOpen() ?? false),
  );

  constructor() {
    // The no-access and not-found views set their own title.
    effect(() => {
      const program = this.program();
      if (program) this.pageTitle.set([program.name, program.organization.name]);
    });
  }

  protected publish(): void {
    const program = this.program();
    const publish = this.publishProgram();
    if (!program || !publish || this.unready()) return;
    this.published.set(false);
    this.publishDialog()?.open({ name: program.name, publish });
  }

  /** A published program moves focus to the status, because the button that had it is gone; a dialog that was cancelled puts focus back on Publish. */
  protected publishDismissed(outcome: { published: boolean }): void {
    if (outcome.published) {
      this.published.set(true);
      afterNextRender(() => this.publishedNotice()?.focus(), { injector: this.injector });
      return;
    }
    afterNextRender(() => this.publishButton()?.nativeElement.focus(), {
      injector: this.injector,
    });
  }
}
