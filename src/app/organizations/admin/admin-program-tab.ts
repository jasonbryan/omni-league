import {
  ChangeDetectionStrategy,
  Component,
  computed,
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
import { HlmBadge } from '../../ui/badge';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { ADD_COACH_FRAGMENT } from './add-coach-landing';
import { AdminAlert } from './admin-alert';
import { injectPublishableType } from './publishable-type';
import { AdminContext, bindAdminTitle } from './admin-context';
import { injectAdminTabOffline } from './admin-tab-offline';
import { NotSavedView } from '../../offline/not-saved-view';
import { adminPath } from './admin-path';
import { PRIMARY_BUTTON } from './button-classes';
import { CreatePanel, type CreatedProgram } from './create-panel';
import { ProgramCreateForm } from './program-create-form';
import { PROGRAM_NOUNS } from './program-nouns';
import { ProgramTab } from './program-tab';
import { NOTICE_LINK, ROW_TITLE_LINK } from './link-classes';

@Component({
  selector: 'app-admin-program-tab',
  imports: [
    NotSavedView,
    AdminAlert,
    CreatePanel,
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
        <button
          #createButton
          type="button"
          data-slot="button"
          aria-haspopup="dialog"
          [class]="primaryButton"
          (click)="startCreate()"
        >
          <ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Create a
          {{ nouns.one }}
        </button>
      </div>
      <section
        [attr.aria-labelledby]="tab.section + '-heading'"
        hlmCard
        size="bare"
        class="mt-6 overflow-hidden"
      >
        <div
          class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
        >
          <h2 [id]="tab.section + '-heading'" class="font-semibold">
            {{ tab.text.listHeading }}
          </h2>
        </div>
        @if (created(); as created) {
          <div class="border-b border-border px-4 py-3 md:px-5">
            <app-admin-alert
              kind="success"
              [title]="created.name + ' created.'"
              description="It’s a draft, so only your staff see it."
              ><a
                [routerLink]="tab.programPath(created.slug)"
                [fragment]="tab.text.nextStep.fragment"
                [class]="noticeLink"
                >{{ tab.text.nextStep.label }}</a
              >
              <a
                [routerLink]="tab.programPath(created.slug)"
                [fragment]="addCoachFragment"
                [class]="noticeLink + ' ms-3'"
                >Add a coach</a
              ></app-admin-alert
            >
          </div>
        }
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
      <app-create-panel
        [kind]="tab.kind"
        [noun]="nouns.one"
        [locations]="locations()"
        [locationsFailed]="locationsFailed()"
        [locationsPath]="locationsPath()"
        [opener]="createButton"
        [busy]="createForm()?.saving() ?? false"
      >
        <ng-template>
          <app-program-create-form
            [organizationId]="organization.organizationId"
            [organizationName]="organization.name"
            [locations]="locations()!"
            (created)="programCreated($event)"
          />
        </ng-template>
      </app-create-panel>
    }
  `,
})
export class AdminProgramTab {
  protected readonly tab = inject(ProgramTab);
  protected readonly nouns = PROGRAM_NOUNS[this.tab.kind];
  private readonly context = inject(AdminContext);

  protected readonly organization = this.context.organization;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly noticeLink = NOTICE_LINK;
  protected readonly addCoachFragment = ADD_COACH_FRAGMENT;
  protected readonly placeholders = [1, 2, 3];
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
  protected readonly locationsPath = computed(() => adminPath(this.context.slug(), 'locations'));

  private readonly createPanel = viewChild(CreatePanel);
  protected readonly createForm = viewChild(ProgramCreateForm);
  protected readonly created = signal<CreatedProgram | null>(null);

  protected readonly offline = injectAdminTabOffline({
    section: this.tab.section,
    queries: () => [this.tab.list, this.locationList],
  });

  constructor() {
    bindAdminTitle(this.tab.title, { offline: this.offline.shown });
  }

  protected startCreate(): void {
    this.created.set(null);
    this.createPanel()?.open();
  }

  protected programCreated(program: CreatedProgram): void {
    this.createPanel()?.created(() => this.created.set(program));
  }
}
