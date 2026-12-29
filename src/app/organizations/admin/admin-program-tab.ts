import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCalendarDays,
  lucideCircleCheck,
  lucideCircleDashed,
  lucideMapPin,
  lucideMapPinOff,
  lucidePlus,
  lucideDumbbell,
  lucideTent,
  lucideUserRound,
  lucideUsers,
} from '@ng-icons/lucide';
import {
  DRAFTS_STAY_OPEN,
  programTypeClosedReason,
  programTypeClosedTitle,
} from '../../../../convex/lib/programTypesOpen';
import { api, injectQuery, skipToken } from '../../core/data/convex';
import { keepFocusWhenAlertGoes } from '../../core/replaced-focus';
import { isPlainClick } from '../../shell/follow-link';
import { HlmBadge } from '../../ui/badge';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { AdminAlert } from './admin-alert';
import { injectPublishableType } from './publishable-type';
import { AdminContext, bindAdminTitle } from './admin-context';
import { injectAdminTabOffline } from './admin-tab-offline';
import { NotSavedView } from '../../offline/not-saved-view';
import { adminPath } from './admin-path';
import { OUTLINE_BUTTON } from './button-classes';
import { ProgramCreateForm } from './program-create-form';
import { PROGRAM_NOUNS } from './program-nouns';
import { ProgramTab } from './program-tab';
import { CreateFormLanding } from './create-form-landing';
import { ROW_TITLE_LINK } from './link-classes';
import { injectSectionJump } from './section-jump';

const NAME_THEN_GO_TO_LOCATIONS_THEN_ALERT = ['#name', 'a[href]', '[data-slot="alert"]'];

@Component({
  selector: 'app-admin-program-tab',
  imports: [
    NotSavedView,
    AdminAlert,
    ProgramCreateForm,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    NgIcon,
    RouterLink,
  ],
  providers: [
    provideIcons({
      lucideCalendarDays,
      lucideCircleCheck,
      lucideCircleDashed,
      lucideMapPin,
      lucideMapPinOff,
      lucidePlus,
      lucideDumbbell,
      lucideTent,
      lucideUserRound,
      lucideUsers,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'offline.hostClass()' },
  template: `
    @if (offline.shown()) {
      <app-not-saved-view body="signedIn" [retryHref]="offline.retryHref()" />
    } @else if (organization(); as organization) {
      <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div class="min-w-0">
          <p class="text-sm font-medium text-muted-foreground">{{ organization.name }}</p>
          <h1 class="mt-1 text-2xl font-semibold tracking-tight text-balance md:text-3xl">
            {{ tab.title }}
          </h1>
          <p class="mt-2 max-w-2xl text-sm text-muted-foreground">
            {{ tab.text.intro }} Drafts are visible only to your staff.
          </p>
        </div>
        <!-- The fragment link is explicit: a bare fragment would resolve against <base href="/"> to the home page. -->
        <a [href]="createPath()" data-slot="button" [class]="jumpClass" (click)="jumpToForm($event)"
          ><ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Create a
          {{ nouns.one }}</a
        >
      </div>
      <div class="mt-6 grid items-start gap-4 md:gap-6 lg:grid-cols-3">
        <section
          [attr.aria-labelledby]="tab.section + '-heading'"
          hlmCard
          size="bare"
          class="overflow-hidden lg:col-span-2"
        >
          <div
            class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
          >
            <h2 [id]="tab.section + '-heading'" class="font-semibold">
              {{ tab.text.listHeading }}
            </h2>
          </div>
          @if (failed()) {
            <div class="px-4 py-4 md:px-5">
              <app-admin-alert
                kind="error"
                [title]="'The ' + nouns.many + ' could not be loaded.'"
                description="Check your connection and try again."
              />
            </div>
          } @else if (rows(); as rows) {
            @if (closed()) {
              <div class="px-4 pt-4 md:px-5">
                <app-admin-alert
                  kind="info"
                  [title]="closedTitle"
                  [description]="closedDescription"
                />
              </div>
            }
            @if (rows.length > 0) {
              <ul [id]="tab.section + '-list'" role="list" class="divide-y divide-border">
                @for (row of rows; track row.id) {
                  <li class="px-4 py-3.5 md:px-5">
                    <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                      <h3 class="me-1 font-medium">
                        <a [routerLink]="tab.programPath(row.slug)" [class]="rowLink">{{
                          row.name
                        }}</a>
                      </h3>
                      @if (row.status === 'published') {
                        <span hlmBadge variant="secondary"
                          ><ng-icon
                            name="lucideCircleCheck"
                            data-icon="inline-start"
                            aria-hidden="true"
                          />Published</span
                        >
                      } @else {
                        <span hlmBadge variant="outline"
                          ><ng-icon
                            name="lucideCircleDashed"
                            data-icon="inline-start"
                            aria-hidden="true"
                          />Draft</span
                        >
                      }
                    </div>
                    <p class="mt-1.5 flex items-start gap-1.5 text-sm text-muted-foreground">
                      <ng-icon
                        name="lucideUsers"
                        class="mt-0.5 shrink-0 text-base"
                        aria-hidden="true"
                      /><span data-slot="ages">{{ row.ages }}</span>
                    </p>
                    <p class="mt-1 flex items-start gap-1.5 text-sm text-muted-foreground">
                      <ng-icon
                        [name]="row.detail.icon"
                        class="mt-0.5 shrink-0 text-base"
                        aria-hidden="true"
                      /><span [attr.data-slot]="row.detail.slot">{{ row.detail.text }}</span>
                    </p>
                  </li>
                }
              </ul>
            } @else {
              <div class="flex flex-col items-center px-6 py-10 text-center">
                <span
                  class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                  ><ng-icon [name]="tab.icon" class="text-xl" aria-hidden="true"
                /></span>
                <p class="mt-4 font-medium">{{ tab.text.emptyTitle }}</p>
                <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                  {{ tab.text.emptyDescription }}
                </p>
              </div>
            }
          } @else {
            <p role="status" class="sr-only">Loading the {{ nouns.many }}.</p>
            <div aria-hidden="true" class="divide-y divide-border">
              @for (placeholder of placeholders; track placeholder) {
                <div class="flex gap-3 px-4 py-3.5 md:px-5">
                  <div class="flex-1">
                    <div hlmSkeleton class="rounded-md h-4 w-48 max-w-full"></div>
                    <div hlmSkeleton class="rounded-md mt-2 h-3.5 w-64 max-w-full"></div>
                  </div>
                </div>
              }
            </div>
          }
        </section>
        <section
          #createSection
          [id]="'create-' + tab.kind"
          tabindex="-1"
          [attr.aria-labelledby]="'create-' + tab.kind + '-heading'"
          hlmCard
          size="bare"
          class="overflow-clip focus:outline-none"
        >
          <div
            class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
          >
            <h2 [id]="'create-' + tab.kind + '-heading'" class="font-semibold">
              Create a {{ nouns.one }}
            </h2>
          </div>
          @if (locations(); as locations) {
            @if (locations.length > 0) {
              <app-program-create-form
                [organizationId]="organization.organizationId"
                [organizationName]="organization.name"
                [locations]="locations"
              />
            } @else {
              <div class="flex flex-col items-center px-6 py-10 text-center">
                <span
                  class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                  ><ng-icon name="lucideMapPinOff" class="text-xl" aria-hidden="true"
                /></span>
                <p class="mt-4 font-medium">Add a location first</p>
                <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                  Every {{ nouns.one }} is held at one or more of your locations.
                </p>
                <div class="mt-5">
                  <a [routerLink]="locationsPath()" data-slot="button" [class]="outlineButton"
                    ><ng-icon name="lucideMapPin" data-icon="inline-start" aria-hidden="true" />Go
                    to Locations</a
                  >
                </div>
              </div>
            }
          } @else if (locationsFailed()) {
            <div class="px-4 py-4 md:px-5">
              <app-admin-alert
                #locationsAlert
                kind="error"
                title="The locations could not be loaded."
                description="Check your connection and try again."
              />
            </div>
          }
          @if (skeletonShown()) {
            <p role="status" class="sr-only">Loading the locations.</p>
            <div aria-hidden="true" class="px-4 py-4 md:px-5 md:py-5">
              <div class="flex flex-col gap-5">
                @for (field of skeletonFields; track field) {
                  <div class="flex flex-col gap-2">
                    <div class="flex h-5 items-center">
                      <div hlmSkeleton class="rounded-md h-3.5 w-16"></div>
                    </div>
                    <div
                      hlmSkeleton
                      data-slot="skeleton-input"
                      class="h-9 w-full rounded-lg pointer-coarse:h-11"
                    ></div>
                  </div>
                }
              </div>
            </div>
          }
        </section>
      </div>
    }
  `,
})
export class AdminProgramTab {
  protected readonly tab = inject(ProgramTab);
  protected readonly nouns = PROGRAM_NOUNS[this.tab.kind];
  private readonly context = inject(AdminContext);
  private readonly injector = inject(Injector);
  private readonly landing = inject(CreateFormLanding);

  protected readonly organization = this.context.organization;
  protected readonly jumpClass = `${OUTLINE_BUTTON} lg:hidden`;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly placeholders = [1, 2, 3];
  protected readonly skeletonFields = [1, 2, 3];
  protected readonly rowLink = ROW_TITLE_LINK;

  private readonly locationList = injectQuery(api.locations.listForAdmin, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  private readonly publishable = injectPublishableType(this.tab.kind);
  protected readonly closed = this.publishable.closed;
  protected readonly closedTitle = programTypeClosedTitle(this.tab.kind);
  protected readonly closedDescription = `${programTypeClosedReason(this.tab.kind)} ${DRAFTS_STAY_OPEN}`;
  // The list waits for the answer, so the note never pushes the rows down when it arrives.
  protected readonly rows = computed(() =>
    this.publishable.waiting() ? undefined : this.tab.rows(),
  );
  protected readonly failed = computed(() => this.tab.list.error() !== undefined);
  protected readonly locations = computed(() => this.locationList.value());
  protected readonly locationsFailed = computed(() => this.locationList.error() !== undefined);
  private readonly locationsLoading = computed(
    () => this.locations() === undefined && !this.locationsFailed(),
  );
  protected readonly createPath = computed(
    () => `${adminPath(this.context.slug(), this.tab.section)}#create-${this.tab.kind}`,
  );
  protected readonly locationsPath = computed(() => adminPath(this.context.slug(), 'locations'));

  private readonly createSection = viewChild<ElementRef<HTMLElement>>('createSection');
  private readonly locationsAlertHost = viewChild<unknown, ElementRef<HTMLElement>>(
    'locationsAlert',
    { read: ElementRef },
  );
  private readonly sectionJump = injectSectionJump((section) => {
    for (const selector of NAME_THEN_GO_TO_LOCATIONS_THEN_ALERT) {
      const target = section.querySelector<HTMLElement>(selector);
      if (target) return target;
    }
    return null;
  });

  protected readonly skeletonShown = signal(true);

  protected readonly offline = injectAdminTabOffline({
    section: this.tab.section,
    queries: () => [this.tab.list, this.locationList],
  });

  constructor() {
    bindAdminTitle(this.tab.title, { offline: this.offline.shown });
    effect(() => this.landOnceItsTargetRenders());
    keepFocusWhenAlertGoes(
      () => this.locationsAlertHost()?.nativeElement,
      () => this.createSection()?.nativeElement,
    );
    // WebKit moves the scroll when the content's arrival and the skeleton's removal reach the same
    // layout, so the skeleton goes one render later, after a layout with both in the page.
    afterRenderEffect({
      earlyRead: () => {
        if (!this.locationsLoading()) this.createSection()?.nativeElement.getBoundingClientRect();
      },
      write: () => this.skeletonShown.set(this.locationsLoading()),
    });
  }

  private landOnceItsTargetRenders(): void {
    if (!this.landing.pending() || this.locationsLoading()) return;
    const section = this.createSection()?.nativeElement;
    if (!section) return;
    this.landing.settle();
    afterNextRender(() => this.sectionJump.jump(section), { injector: this.injector });
  }

  protected jumpToForm(event: MouseEvent): void {
    if (!isPlainClick(event)) return;
    const section = this.createSection()?.nativeElement;
    if (!section) return;
    event.preventDefault();
    this.sectionJump.jump(section);
  }
}
