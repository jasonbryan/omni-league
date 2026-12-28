import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCalendarDays } from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../convex/_generated/dataModel';
import { formatGameDate, formatGameDay, formatGameTime } from '../../../convex/lib/leagueGameInput';
import { reportWaitsFor, scoreDateHasCome } from '../../../convex/lib/leagueResults';
import { dateAtUtcMinus12 } from '../../../convex/lib/registration';
import type { Score } from '../../../convex/lib/sports';
import { api, injectMutation, injectQuery } from '../core/data/convex';
import { injectNow } from '../core/now';
import { keepFocusWhenAlertGoes } from '../core/replaced-focus';
import { OfflineLine } from '../offline/offline-line';
import { injectOfflineWithoutAnswer } from '../offline/offline-without-answer';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { OUTLINE_BUTTON } from '../organizations/admin/button-classes';
import { refusalMessageOf } from '../organizations/league/league-game-refusal';
import { poolGameResultText } from '../organizations/public-tournament/public-pool-text';
import { HlmCard } from '../ui/card';
import { HlmSkeleton } from '../ui/skeleton';
import { ScoreReportForm, type ReportableGame } from './score-report-form';
import { reportFromText } from './score-report-text';
import { GAMES_FRAGMENT } from './team-games-landing';

type TeamGames = FunctionReturnType<typeof api.leagueGames.forTeam>;
type Game = TeamGames['games'][number];

/** Why the game takes no report now, and what the captain can do about their own team. */
interface Wait {
  text: string;
  reasons: readonly string[];
}

const ROW = 'px-4 py-3.5 md:px-5';

/** A season team's games: its captain reports their scores here, and everyone else reads them. */
@Component({
  selector: 'app-team-games-panel',
  imports: [AdminAlert, HlmCard, HlmSkeleton, NgIcon, OfflineLine, ScoreReportForm],
  providers: [provideIcons({ lucideCalendarDays })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section
      #section
      [id]="fragment"
      tabindex="-1"
      aria-labelledby="games-heading"
      hlmCard
      size="bare"
      class="overflow-hidden focus:outline-none"
    >
      <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
        <h2 id="games-heading" class="font-semibold">Games</h2>
      </div>
      @if (query.error() !== undefined) {
        <div class="px-4 py-4 md:px-5">
          <app-admin-alert
            #loadAlert
            kind="error"
            title="Couldn't load your games."
            description="Check your connection and try again."
          >
            <div class="mt-2">
              <a [href]="path()" data-slot="button" [class]="outlineButton">Try again</a>
            </div>
          </app-admin-alert>
        </div>
      } @else if (query.value(); as answer) {
        <ul role="list" class="divide-y divide-border empty:hidden">
          @for (row of rows(); track row.gameId) {
            <li class="${ROW}" data-slot="game">
              <p class="text-sm wrap-anywhere text-muted-foreground">
                <time [attr.datetime]="row.date">{{ row.day }}</time> &middot;
                <time [attr.datetime]="row.startTime">{{ row.time }}</time> &middot;
                {{ row.locationName }}
              </p>
              <h3 class="mt-1 font-medium wrap-anywhere">{{ row.teams }}</h3>
              @if (row.result; as result) {
                <p data-slot="game-result" class="mt-1 wrap-anywhere">{{ result }}</p>
              }
              @if (row.reportable; as reportable) {
                <app-score-report-form
                  [game]="reportable"
                  [sport]="answer.sport"
                  [setsPerGame]="answer.setsPerGame"
                  [send]="row.send"
                  [refusalMessage]="refusalMessage"
                  [changeable]="row.wait === null"
                />
              }
              @if (row.wait; as wait) {
                <p data-slot="report-wait" class="mt-2 text-sm wrap-anywhere text-muted-foreground">
                  {{ wait.text }}
                </p>
                @if (wait.reasons.length > 0) {
                  <ul role="list" class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    @for (reason of wait.reasons; track reason) {
                      <li>{{ reason }}</li>
                    }
                  </ul>
                }
              }
            </li>
          }
        </ul>
        @if (rows().length === 0) {
          <div class="flex flex-col items-center px-6 py-10 text-center" data-slot="games-empty">
            <span
              class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
              ><ng-icon name="lucideCalendarDays" class="text-xl" aria-hidden="true"
            /></span>
            <p class="mt-4 max-w-xs text-sm text-balance">
              No games yet. Your organizer publishes the schedule.
            </p>
          </div>
        }
      } @else if (offline()) {
        <div class="px-4 py-4 md:px-5">
          <app-offline-line text="The games show when you're connected." />
        </div>
      } @else {
        <p role="status" class="sr-only">Loading the games.</p>
        <div aria-hidden="true" data-slot="games-skeleton" class="divide-y divide-border">
          @for (row of skeletonRows; track row) {
            <div class="${ROW}">
              <div class="flex h-5 items-center">
                <div hlmSkeleton class="h-3.5 w-72 max-w-full rounded-md"></div>
              </div>
              <div class="mt-1 flex h-6 items-center">
                <div hlmSkeleton class="h-4 w-48 max-w-full rounded-md"></div>
              </div>
            </div>
          }
        </div>
      }
    </section>
  `,
})
export class TeamGamesPanel {
  readonly teamId = input.required<Id<'teams'>>();
  /** The team page's own path, which Try again opens. */
  readonly path = input.required<string>();

  private readonly reportCall = injectMutation(api.leagueScoreReports.report);
  protected readonly query = injectQuery(api.leagueGames.forTeam, () => ({
    teamId: this.teamId(),
  }));
  protected readonly offline = injectOfflineWithoutAnswer(() => [this.query]);
  /** Nothing below the panel moves any more. */
  readonly settled = computed(
    () => this.query.value() !== undefined || this.query.error() !== undefined || this.offline(),
  );

  protected readonly fragment = GAMES_FRAGMENT;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly refusalMessage = refusalMessageOf;
  protected readonly skeletonRows = [1, 2, 3];

  private readonly now = injectNow();
  private readonly today = computed(() => dateAtUtcMinus12(this.now()));
  protected readonly rows = computed(() => {
    const answer = this.query.value();
    return answer?.games.map((game) => this.rowOf(game, answer.captain)) ?? [];
  });

  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');
  private readonly loadAlert = viewChild<string, ElementRef<HTMLElement>>('loadAlert', {
    read: ElementRef,
  });

  constructor() {
    keepFocusWhenAlertGoes(
      () => this.loadAlert()?.nativeElement,
      () => this.section().nativeElement,
    );
  }

  jumpTo(): void {
    const section = this.section().nativeElement;
    section.scrollIntoView();
    section.focus({ preventScroll: true });
  }

  private rowOf(game: Game, ownTeam: TeamGames['captain']) {
    const { gameId, date, startTime, teams, locationName } = game;
    const teamNames = [teams[0].name, teams[1].name] as const;
    const wait = this.waitOf(game, ownTeam);
    return {
      gameId,
      date,
      startTime,
      locationName,
      day: formatGameDay(date),
      time: formatGameTime(startTime),
      teams: teamNames.join(' v '),
      result: resultText(game),
      wait,
      reportable: reportableOf(game, wait === null),
      send: (score: Score) => this.reportCall.run({ gameId, score }),
    };
  }

  private waitOf({ teams, result, captain }: Game, ownTeam: TeamGames['captain']): Wait | null {
    if (!captain || !ownTeam || result) return null;
    if (!scoreDateHasCome({ date: captain.reportFrom }, this.today())) {
      return { text: reportFromText(captain.reportFrom), reasons: [] };
    }
    const isOwn = ({ teamId }: Game['teams'][number]) => teamId === this.teamId();
    const nameOf = (own: boolean) => teams.find((team) => isOwn(team) === own)?.name ?? '';
    const refusal = reportWaitsFor(
      { name: nameOf(true), confirmed: ownTeam.confirmed },
      { name: nameOf(false), confirmed: captain.opponentConfirmed },
    );
    return refusal && { text: refusal.message, reasons: ownTeam.reasons.map(({ text }) => text) };
  }
}

function reportableOf(game: Game, takesReport: boolean): ReportableGame | null {
  const { gameId, date, teams, result, captain } = game;
  if (!captain || result || !(takesReport || captain.report)) return null;
  const teamNames = [teams[0].name, teams[1].name] as const;
  return {
    gameId,
    stage: 'pool',
    label: `${teamNames.join(' v ')}, ${formatGameDate(date)}`,
    teamNames,
    report: captain.report,
  };
}

function resultText({ teams, result }: Game): string | null {
  if (!result) return null;
  const sideOf = (teamId: Id<'teams'> | null) =>
    teamId === null ? undefined : teamId === teams[0].teamId ? 0 : 1;
  return poolGameResultText({
    teams: [teams[0].name, teams[1].name],
    score: result.score,
    winner: sideOf(result.winnerTeamId),
    forfeit: sideOf(result.forfeitTeamId),
  });
}
