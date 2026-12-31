import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCalendarDays,
  lucideCalendarPlus,
  lucideCheck,
  lucideCircleCheck,
  lucideCircleDashed,
  lucideGlobe,
  lucidePencil,
  lucidePlus,
  lucideTrash2,
  lucideUndo2,
} from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../../convex/_generated/dataModel';
import { formatGameTime, planPublish } from '../../../../convex/lib/leagueGameInput';
import { LEAGUE_RESULT_MESSAGES, setsPerGameOfSeason } from '../../../../convex/lib/leagueResults';
import { dateAtUtcMinus12, registrationIsOpen } from '../../../../convex/lib/registration';
import type { Sport } from '../../../../convex/lib/sports';
import { gameTakesNoStatLines } from '../../../../convex/lib/statLineInput';
import {
  api,
  ConvexOfflineError,
  injectMutation,
  injectOfflineCause,
  injectOnline,
  injectQuery,
  offlineTitle,
} from '../../core/data/convex';
import { FormPanel } from '../../core/forms/form-panel';
import { injectNow } from '../../core/now';
import { keepFocusWhenAlertGoes } from '../../core/replaced-focus';
import { OfflineLine } from '../../offline/offline-line';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { isPlainClick } from '../../shell/follow-link';
import { HlmBadge } from '../../ui/badge';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { HlmTableImports } from '../../ui/table';
import { injectProgramArchived } from '../admin/program-archived';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../admin/button-classes';
import { AskFirst } from '../admin/ask-first';
import { confirmAlertView, type ConfirmAlertView } from '../admin/confirm-dialog';
import { FOOTER_STATUS } from '../admin/footer-status';
import { injectSectionJump } from '../admin/section-jump';
import { GameStatLines } from '../league/game-stat-lines';
import { refusalOf } from '../league/league-game-refusal';
import { scheduleDays } from '../league/schedule-days';
import {
  DELETE_GAME_TEXTS,
  DeleteGameDialog,
  deleteFailureView,
  type DeleteGameOutcome,
} from './delete-game-dialog';
import { PUBLISH_SCHEDULE_TEXTS, PublishScheduleDialog } from './publish-schedule-dialog';
import type { OrganizerSeason } from './season-context';
import { SeasonGameForm, type GameSaved } from './season-game-form';
import { SeasonGenerateGames, type GamesMade } from './season-generate-games';
import {
  startingDraft,
  type RoundRobinDraft,
  type RoundRobinSource,
} from './season-generate-games-state';
import type { GameFormSource, GameLocation, ScheduleGame } from './season-game-form-state';
import { SeasonGameScore } from './season-game-score';
import { SeasonSetsPerGame } from './season-sets-per-game';
import {
  ADD_GAME_FRAGMENT,
  GENERATE_GAMES_FRAGMENT,
  SCHEDULE_FRAGMENT,
  SeasonScheduleLanding,
} from './season-schedule-landing';
import {
  DELETE_DRAFTS_TEXTS,
  deleteDraftsText,
  deleteDraftText,
  draftsDeletedText,
  draftsRestoredText,
  gameName,
  madeText,
  publishBlockedText,
  publishedText,
  removedText,
} from './season-schedule-text';

type Removed = FunctionReturnType<typeof api.leagueGames.remove>['removed'];

type RemovedDrafts = FunctionReturnType<typeof api.leagueGames.removeDrafts>['removed'];

type Undoable =
  | ({ of: 'update' } & Pick<GameSaved, 'gameId' | 'saved'>)
  | { of: 'delete'; removed: Removed }
  | { of: 'drafts'; removed: RemovedDrafts }
  | ({ of: 'generate' } & GamesMade);

type Outcome =
  | { kind: 'published' | 'deleted' | 'restored' | 'removed'; text: string }
  | { kind: 'undoable'; text: string; undoable: Undoable };

interface RefusedDelete {
  gameId: Id<'leagueGames'>;
  code: string;
  message: string;
}

const DELETED = 'Game deleted.';
const UNDO_FAILED: Record<Undoable['of'], string> = {
  update: 'The earlier details could not be restored. Try again.',
  delete: 'The game could not be restored. Try again.',
  drafts: 'The draft games could not be restored. Try again.',
  generate: 'The games could not be removed. Try again.',
};

function deleteDraftsFailureView(failure: unknown): ConfirmAlertView {
  if (failure instanceof ConvexOfflineError) {
    return confirmAlertView('offline', DELETE_DRAFTS_TEXTS);
  }
  const refusal = refusalOf(failure);
  if (refusal) return { kind: 'failed', title: refusal.message, description: '' };
  return confirmAlertView('failed', DELETE_DRAFTS_TEXTS);
}

const ADD_LINK = 'a[data-add-link]';
const GENERATE_LINK = 'a[data-generate-link]';
const HEADING = '#schedule-heading';

const editButton = (gameId: Id<'leagueGames'>) => `button[data-edit-game-id="${gameId}"]`;
const deleteButton = (gameId: Id<'leagueGames'>) => `button[data-delete-game-id="${gameId}"]`;

// A table row ignores padding and a table cell ignores margin, so those need no `xl` counterpart. Every
// class here adds to the stylesheet of the first load.
const ROW = 'block py-2 xl:table-row';
const CELL_BASE = 'block px-4 md:px-5 xl:table-cell xl:align-top';
const CELL = `${CELL_BASE} py-0.5 xl:p-3`;
const DATE_CELL = `${CELL_BASE} -mt-2 mb-2 bg-muted py-2.5 text-start whitespace-nowrap xl:bg-transparent xl:py-3`;
const ACTIONS_CELL = `${CELL_BASE} pt-2 xl:p-2`;
const HEAD_CELL = 'px-3 text-start whitespace-nowrap';

/**
 * One table: below `xl` its rows stack, and a day's date stands above its first game. The roles are
 * written out because a browser drops a table's own when its `display` changes.
 */
@Component({
  selector: 'app-season-schedule',
  imports: [
    AskFirst,
    AdminAlert,
    AdminOfflineAlert,
    DeleteGameDialog,
    FormPanel,
    GameStatLines,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    HlmTableImports,
    NgIcon,
    NgTemplateOutlet,
    OfflineLine,
    PublishScheduleDialog,
    SeasonGameForm,
    SeasonGameScore,
    SeasonGenerateGames,
    SeasonSetsPerGame,
  ],
  providers: [
    provideIcons({
      lucideCalendarDays,
      lucideCalendarPlus,
      lucideCheck,
      lucideCircleCheck,
      lucideCircleDashed,
      lucideGlobe,
      lucidePencil,
      lucidePlus,
      lucideTrash2,
      lucideUndo2,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section
      #section
      [id]="scheduleFragment"
      tabindex="-1"
      aria-labelledby="schedule-heading"
      hlmCard
      size="bare"
      class="overflow-clip focus:outline-none"
    >
      <div
        class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
      >
        <h2 id="schedule-heading" tabindex="-1" class="font-semibold">Schedule</h2>
        @if (settled() && canAdd() && !empty()) {
          <div class="flex flex-wrap gap-2">
            @if (canGenerate()) {
              <ng-container
                [ngTemplateOutlet]="generateLink"
                [ngTemplateOutletContext]="{ look: outlineButton }"
              />
            }
            <ng-container
              [ngTemplateOutlet]="addLink"
              [ngTemplateOutletContext]="{ look: outlineButton }"
            />
          </div>
        }
      </div>
      @if (season().setsPerGame) {
        <app-season-sets-per-game
          [seasonId]="season().seasonId"
          [setsPerGame]="setsPerGame()"
          [locked]="season().setsPerGameLocked === true"
        />
      }
      @if (drafts().length > 0 && !archived()) {
        <div
          class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-3 md:px-5"
        >
          <button
            #publishButton
            type="button"
            aria-haspopup="dialog"
            data-slot="button"
            [class]="primaryButton"
            [class.opacity-50]="blocked() !== null || !online()"
            [attr.aria-disabled]="blocked() !== null || !online() ? 'true' : null"
            [attr.aria-describedby]="blocked() === null ? null : 'publish-schedule-blocked'"
            (click)="openPublish()"
          >
            <ng-icon name="lucideGlobe" data-icon="inline-start" aria-hidden="true" />Publish
            schedule{{ plan().publish.length > 0 ? ' (' + plan().publish.length + ')' : '' }}
          </button>
          @if (blocked(); as reason) {
            <p id="publish-schedule-blocked" class="text-sm text-muted-foreground">{{ reason }}</p>
          }
          @if (drafts().length > 1) {
            <button
              type="button"
              data-slot="button"
              [class]="outlineButton"
              [class.opacity-50]="!online()"
              [attr.aria-disabled]="!online() || deleting() !== null ? 'true' : null"
              aria-haspopup="dialog"
              (click)="askToRemoveDrafts($event)"
            >
              <ng-icon name="lucideTrash2" data-icon="inline-start" aria-hidden="true" />{{
                deleting() === 'drafts'
                  ? 'Deleting…'
                  : 'Delete draft games (' + drafts().length + ')'
              }}
            </button>
          }
        </div>
      }
      <div role="status" data-slot="schedule-status">
        @if (archived() ? null : outcome(); as outcome) {
          <div class="px-4 pt-4 md:px-5">
            <div #statusBox tabindex="-1" [class]="statusClass">
              <!-- One item, so a long text wraps beside its icon. -->
              <span class="flex items-center gap-3">
                <ng-icon name="lucideCheck" class="shrink-0 text-base" aria-hidden="true" />
                <span class="font-medium">{{ outcome.text }}</span>
              </span>
              @if (outcome.kind === 'undoable') {
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-md font-medium underline underline-offset-4 pointer-coarse:min-h-11"
                  [class.opacity-50]="!online() && !undoing()"
                  [attr.aria-disabled]="undoing() || !online() ? 'true' : null"
                  (click)="undo(outcome.undoable)"
                >
                  <ng-icon name="lucideUndo2" class="text-base" aria-hidden="true" />{{
                    undoing() ? 'Undoing…' : 'Undo'
                  }}
                </button>
                @if (undoNote(); as note) {
                  <span class="basis-full">{{ note }}</span>
                }
              }
            </div>
          </div>
        }
      </div>
      @if (failure(); as failure) {
        <div class="px-4 pt-4 md:px-5">
          @if (failure.kind === 'offline') {
            <app-admin-offline-alert #failureAlert [description]="failure.description" />
          } @else {
            <app-admin-alert
              #failureAlert
              kind="error"
              [title]="failure.title"
              [description]="failure.description"
            />
          }
        </div>
      }
      @if (failed()) {
        <div class="px-4 py-4 md:px-5">
          <app-admin-alert
            #loadAlert
            kind="error"
            title="Couldn't load the schedule."
            description="Check your connection and try again."
          >
            <div class="mt-2">
              <a [href]="seasonPath()" data-slot="button" [class]="outlineButton">Try again</a>
            </div>
          </app-admin-alert>
        </div>
      } @else if (answer()) {
        @if (games().length > 0) {
          <table hlmTable role="table" aria-labelledby="schedule-heading" class="block xl:table">
            <thead hlmTHead role="rowgroup" class="hidden xl:table-header-group">
              <tr hlmTr role="row">
                @for (column of columns; track column; let first = $first) {
                  <th
                    hlmTh
                    role="columnheader"
                    scope="col"
                    [class]="first ? headCell + ' ps-5' : headCell"
                  >
                    {{ column }}
                  </th>
                }
                <th hlmTh role="columnheader" scope="col" [class]="headCell">
                  <span class="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            @for (day of days(); track day.date) {
              <tbody hlmTBody role="rowgroup" class="block xl:table-row-group">
                @for (row of day.games; track row.gameId; let first = $first) {
                  <tr hlmTr role="row" data-slot="game" [class]="rowClass">
                    @if (first) {
                      <th
                        hlmTh
                        role="rowheader"
                        scope="rowgroup"
                        data-slot="game-date"
                        [attr.rowspan]="day.games.length"
                        [class]="dateCell"
                      >
                        <time [attr.datetime]="day.date">{{ day.heading }}</time>
                      </th>
                    }
                    <td hlmTd role="cell" data-slot="game-time" [class]="cell">
                      <time [attr.datetime]="row.startTime" class="whitespace-nowrap">{{
                        time(row.startTime)
                      }}</time>
                    </td>
                    <td hlmTd role="cell" data-slot="game-teams" [class]="cell">
                      <span class="font-medium wrap-anywhere"
                        >{{ row.teamA.name }} v {{ row.teamB.name }}</span
                      >
                      @for (team of notConfirmed(row); track team.teamId) {
                        <span class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1"
                          ><span class="text-muted-foreground wrap-anywhere">{{ team.name }}</span>
                          <span hlmBadge variant="outline">Not confirmed</span></span
                        >
                      }
                      @if (row.status === 'published') {
                        <app-season-game-score
                          [game]="row"
                          [sport]="sport()"
                          [setsPerGame]="setsPerGame()"
                          [today]="today()"
                        />
                        @if (hasStatLines(row)) {
                          <app-game-stat-lines
                            [gameId]="row.gameId"
                            [name]="name(row)"
                            [path]="seasonPath()"
                            [section]="section"
                          />
                        }
                      }
                    </td>
                    <td
                      hlmTd
                      role="cell"
                      data-slot="game-location"
                      [class]="cell + ' text-muted-foreground wrap-anywhere'"
                    >
                      {{ row.locationName }}
                    </td>
                    <td hlmTd role="cell" data-slot="game-status-badges" [class]="cell">
                      <span class="flex flex-wrap gap-1.5">
                        @if (row.status === 'published') {
                          <span hlmBadge variant="default"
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
                          @if (row.date < today()) {
                            <span hlmBadge variant="outline">Date passed</span>
                          }
                        }
                      </span>
                    </td>
                    <td hlmTd role="cell" [class]="actionsCell">
                      @if (!archived()) {
                        <span class="flex flex-wrap gap-2">
                          <button
                            type="button"
                            data-slot="button"
                            aria-haspopup="dialog"
                            [attr.data-edit-game-id]="row.gameId"
                            [class]="outlineButton"
                            [class.opacity-50]="busy()"
                            [attr.aria-disabled]="busy() ? 'true' : null"
                            (click)="edit(row, $event)"
                          >
                            <ng-icon
                              name="lucidePencil"
                              data-icon="inline-start"
                              aria-hidden="true"
                            />Edit<span class="sr-only"> {{ name(row) }}</span>
                          </button>
                          <button
                            type="button"
                            data-slot="button"
                            [attr.aria-haspopup]="row.result === null ? 'dialog' : null"
                            [attr.data-delete-game-id]="row.gameId"
                            [class]="outlineButton"
                            [class.opacity-50]="!online()"
                            [attr.aria-disabled]="!online() || deleting() !== null ? 'true' : null"
                            (click)="askToRemove(row, $event)"
                          >
                            <ng-icon
                              name="lucideTrash2"
                              data-icon="inline-start"
                              aria-hidden="true"
                            />{{ deleting() === row.gameId ? 'Deleting…' : 'Delete'
                            }}<span class="sr-only"> {{ name(row) }}</span>
                          </button>
                        </span>
                      }
                      @if (refusedDelete()?.gameId === row.gameId) {
                        <app-admin-alert
                          #failureAlert
                          #refusedDeleteAlert
                          class="mt-2"
                          kind="error"
                          [title]="refusedDelete()?.message ?? ''"
                        />
                      }
                    </td>
                  </tr>
                }
              </tbody>
            }
          </table>
        } @else {
          <div class="flex flex-col items-center px-6 py-10 text-center">
            <span
              class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
              ><ng-icon name="lucideCalendarDays" class="text-xl" aria-hidden="true"
            /></span>
            <p data-slot="schedule-empty" class="mt-4 max-w-xs text-sm text-balance">
              {{ emptyText() }}
            </p>
            @if (settled() && canAdd()) {
              <div class="mt-5 flex flex-wrap justify-center gap-2">
                @if (canGenerate()) {
                  <ng-container
                    [ngTemplateOutlet]="generateLink"
                    [ngTemplateOutletContext]="{ look: primaryButton }"
                  />
                }
                <ng-container
                  [ngTemplateOutlet]="addLink"
                  [ngTemplateOutletContext]="{
                    look: canGenerate() ? outlineButton : primaryButton,
                  }"
                />
              </div>
            }
          </div>
        }
      } @else if (offline()) {
        <app-offline-line
          class="px-4 py-4 md:px-5"
          text="The schedule shows when you're connected."
        />
      } @else {
        <p role="status" class="sr-only">Loading the schedule.</p>
        <div aria-hidden="true" data-slot="schedule-skeleton" class="divide-y divide-border">
          @for (row of skeletonRows; track row) {
            <div class="grid gap-y-2 px-4 py-3.5 md:px-5 gap-x-4 xl:grid-cols-5">
              <div hlmSkeleton class="h-5 w-28 rounded-md"></div>
              <div hlmSkeleton class="h-5 w-16 rounded-md"></div>
              <div hlmSkeleton class="h-5 w-44 max-w-full rounded-md"></div>
              <div hlmSkeleton class="h-5 w-40 max-w-full rounded-md"></div>
              <div hlmSkeleton class="h-5.5 w-20 rounded-full"></div>
            </div>
          }
        </div>
      }
    </section>
    <!-- The fragment links are explicit: a bare #add-game would resolve against <base href="/"> to the home page. -->
    <ng-template #addLink let-look="look">
      <a
        data-add-link
        aria-haspopup="dialog"
        data-slot="button"
        [href]="seasonPath() + '#' + addFragment"
        [class]="look"
        [class.opacity-50]="busy()"
        [attr.aria-disabled]="busy() ? 'true' : null"
        (click)="openAdd($event)"
        ><ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Add a game</a
      >
    </ng-template>
    <ng-template #generateLink let-look="look">
      <a
        data-generate-link
        aria-haspopup="dialog"
        data-slot="button"
        [href]="seasonPath() + '#' + generateFragment"
        [class]="look"
        [class.opacity-50]="busy()"
        [attr.aria-disabled]="busy() ? 'true' : null"
        (click)="openGenerate($event)"
        ><ng-icon name="lucideCalendarPlus" data-icon="inline-start" aria-hidden="true" />Generate
        games</a
      >
    </ng-template>
    <app-form-panel
      #gamePanel
      panelId="game-form"
      [heading]="gameHeading()"
      [busy]="gameForm()?.saving() ?? false"
      (closed)="gameClosed()"
    >
      <ng-template>
        @if (editor(); as editor) {
          <app-season-game-form
            [seasonId]="season().seasonId"
            [source]="formSource()"
            [row]="editor.row"
            (saved)="gameSaved($event)"
            (cancelled)="gamePanel.close()"
          />
        }
      </ng-template>
    </app-form-panel>
    <app-form-panel
      #generatePanel
      panelId="generate-form"
      heading="Generate games"
      [busy]="generateForm()?.saving() ?? false"
      (closed)="generateClosed()"
    >
      <ng-template>
        <app-season-generate-games
          [seasonId]="season().seasonId"
          [source]="generateSource()"
          [initial]="generateDraft()"
          (made)="gamesMade($event)"
        />
      </ng-template>
    </app-form-panel>
    <app-publish-schedule-dialog
      [seasonId]="season().seasonId"
      (dismissed)="publishDismissed($event)"
    />
    <app-delete-game-dialog [games]="games()" (dismissed)="deleteDismissed($event)" />
    <app-ask-first />
  `,
})
export class SeasonSchedule {
  private readonly injector = inject(Injector);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly landing = inject(SeasonScheduleLanding);
  private readonly cause = injectOfflineCause();
  private readonly removeCall = injectMutation(api.leagueGames.remove);
  private readonly undoRemoveCall = injectMutation(api.leagueGames.undoRemove);
  private readonly removeDraftsCall = injectMutation(api.leagueGames.removeDrafts);
  private readonly undoRemoveDraftsCall = injectMutation(api.leagueGames.undoRemoveDrafts);
  private readonly undoGenerateCall = injectMutation(api.leagueGames.undoGenerate);
  private readonly undoUpdateCall = injectMutation(api.leagueGames.undoUpdate);

  readonly season = input.required<OrganizerSeason>();
  readonly locations = input.required<readonly GameLocation[]>();
  readonly sport = input.required<Sport>();
  readonly seasonPath = input.required<string>();

  private readonly query = injectQuery(api.leagueGames.listForOrganizer, () => ({
    seasonId: this.season().seasonId,
  }));
  protected readonly answer = this.query.value;
  protected readonly failed = computed(() => this.query.error() !== undefined);
  protected readonly offline = injectOfflineWithoutAnswer(() => [this.query]);
  protected readonly settled = computed(
    () => this.answer() !== undefined || this.failed() || this.offline(),
  );
  protected readonly online = injectOnline();

  protected readonly games = computed<readonly ScheduleGame[]>(() => this.answer() ?? []);
  protected readonly days = computed(() => scheduleDays(this.games()));
  private readonly now = injectNow();
  protected readonly today = computed(() => dateAtUtcMinus12(this.now()));
  protected readonly setsPerGame = computed(() => setsPerGameOfSeason(this.season()));
  protected readonly archived = injectProgramArchived();
  protected readonly canAdd = computed(() => this.season().teams.length >= 2 && !this.archived());
  /** Without the schedule the form would ignore the games already on it. */
  protected readonly canGenerate = computed(
    () =>
      this.answer() !== undefined &&
      !this.failed() &&
      this.canAdd() &&
      this.season().endDate >= this.today(),
  );
  /** What Generate games opens with after its games, or every draft, were taken back. */
  protected readonly generateDraft = signal<RoundRobinDraft | null>(null);
  protected readonly generateSource = computed<RoundRobinSource>(() => {
    const { startDate, endDate, registrationDeadline, teams } = this.season();
    return {
      today: this.today(),
      startDate,
      endDate,
      registrationDeadline,
      registrationOpen: registrationIsOpen(this.season(), this.now()),
      teams,
      locations: this.locations(),
      games: this.games(),
    };
  });
  protected readonly emptyText = computed(() => {
    if (this.archived()) return 'No games.';
    if (!this.canAdd()) return 'No games yet. You can add games once two teams have registered.';
    return this.canGenerate()
      ? 'No games yet. Generate a round robin, or add games one at a time. Nobody sees them until you publish the schedule.'
      : "No games yet. Add the first game, then publish the schedule when it's ready.";
  });
  /** The empty state then holds the buttons. */
  protected readonly empty = computed(() => !this.failed() && this.answer()?.length === 0);
  protected readonly plan = computed(() => planPublish(this.games(), this.today()));
  protected readonly drafts = computed(() =>
    this.games().filter(({ status }) => status === 'draft'),
  );
  protected readonly blocked = computed(() =>
    publishBlockedText(this.season().status === 'published', this.plan()),
  );
  protected readonly formSource = computed<GameFormSource>(() => ({
    today: this.today(),
    seasonEndDate: this.season().endDate,
    teams: this.season().teams,
    locations: this.locations(),
    games: this.games(),
  }));

  protected readonly scheduleFragment = SCHEDULE_FRAGMENT;
  protected readonly addFragment = ADD_GAME_FRAGMENT;
  protected readonly generateFragment = GENERATE_GAMES_FRAGMENT;
  protected readonly columns = ['Date', 'Time', 'Teams', 'Location', 'Status'];
  protected readonly skeletonRows = [1, 2, 3];
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly headCell = HEAD_CELL;
  protected readonly cell = CELL;
  protected readonly dateCell = DATE_CELL;
  protected readonly actionsCell = ACTIONS_CELL;
  protected readonly rowClass = ROW;
  protected readonly statusClass = `${FOOTER_STATUS} flex flex-wrap items-center gap-x-3 gap-y-1`;
  protected readonly time = formatGameTime;
  protected readonly name = gameName;

  protected readonly deleting = signal<Id<'leagueGames'> | 'drafts' | null>(null);
  protected readonly undoing = signal(false);
  protected readonly busy = computed(() => this.undoing() || this.deleting() !== null);
  protected readonly editor = signal<{ row: ScheduleGame | null } | null>(null);
  protected readonly gameHeading = computed(() => {
    const row = this.editor()?.row;
    return row ? `Edit ${gameName(row)}` : 'Add a game';
  });
  private opened: { opener: HTMLElement; fallbacks: string[] } | null = null;
  protected readonly undoNote = signal<string | null>(null);
  protected readonly outcome = signal<Outcome | null>(null);
  protected readonly failure = signal<ConfirmAlertView | null>(null);
  /** The game whose delete was refused, and why, which its row says while the reason holds. */
  protected readonly refusedDelete = linkedSignal<readonly ScheduleGame[], RefusedDelete | null>({
    source: this.games,
    computation: (games, previous) => {
      const refused = previous?.value ?? null;
      if (refused?.code !== 'gameHasResult') return refused;
      return games.some(({ gameId, result }) => gameId === refused.gameId && result)
        ? refused
        : null;
    },
  });

  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');
  private readonly statusBox = viewChild<ElementRef<HTMLElement>>('statusBox');
  private readonly publishButton = viewChild<ElementRef<HTMLElement>>('publishButton');
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');
  private readonly loadAlert = viewChild<string, ElementRef<HTMLElement>>('loadAlert', {
    read: ElementRef,
  });
  private readonly refusedDeleteAlert = viewChild<string, ElementRef<HTMLElement>>(
    'refusedDeleteAlert',
    { read: ElementRef },
  );
  protected readonly gameForm = viewChild(SeasonGameForm);
  protected readonly generateForm = viewChild(SeasonGenerateGames);
  private readonly gamePanel = viewChild.required<FormPanel>('gamePanel');
  private readonly generatePanel = viewChild.required<FormPanel>('generatePanel');
  private readonly publishDialog = viewChild.required(PublishScheduleDialog);
  private readonly askFirst = viewChild.required(AskFirst);
  private readonly deleteDialog = viewChild.required(DeleteGameDialog);
  private readonly sectionJump = injectSectionJump((section) => section);

  readonly dialogOpen = computed(
    () => this.publishDialog().isOpen() || this.deleteDialog().isOpen() || this.askFirst().isOpen(),
  );

  constructor() {
    keepFocusWhenAlertGoes(
      () => this.loadAlert()?.nativeElement,
      () => this.section().nativeElement,
    );
    keepFocusWhenAlertGoes(
      () => this.refusedDeleteAlert()?.nativeElement,
      () => this.section().nativeElement,
    );
    effect(() => this.landOnceSettled());
  }

  protected notConfirmed({ teamA, teamB }: ScheduleGame) {
    return [teamA, teamB].filter(({ confirmed }) => !confirmed);
  }

  protected hasStatLines({ result }: ScheduleGame): boolean {
    return result !== null && gameTakesNoStatLines(result) === null;
  }

  protected openAdd(event: MouseEvent): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    this.showAdd(event.currentTarget as HTMLElement);
  }

  protected openGenerate(event: MouseEvent): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    this.showGenerate(event.currentTarget as HTMLElement);
  }

  protected edit(row: ScheduleGame, event: Event): void {
    if (this.busy()) return;
    this.clearOutcome();
    this.editor.set({ row });
    this.openPanel(this.gamePanel(), event.currentTarget as HTMLElement, [
      editButton(row.gameId),
      HEADING,
    ]);
  }

  protected gameSaved({ gameId, saved, text }: GameSaved): void {
    this.opened = null;
    this.gamePanel().close({
      returnFocus: false,
      onClosed: () =>
        this.report({ kind: 'undoable', text, undoable: { of: 'update', gameId, saved } }),
    });
  }

  protected gameClosed(): void {
    this.editor.set(null);
    this.leaveFormFragment();
    this.focusIfOpenerGone();
  }

  protected gamesMade(made: GamesMade): void {
    this.opened = null;
    this.generateDraft.set(null);
    this.generatePanel().close({
      returnFocus: false,
      onClosed: () => {
        this.clearOutcome();
        this.report({
          kind: 'undoable',
          text: madeText(made.made.length),
          undoable: { of: 'generate', ...made },
        });
      },
    });
  }

  /** With no games to work them out from, the kept settings wait for the next opening. */
  protected generateClosed(): void {
    if (this.games().length > 0) this.generateDraft.set(null);
    this.leaveFormFragment();
    this.focusIfOpenerGone();
  }

  /** So Back or a reload does not open the closed form again. */
  private leaveFormFragment(): void {
    const { fragment } = this.route.snapshot;
    if (fragment !== ADD_GAME_FRAGMENT && fragment !== GENERATE_GAMES_FRAGMENT) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParamsHandling: 'preserve',
      replaceUrl: true,
    });
  }

  protected openPublish(): void {
    if (this.blocked() !== null) return;
    this.clearOutcome();
    if (!this.online()) {
      return this.fail({ kind: 'offline', ...PUBLISH_SCHEDULE_TEXTS.offline });
    }
    this.publishDialog().open(this.plan());
  }

  protected publishDismissed({ published }: { published: number | null }): void {
    if (published !== null)
      return this.report({ kind: 'published', text: publishedText(published) });
    this.focusAfterRender(() =>
      (this.publishButton()?.nativeElement ?? this.section().nativeElement).focus(),
    );
  }

  protected askToRemove(row: ScheduleGame, event: Event): void {
    if (this.deleting() !== null) return;
    this.clearOutcome();
    if (row.result) {
      return this.refuseDelete({
        gameId: row.gameId,
        code: 'gameHasResult',
        message: LEAGUE_RESULT_MESSAGES.gameHasResult,
      });
    }
    if (!this.online()) return this.fail({ kind: 'offline', ...DELETE_GAME_TEXTS.offline });
    if (row.status === 'published') return this.deleteDialog().open(row);
    this.askFirst().ask({
      question: { icon: 'lucideTrash2', action: 'Delete game', ...deleteDraftText(row) },
      opener: event.currentTarget as HTMLElement,
      run: () => this.remove(row),
      whenOpenerGone: () => this.focusFirstOf('#schedule-heading'),
    });
  }

  private async remove(row: ScheduleGame): Promise<void> {
    if (this.deleting() !== null) return;
    this.deleting.set(row.gameId);
    try {
      const { removed } = await this.removeCall.run({
        gameId: row.gameId,
        shownStatus: row.status,
      });
      this.report({ kind: 'undoable', text: DELETED, undoable: { of: 'delete', removed } });
    } catch (failure) {
      const refusal = refusalOf(failure);
      if (refusal) return this.refuseDelete({ gameId: row.gameId, ...refusal });
      const stillListed = this.games().some(({ gameId }) => gameId === row.gameId);
      this.fail(deleteFailureView(failure, stillListed));
    } finally {
      this.deleting.set(null);
    }
  }

  protected deleteDismissed({ gameId, deleted }: DeleteGameOutcome): void {
    if (!deleted) return this.focusFirstOf(deleteButton(gameId), '#schedule-heading');
    this.report({ kind: 'deleted', text: DELETED });
  }

  protected askToRemoveDrafts(event: Event): void {
    if (this.deleting() !== null) return;
    this.clearOutcome();
    if (!this.online()) return this.fail(confirmAlertView('offline', DELETE_DRAFTS_TEXTS));
    const count = this.drafts().length;
    this.askFirst().ask({
      question: { icon: 'lucideTrash2', action: 'Delete draft games', ...deleteDraftsText(count) },
      opener: event.currentTarget as HTMLElement,
      run: () => this.removeDrafts(count),
      whenOpenerGone: () => this.focusFirstOf('#schedule-heading'),
    });
  }

  /** `expected` is the count the organizer agreed to, so the server refuses drafts that changed since. */
  private async removeDrafts(expected: number): Promise<void> {
    if (this.deleting() !== null) return;
    const drafts = this.drafts();
    // Read before the call, while the games the settings come from are still listed.
    const draft =
      drafts.length === this.games().length ? startingDraft(this.generateSource()) : null;
    this.deleting.set('drafts');
    try {
      const { removed } = await this.removeDraftsCall.run({
        seasonId: this.season().seasonId,
        expected,
      });
      this.generateDraft.set(draft);
      this.report({
        kind: 'undoable',
        text: draftsDeletedText(removed.length),
        undoable: { of: 'drafts', removed },
      });
    } catch (failure) {
      this.fail(deleteDraftsFailureView(failure));
    } finally {
      this.deleting.set(null);
    }
  }

  protected async undo(undoable: Undoable): Promise<void> {
    if (this.undoing()) return;
    this.undoNote.set(null);
    if (!this.online()) {
      this.undoNote.set(this.undoOfflineNote());
      return;
    }
    this.undoing.set(true);
    try {
      this.report(await this.undone(undoable));
    } catch (failure) {
      this.undoNote.set(
        failure instanceof ConvexOfflineError
          ? this.undoOfflineNote()
          : (refusalOf(failure)?.message ?? UNDO_FAILED[undoable.of]),
      );
    } finally {
      this.undoing.set(false);
    }
  }

  private undone(undoable: Undoable): Promise<Outcome> {
    switch (undoable.of) {
      case 'update':
        return this.restoreDetails(undoable);
      case 'delete':
        return this.restoreRemoved(undoable.removed);
      case 'drafts':
        return this.restoreDrafts(undoable.removed);
      case 'generate':
        return this.removeMade(undoable);
    }
  }

  private async restoreDetails({
    gameId,
    saved,
  }: Pick<GameSaved, 'gameId' | 'saved'>): Promise<Outcome> {
    await this.undoUpdateCall.run({ gameId, ...saved });
    return { kind: 'restored', text: 'Earlier details restored.' };
  }

  private async restoreDrafts(games: RemovedDrafts): Promise<Outcome> {
    await this.undoRemoveDraftsCall.run({ seasonId: this.season().seasonId, games });
    this.generateDraft.set(null);
    return { kind: 'restored', text: draftsRestoredText(games.length) };
  }

  private async restoreRemoved(removed: Removed): Promise<Outcome> {
    const { teamAId, teamBId, date, startTime, locationId } = removed;
    const game = { teamAId, teamBId, date, startTime, locationId };
    await this.undoRemoveCall.run({ seasonId: this.season().seasonId, game });
    return { kind: 'restored', text: 'Game restored as a draft.' };
  }

  private async removeMade({ made, draft }: GamesMade): Promise<Outcome> {
    const seasonId = this.season().seasonId;
    const { removedIds, keptCount } = await this.undoGenerateCall.run({ seasonId, made });
    this.generateDraft.set(draft);
    return { kind: 'removed', text: removedText(removedIds.length, keptCount) };
  }

  private showAdd(opener: HTMLElement): void {
    if (this.busy()) return;
    this.editor.set({ row: null });
    this.openPanel(this.gamePanel(), opener, [ADD_LINK, HEADING]);
  }

  private showGenerate(opener: HTMLElement): void {
    if (this.busy()) return;
    this.openPanel(this.generatePanel(), opener, [GENERATE_LINK, HEADING]);
  }

  private openPanel(panel: FormPanel, opener: HTMLElement, fallbacks: string[]): void {
    this.opened = { opener, fallbacks };
    panel.open(opener);
  }

  /** The panel returns focus to its opener, which a change to the schedule can have removed. */
  private focusIfOpenerGone(): void {
    const opened = this.opened;
    if (opened && !opened.opener.isConnected) this.focusFirstOf(...opened.fallbacks);
  }

  private landOnceSettled(): void {
    if (!this.landing.pending() || !this.settled()) return;
    this.landing.settle();
    const fragment = this.route.snapshot.fragment;
    this.focusAfterRender(() => this.land(fragment));
  }

  private land(fragment: string | null): void {
    const section = this.section().nativeElement;
    const selector =
      fragment === ADD_GAME_FRAGMENT
        ? ADD_LINK
        : fragment === GENERATE_GAMES_FRAGMENT
          ? GENERATE_LINK
          : null;
    const link = selector && section.querySelector<HTMLElement>(selector);
    if (!link) return this.sectionJump.jump(section);
    section.scrollIntoView();
    if (selector === ADD_LINK) this.showAdd(link);
    else this.showGenerate(link);
  }

  private clearOutcome(): void {
    this.outcome.set(null);
    this.undoNote.set(null);
    this.failure.set(null);
    this.refusedDelete.set(null);
  }

  /** The control pressed has gone: its row, the dialog, or Undo. */
  private report(outcome: Outcome): void {
    this.outcome.set(outcome);
    this.focusAfterRender(() => this.statusBox()?.nativeElement.focus());
  }

  private fail(view: ConfirmAlertView): void {
    this.failure.set(view);
    this.focusAfterRender(() => this.failureAlert()?.focus());
  }

  private refuseDelete(refused: RefusedDelete): void {
    this.refusedDelete.set(refused);
    this.focusAfterRender(() => this.failureAlert()?.focus());
  }

  private undoOfflineNote(): string {
    return `${offlineTitle(this.cause(), 'undone')} Try again when you're connected.`;
  }

  private focusFirstOf(...selectors: string[]): void {
    this.focusAfterRender(() => {
      for (const selector of selectors) {
        const element = this.section().nativeElement.querySelector<HTMLElement>(selector);
        if (element) return element.focus();
      }
    });
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
