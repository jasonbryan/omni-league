import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCalendarClock,
  lucideCalendarDays,
  lucideCircleCheck,
  lucideCircleDashed,
  lucideGlobe,
  lucideUsers,
} from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import { formatCalendarDate } from '../../../../convex/lib/seasonInput';
import type { api } from '../../core/data/convex';
import { HlmBadge } from '../../ui/badge';
import { OUTLINE_BUTTON } from '../admin/button-classes';
import { ROW_TITLE_LINK } from '../admin/link-classes';
import { injectProgramArchived } from '../admin/program-archived';
import { seasonManagementPath } from '../season-management/season-management-path';
import { seasonDates } from './season-dates';

export type OrganizerSeason = FunctionReturnType<typeof api.seasons.listForOrganizer>[number];

@Component({
  selector: 'app-season-list',
  imports: [HlmBadge, NgIcon, RouterLink],
  providers: [
    provideIcons({
      lucideCalendarClock,
      lucideCalendarDays,
      lucideCircleCheck,
      lucideCircleDashed,
      lucideGlobe,
      lucideUsers,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    <ul [id]="listId()" role="list" class="divide-y divide-border">
      @for (row of seasons(); track row.seasonId) {
        <li
          [id]="'season-' + row.slug"
          class="flex flex-wrap items-start gap-x-3 gap-y-3 px-4 py-3.5 md:px-5"
        >
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <h3 tabindex="-1" class="me-1 font-medium">
                <a [routerLink]="seasonHref(row.slug)" [class]="seasonLink">{{ row.name }}</a>
              </h3>
              @if (row.status === 'published' && !archived()) {
                <span hlmBadge variant="secondary"
                  ><ng-icon
                    name="lucideCircleCheck"
                    data-icon="inline-start"
                    aria-hidden="true"
                  />Published</span
                >
              } @else if (row.status === 'draft') {
                <span hlmBadge variant="outline"
                  ><ng-icon
                    name="lucideCircleDashed"
                    data-icon="inline-start"
                    aria-hidden="true"
                  />Draft</span
                >
              }
            </div>
            <div class="mt-1.5 flex flex-col gap-1">
              <p class="flex items-start gap-1.5 text-sm text-muted-foreground">
                <ng-icon
                  name="lucideCalendarDays"
                  class="mt-0.5 shrink-0 text-base"
                  aria-hidden="true"
                /><span
                  ><span class="sr-only">Dates: </span>{{ dates(row.startDate, row.endDate) }}</span
                >
              </p>
              <p class="flex items-start gap-1.5 text-sm text-muted-foreground">
                <ng-icon
                  name="lucideCalendarClock"
                  class="mt-0.5 shrink-0 text-base"
                  aria-hidden="true"
                /><span>Registration deadline {{ day(row.registrationDeadline) }}</span>
              </p>
              <p class="flex items-start gap-1.5 text-sm text-muted-foreground">
                <ng-icon
                  name="lucideUsers"
                  class="mt-0.5 shrink-0 text-base"
                  aria-hidden="true"
                /><span>{{ row.formatName }} · at least {{ row.minimumRosterSize }} players</span>
              </p>
            </div>
          </div>
          @if (publishable() && row.status !== 'published') {
            <button
              type="button"
              data-slot="button"
              aria-haspopup="dialog"
              [attr.data-season-id]="row.seasonId"
              [class]="outlineButton"
              (click)="publish.emit(row)"
            >
              <ng-icon name="lucideGlobe" data-icon="inline-start" aria-hidden="true" />Publish<span
                class="sr-only"
              >
                {{ row.name }}</span
              >
            </button>
          }
        </li>
      }
    </ul>
  `,
})
export class SeasonList {
  readonly listId = input.required<string>();
  readonly seasons = input.required<readonly OrganizerSeason[]>();
  readonly orgSlug = input.required<string>();
  readonly leagueSlug = input.required<string>();
  readonly publishable = input.required<boolean>();
  readonly publish = output<OrganizerSeason>();

  protected readonly archived = injectProgramArchived();
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly seasonLink = ROW_TITLE_LINK;
  protected readonly dates = seasonDates;
  protected readonly day = formatCalendarDate;

  protected seasonHref(slug: string): string {
    return seasonManagementPath(this.orgSlug(), this.leagueSlug(), slug);
  }
}
