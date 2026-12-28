import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import { keepFocusWhenAlertGoes } from '../../core/replaced-focus';
import { HlmAlertImports } from '../../ui/alert';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { StandingsTable } from '../standings-table';
import { STANDINGS_FRAGMENT } from './public-season-landing';
import type { PublicSeasonStandingsView } from './public-season-view';

@Component({
  selector: 'app-public-season-standings',
  imports: [HlmAlertImports, HlmCard, HlmSkeleton, NgIcon, StandingsTable],
  providers: [provideIcons({ lucideCircleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block', '[attr.data-page-loading]': 'view().state === "loading" ? "" : null' },
  template: `
    <section
      #section
      [id]="fragment"
      tabindex="-1"
      aria-labelledby="standings-heading"
      hlmCard
      size="bare"
      class="scroll-mt-20 overflow-hidden focus:outline-none"
    >
      <div class="border-b border-border px-4 py-3 md:px-5">
        <h2 id="standings-heading" class="font-semibold">Standings</h2>
      </div>
      @switch (view().state) {
        @case ('answered') {
          @if (standings(); as standings) {
            <div class="px-2 py-3 md:px-3">
              <app-standings-table
                class="[&>p]:px-2"
                label="Standings"
                [columns]="standings.columns"
                [rows]="standings.rows"
                [note]="standings.note"
                [hasResult]="standings.hasResult"
              />
            </div>
          }
        }
        @case ('failed') {
          <div class="px-4 py-4 md:px-5">
            <div #alert hlmAlert variant="destructive" role="alert">
              <ng-icon name="lucideCircleAlert" aria-hidden="true" />
              <div hlmAlertTitle>Couldn't load the standings.</div>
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
          <p role="status" class="sr-only">Loading the standings.</p>
          <div aria-hidden="true" data-testid="standings-skeleton" class="px-4 py-3 md:px-5">
            <div class="flex h-10 items-center border-b border-border">
              <div hlmSkeleton class="h-4 w-full rounded-md"></div>
            </div>
            @for (row of skeletonRows; track row) {
              <div class="flex h-9.25 items-center border-b border-border">
                <div hlmSkeleton class="h-4 w-full rounded-md"></div>
              </div>
            }
            <div class="mt-2 flex h-5 items-center">
              <div hlmSkeleton class="h-3.5 w-3/4 rounded-md"></div>
            </div>
            <div class="mt-1 flex h-5 items-center">
              <div hlmSkeleton class="h-3.5 w-full rounded-md"></div>
            </div>
          </div>
        }
      }
    </section>
  `,
})
export class PublicSeasonStandings {
  readonly view = input.required<PublicSeasonStandingsView>();
  readonly retryHref = input.required<string>();

  protected readonly fragment = STANDINGS_FRAGMENT;
  protected readonly skeletonRows = [1, 2, 3, 4];
  protected readonly standings = computed(() => {
    const view = this.view();
    return view.state === 'answered' ? view.standings : null;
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
}
