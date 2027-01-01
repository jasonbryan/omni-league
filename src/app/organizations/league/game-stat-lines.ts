import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChildren,
} from '@angular/core';
import type { Id } from '../../../../convex/_generated/dataModel';
import { api, injectQuery, skipToken } from '../../core/data/convex';
import { keepFocusWhenDestroyed } from '../../core/replaced-focus';
import { OfflineLine } from '../../offline/offline-line';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { HlmSkeleton } from '../../ui/skeleton';
import { AdminAlert } from '../admin/admin-alert';
import { OUTLINE_BUTTON } from '../admin/button-classes';
import type { StatLinesAnswer } from './stat-lines-draft';
import { TeamStatLinesView } from './team-stat-lines';

@Component({
  selector: 'app-game-stat-lines',
  imports: [AdminAlert, HlmSkeleton, OfflineLine, TeamStatLinesView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'mt-2 block' },
  template: `
    <button
      type="button"
      data-slot="button"
      [class]="outlineButton"
      [class.opacity-50]="sending()"
      [attr.aria-expanded]="open() ? 'true' : 'false'"
      [attr.aria-disabled]="sending() ? 'true' : null"
      (click)="toggle()"
    >
      Stat lines<span class="sr-only"> of {{ name() }}</span>
    </button>
    @if (open()) {
      <div class="mt-3 flex flex-col gap-4">
        @if (failed() && !editing()) {
          <app-admin-alert
            kind="error"
            title="Couldn't load the stat lines."
            description="Check your connection and try again."
          >
            <div class="mt-2">
              <a [href]="path()" data-slot="button" [class]="outlineButton">Try again</a>
            </div>
          </app-admin-alert>
        }
        @if (answer(); as answer) {
          @for (team of answer.teams; track team.teamId) {
            <app-team-stat-lines [gameId]="gameId()" [team]="team" [fields]="answer.fields" />
          }
        } @else if (!failed() && offline()) {
          <app-offline-line text="The stat lines show when you're connected." />
        } @else if (!failed()) {
          <p role="status" class="sr-only">Loading the stat lines.</p>
          <div aria-hidden="true" data-slot="stat-lines-skeleton" class="flex flex-col gap-4">
            @for (team of skeletonTeams; track team) {
              <div class="flex flex-col gap-2">
                <div hlmSkeleton class="h-4 w-48 max-w-full rounded-md"></div>
                <div hlmSkeleton class="h-10 rounded-md"></div>
              </div>
            }
          </div>
        }
      </div>
    }
  `,
})
export class GameStatLines {
  readonly gameId = input.required<Id<'leagueGames'>>();
  readonly name = input.required<string>();
  readonly path = input.required<string>();
  readonly section = input.required<HTMLElement>();

  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly skeletonTeams = [1, 2];
  protected readonly open = signal(false);
  protected readonly query = injectQuery(api.statLines.forGame, () =>
    this.open() ? { gameId: this.gameId() } : skipToken,
  );
  private readonly asked = computed(() => (this.open() ? [this.query] : []));
  protected readonly offline = injectOfflineWithoutAnswer(() => this.asked());
  private readonly teams = viewChildren(TeamStatLinesView);
  protected readonly sending = computed(() => this.teams().some((team) => team.sending()));
  protected readonly editing = computed(() => this.teams().some((team) => team.editing()));
  protected readonly failed = computed(() => this.query.error() !== undefined);
  protected readonly answer = linkedSignal<
    { value: StatLinesAnswer | undefined; failed: boolean },
    StatLinesAnswer | undefined
  >({
    source: () => ({ value: this.query.value(), failed: this.failed() }),
    computation: ({ value, failed }, previous) => {
      if (!failed) return value;
      const keep = previous?.source.failed === true || untracked(this.editing);
      return keep ? previous?.value : undefined;
    },
  });

  protected toggle(): void {
    if (!this.sending()) this.open.update((open) => !open);
  }

  constructor() {
    keepFocusWhenDestroyed(() => this.section().focus({ preventScroll: true }));
  }
}
