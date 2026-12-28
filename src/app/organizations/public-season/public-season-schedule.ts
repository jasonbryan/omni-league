import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCalendarDays, lucideCircleAlert } from '@ng-icons/lucide';
import { formatGameTime } from '../../../../convex/lib/leagueGameInput';
import { keepFocusWhenAlertGoes } from '../../core/replaced-focus';
import { HlmAlertImports } from '../../ui/alert';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { scheduleDays } from '../league/schedule-days';
import { poolGameResultText } from '../public-tournament/public-pool-text';
import { SCHEDULE_FRAGMENT } from './public-season-landing';
import type { PublicSeasonScheduleView } from './public-season-view';

type Game = Extract<PublicSeasonScheduleView, { state: 'answered' }>['games'][number];

const DAY = 'border-b border-border bg-muted px-4 py-2 text-sm font-medium md:px-5';
const GAME = 'flex gap-4 px-4 py-3.5 md:px-5';
const TIME = 'w-20 shrink-0 tabular-nums';

@Component({
  selector: 'app-public-season-schedule',
  imports: [HlmAlertImports, HlmCard, HlmSkeleton, NgIcon],
  providers: [provideIcons({ lucideCalendarDays, lucideCircleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block', '[attr.data-page-loading]': 'view().state === "loading" ? "" : null' },
  template: `
    <section
      #section
      [id]="fragment"
      tabindex="-1"
      aria-labelledby="schedule-heading"
      hlmCard
      size="bare"
      class="scroll-mt-20 overflow-hidden focus:outline-none"
    >
      <div class="border-b border-border px-4 py-3 md:px-5">
        <h2 id="schedule-heading" class="font-semibold">Schedule</h2>
      </div>
      @switch (view().state) {
        @case ('answered') {
          @for (day of days(); track day.date) {
            <div class="border-b border-border last:border-b-0">
              <h3 class="${DAY}">
                <time [attr.datetime]="day.date">{{ day.heading }}</time>
              </h3>
              <ul role="list" class="divide-y divide-border">
                @for (game of day.games; track $index) {
                  <li class="${GAME}">
                    <time [attr.datetime]="game.startTime" class="${TIME}">{{
                      time(game.startTime)
                    }}</time>
                    <div class="min-w-0">
                      <p class="font-medium wrap-anywhere">
                        {{ game.teamAName }} v {{ game.teamBName }}
                      </p>
                      @if (result(game); as result) {
                        <p data-slot="game-result" class="text-sm wrap-anywhere">{{ result }}</p>
                      }
                      <p class="text-sm wrap-anywhere text-muted-foreground">
                        {{ game.locationName }}
                      </p>
                    </div>
                  </li>
                }
              </ul>
            </div>
          } @empty {
            <div class="flex flex-col items-center px-6 py-10 text-center">
              <span
                class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                ><ng-icon name="lucideCalendarDays" class="text-xl" aria-hidden="true"
              /></span>
              <p class="mt-4 text-sm text-balance">The schedule hasn't been published yet.</p>
            </div>
          }
        }
        @case ('failed') {
          <div class="px-4 py-4 md:px-5">
            <div #alert hlmAlert variant="destructive" role="alert">
              <ng-icon name="lucideCircleAlert" aria-hidden="true" />
              <div hlmAlertTitle>Couldn't load the schedule.</div>
              <div hlmAlertDescription>
                <!-- A plain link, so it works before hydration. -->
                <a
                  [href]="retryHref()"
                  class="inline-flex items-center font-medium underline underline-offset-4 pointer-coarse:min-h-11"
                  >Try again</a
                >
              </div>
            </div>
          </div>
        }
        @default {
          <p role="status" class="sr-only">Loading the schedule.</p>
          <div aria-hidden="true" data-testid="schedule-skeleton">
            <div class="${DAY}">
              <div hlmSkeleton class="h-5 w-32 rounded-md"></div>
            </div>
            <div class="divide-y divide-border">
              @for (row of skeletonRows; track row) {
                <div class="${GAME}">
                  <div class="${TIME}">
                    <span hlmSkeleton class="block h-5 w-16 rounded-md"></span>
                  </div>
                  <div class="min-w-0 flex-1">
                    <p class="flex h-6 items-center">
                      <span hlmSkeleton class="h-4 w-48 max-w-full rounded-md"></span>
                    </p>
                    <p class="flex h-5 items-center">
                      <span hlmSkeleton class="h-3.5 w-36 max-w-full rounded-md"></span>
                    </p>
                  </div>
                </div>
              }
            </div>
          </div>
        }
      }
    </section>
  `,
})
export class PublicSeasonSchedule {
  readonly view = input.required<PublicSeasonScheduleView>();
  readonly retryHref = input.required<string>();

  protected readonly fragment = SCHEDULE_FRAGMENT;
  protected readonly time = formatGameTime;
  protected readonly skeletonRows = [1, 2, 3];
  protected readonly days = computed(() => {
    const view = this.view();
    return view.state === 'answered' ? scheduleDays(view.games) : [];
  });

  private readonly section = viewChild<ElementRef<HTMLElement>>('section');
  private readonly alert = viewChild<string, ElementRef<HTMLElement>>('alert', {
    read: ElementRef,
  });

  constructor() {
    keepFocusWhenAlertGoes(
      () => this.alert()?.nativeElement,
      () => this.section()?.nativeElement,
    );
  }

  protected result({ teamAName, teamBName, ...game }: Game): string | null {
    return poolGameResultText({ ...game, teams: [teamAName, teamBName] });
  }
}
