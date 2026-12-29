import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { OUTLINE_BUTTON } from '../admin/button-classes';
import type { Preview } from './season-generate-games-text';

/** The summary is announced as it changes; the games under it are not. */
@Component({
  selector: 'app-round-robin-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div id="generate-summary" role="status" data-slot="generate-summary" class="space-y-1">
      <p class="text-sm font-medium">{{ preview().summary }}</p>
      @for (note of preview().notes; track note) {
        <p class="text-sm text-muted-foreground">{{ note }}</p>
      }
    </div>
    @if (preview().days.length > 0) {
      <div id="generate-games-list" data-slot="generate-games-list" class="mt-3 space-y-4">
        @for (day of days(); track day.date) {
          <div data-slot="generate-day">
            <h3 class="text-sm font-medium">{{ day.heading }}</h3>
            <ul role="list" class="divide-y divide-border">
              @for (game of day.games; track $index) {
                <li class="py-2 text-sm">
                  <time [attr.datetime]="game.startTime" class="whitespace-nowrap">{{
                    game.time
                  }}</time>
                  <span class="ms-2 font-medium wrap-anywhere">{{ game.teams }}</span>
                  <span class="block text-muted-foreground wrap-anywhere">{{ game.location }}</span>
                </li>
              }
            </ul>
            @if (all() && day.byes) {
              <p class="text-sm text-muted-foreground wrap-anywhere">Bye: {{ day.byes }}</p>
            }
          </div>
        }
      </div>
      <button
        type="button"
        data-slot="button"
        aria-controls="generate-games-list"
        [attr.aria-expanded]="all()"
        [class]="'mt-3 ' + outlineButton"
        (click)="all.set(!all())"
      >
        {{ all() ? 'Show fewer games' : showAllText() }}
      </button>
    }
  `,
})
export class RoundRobinPreview {
  readonly preview = input.required<Preview>();

  protected readonly all = signal(false);
  protected readonly days = computed(() =>
    this.all() ? this.preview().days : this.preview().days.slice(0, 1),
  );
  protected readonly showAllText = computed(() => {
    const { count } = this.preview();
    return count === 1 ? 'Show all games' : `Show all ${count} games`;
  });
  protected readonly outlineButton = OUTLINE_BUTTON;
}
