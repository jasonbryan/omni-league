import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideEraser, lucidePencil, lucideUndo2 } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { leagueTiesAllowed, scoreDateHasCome } from '../../../../convex/lib/leagueResults';
import type { Score, SetsPerGame, Sport } from '../../../../convex/lib/sports';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { HlmBadge } from '../../ui/badge';
import { HlmSpinner } from '../../ui/spinner';
import { injectProgramArchived } from '../admin/program-archived';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import type { AlertText } from '../admin/alert-text';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../admin/button-classes';
import { AskFirst } from '../admin/ask-first';
import type { ConfirmAlertView } from '../admin/confirm-dialog';
import { GameResultForm } from '../admin/game-result-form';
import { GameResultDraft, type ResultBody } from '../admin/game-result-state';
import {
  CLEARED_TEXT,
  CONFIRM_OFFLINE,
  RESTORE_OFFLINE,
  UNDO_AFTER_SETS_CHANGE,
  UNDO_OFFLINE,
  clearFailedText,
  confirmFailedText,
  confirmedText,
  playedText,
  reportLines,
  restoreFailedText,
  restoredText,
  savedText,
  undoFailedText,
  undoneText,
} from '../admin/game-result-text';
import { refusalMessageOf, refusalOf } from '../league/league-game-refusal';
import type { ScheduleGame } from './season-game-form-state';
import { gameName, scoreFromText, waitingOnText } from './season-schedule-text';

interface Undo {
  /** The result the game holds until something else changes it; `null` after a clear. */
  resultEnteredAt: number | null;
  /** What the undo puts back, or `null` to leave the game with no result. */
  restore: ResultBody | null;
  teamIds: string;
}

interface Status {
  text: AlertText;
  undo: Undo | null;
}

interface Change {
  /** The button that shows it is working: a report's team, or the action. */
  busy: string;
  offline: string;
  failed: (refusal: string | null) => AlertText;
  run: () => Promise<Status>;
}

interface Stored {
  score: Score;
  forfeitTeamId?: Id<'teams'> | null;
}

/** These say the page acted on a report or a result that is gone, so its status no longer holds. */
const STALE_CODES = ['resultExists', 'resultChanged', 'reportChanged'];

const bodyOf = ({ score, forfeitTeamId }: Stored): ResultBody =>
  forfeitTeamId ? { forfeitTeamId } : { score };

const TEXT_BUTTON =
  'inline-flex items-center gap-1 rounded-md font-medium underline underline-offset-4 pointer-coarse:min-h-11';

/** A published game's reports and result in its schedule row, with what the organizer can do about them now. */
@Component({
  selector: 'app-season-game-score',
  imports: [AdminAlert, AdminOfflineAlert, AskFirst, GameResultForm, HlmBadge, HlmSpinner, NgIcon],
  providers: [provideIcons({ lucideEraser, lucidePencil, lucideUndo2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (played(); as played) {
      <p data-slot="game-result" class="mt-1 text-muted-foreground wrap-anywhere">{{ played }}</p>
    }
    @if (status(); as status) {
      <app-admin-alert
        #statusAlert
        class="mt-2"
        kind="success"
        [title]="status.text.title"
        [description]="status.text.description"
      >
        @if (undoable(); as undoable) {
          <button
            type="button"
            [class]="textButton"
            [class.opacity-50]="!online() && busy() !== 'undo'"
            [attr.aria-disabled]="busy() !== null || !online() ? 'true' : null"
            (click)="undo(undoable)"
          >
            @if (busy() === 'undo') {
              <hlm-spinner data-icon="inline-start" />Undoing…
            } @else {
              <ng-icon name="lucideUndo2" class="text-base" aria-hidden="true" />Undo
            }
          </button>
        }
      </app-admin-alert>
    }
    @if (failure(); as failure) {
      <div data-slot="score-failure" class="mt-2">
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
    @if (formMode(); as mode) {
      <app-game-result-form
        [draft]="draft"
        [idPrefix]="idPrefix()"
        [sport]="sport()"
        [setsPerGame]="setsPerGame()"
        [teamNames]="teamNames()"
        [correcting]="mode.correcting"
        (submitted)="submit(mode)"
        (cancelled)="cancel()"
      />
    } @else {
      @if (reports().length > 0) {
        <div data-slot="reports" class="mt-2 flex flex-col gap-2">
          <p class="flex flex-wrap items-center gap-x-2">
            <span hlmBadge variant="secondary">Reported</span>
            @if (reports().length > 1) {
              <span class="text-muted-foreground">The two teams reported different scores.</span>
            }
          </p>
          <ul role="list" class="flex flex-col gap-2">
            @for (line of reports(); track line.report.teamId) {
              <li data-slot="report" class="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span class="text-muted-foreground wrap-anywhere">{{ line.text }}</span>
                @if (takesScore()) {
                  <button
                    type="button"
                    data-slot="button"
                    [class]="primaryButton"
                    [class.opacity-50]="!online() && busy() !== line.report.teamId"
                    [attr.aria-disabled]="busy() !== null || !online() ? 'true' : null"
                    (click)="confirm(line.report)"
                  >
                    @if (busy() === line.report.teamId) {
                      <hlm-spinner data-icon="inline-start" />Confirming…
                    } @else {
                      Confirm<span class="sr-only">
                        the score reported by {{ line.report.teamName }}, {{ name() }}</span
                      >
                    }
                  </button>
                }
              </li>
            }
          </ul>
        </div>
      }
      @if (archived() ? null : blocked(); as blocked) {
        <p data-slot="score-blocked" class="mt-2 text-muted-foreground wrap-anywhere">
          {{ blocked }}
        </p>
      }
      <div class="mt-2 flex flex-wrap gap-2 empty:hidden">
        @if (takesScore()) {
          <button
            #openButton
            type="button"
            data-slot="button"
            [class]="outlineButton"
            (click)="openForm()"
          >
            @if (game().result || reports().length > 0) {
              <ng-icon name="lucidePencil" data-icon="inline-start" aria-hidden="true" />Correct
              score
            } @else {
              Enter result
            }
            <span class="sr-only">{{ name() }}</span>
          </button>
        }
        @if (archived() ? null : game().result; as result) {
          <button
            type="button"
            data-slot="button"
            [class]="outlineButton"
            [class.opacity-50]="!online() && busy() !== 'clear'"
            [attr.aria-disabled]="busy() !== null || !online() ? 'true' : null"
            aria-haspopup="dialog"
            (click)="askToClear(result, $event)"
          >
            @if (busy() === 'clear') {
              <hlm-spinner data-icon="inline-start" />Clearing…
            } @else {
              <ng-icon name="lucideEraser" data-icon="inline-start" aria-hidden="true" />Clear<span
                class="sr-only"
              >
                the result of {{ name() }}</span
              >
            }
          </button>
        }
      </div>
    }
    <app-ask-first />
  `,
})
export class SeasonGameScore {
  readonly game = input.required<ScheduleGame>();
  readonly sport = input.required<Sport>();
  readonly setsPerGame = input.required<SetsPerGame>();
  /** The page's clock as a calendar date (`dateAtUtcMinus12`). */
  readonly today = input.required<string>();

  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly confirmCall = injectMutation(api.leagueGames.confirmResult);
  private readonly enterCall = injectMutation(api.leagueGames.enterResult);
  private readonly forfeitCall = injectMutation(api.leagueGames.enterForfeit);
  private readonly clearCall = injectMutation(api.leagueGames.clearResult);

  protected readonly archived = injectProgramArchived();
  protected readonly online = injectOnline();
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly textButton = TEXT_BUTTON;

  /** `expected` is the result the form was opened on, so one entered since is not overwritten unseen. */
  protected readonly formMode = signal<{ correcting: boolean; expected?: number } | null>(null);
  protected readonly status = signal<Status | null>(null);
  protected readonly failure = signal<ConfirmAlertView | null>(null);
  protected readonly busy = signal<string | null>(null);

  protected readonly draft = new GameResultDraft(
    () => this.sport(),
    () => this.setsPerGame(),
    () => leagueTiesAllowed(this.sport()),
    refusalMessageOf,
  );

  private readonly statusAlert = viewChild<AdminAlert>('statusAlert');
  private readonly askFirst = viewChild.required(AskFirst);
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');
  private readonly openButton = viewChild<ElementRef<HTMLElement>>('openButton');
  private readonly form = viewChild(GameResultForm);

  protected readonly idPrefix = computed(() => `result-${this.game().gameId}`);
  protected readonly name = computed(() => gameName(this.game()));
  protected readonly teamNames = computed(() => {
    const { teamA, teamB } = this.game();
    return [teamA.name, teamB.name] as const;
  });
  private readonly teamIds = computed(() => {
    const { teamA, teamB } = this.game();
    return [teamA.teamId, teamB.teamId] as const;
  });

  protected readonly reports = computed(() => {
    const { teamA, result, reports } = this.game();
    if (result) return [];
    const [nameA, nameB] = this.teamNames();
    return reportLines(
      this.teamNames(),
      reports.map((report) => ({
        ...report,
        teamName: report.teamId === teamA.teamId ? nameA : nameB,
      })),
    );
  });

  /** Why the game takes no score now, or `null` when it does. */
  protected readonly blocked = computed(() => {
    const game = this.game();
    if (!scoreDateHasCome(game, this.today())) return scoreFromText(game.date);
    const waiting = [game.teamA, game.teamB].filter(({ confirmed }) => !confirmed);
    return waiting.length > 0 ? waitingOnText(waiting.map(({ name }) => name)) : null;
  });

  protected readonly takesScore = computed(() => this.blocked() === null && !this.archived());

  protected readonly played = computed(() => {
    const { result } = this.game();
    if (!result) return null;
    return playedText({
      teams: this.teamNames(),
      score: result.score,
      winnerName: this.nameOf(result.winnerTeamId),
      forfeitName: this.nameOf(result.forfeitTeamId),
    });
  });

  protected readonly undoable = computed(() => {
    const undo = this.status()?.undo;
    if (!undo || this.archived()) return null;
    const stored = this.game().result?.resultEnteredAt ?? null;
    return undo.resultEnteredAt === stored && undo.teamIds === this.teamIds().join() ? undo : null;
  });

  protected openForm(): void {
    const { result } = this.game();
    const [lone, ...rest] = this.reports();
    const reported = lone && rest.length === 0 ? lone.report.score : null;
    this.status.set(null);
    this.failure.set(null);
    this.draft.load(
      result ?? (reported && { score: reported, forfeitTeamId: null }),
      this.teamIds(),
    );
    this.formMode.set({
      correcting: result !== null,
      ...(result && { expected: result.resultEnteredAt }),
    });
    this.focusAfterRender(() => this.form()?.focusTarget(this.draft.forfeit() ? 'forfeit' : 'a1'));
  }

  protected cancel(): void {
    if (this.draft.submitting()) return;
    this.formMode.set(null);
    this.focusAfterRender(() => this.openButton()?.nativeElement.focus());
  }

  protected async submit({
    correcting,
    expected,
  }: {
    correcting: boolean;
    expected?: number;
  }): Promise<void> {
    if (this.draft.submitting()) return;
    const outcome = await this.draft.submit(this.online(), this.teamIds(), (body) =>
      this.enter(body, expected),
    );
    if (outcome.sent) {
      this.formMode.set(null);
      const { winnerName } = outcome.result;
      this.showStatus({
        text: savedText(winnerName, null, correcting, 'pool'),
        undo: this.undoOf(outcome.result),
      });
    } else if ('focus' in outcome) {
      this.focusAfterRender(() => this.form()?.focusTarget(outcome.focus));
    } else {
      this.focusAfterRender(() => this.form()?.focusAlert());
    }
  }

  protected confirm({ teamId, reportedAt }: ScheduleGame['reports'][number]): Promise<void> {
    const { gameId } = this.game();
    return this.change({
      busy: teamId,
      offline: CONFIRM_OFFLINE,
      failed: confirmFailedText,
      run: async () => {
        const saved = await this.confirmCall.run({ gameId, teamId, expected: reportedAt });
        return {
          text: confirmedText(saved.winnerName, null, 'pool'),
          undo: this.undoOf(saved),
        };
      },
    });
  }

  protected askToClear(result: { resultEnteredAt: number }, event: Event): void {
    if (this.busy() !== null) return;
    this.askFirst().ask({
      question: {
        icon: 'lucideEraser',
        heading: 'Clear the result?',
        body: `The score of ${this.name()} is removed. You can undo this right after.`,
        action: 'Clear result',
      },
      opener: event.currentTarget as HTMLElement,
      run: () => this.clear(result),
      whenOpenerGone: () => this.openButton()?.nativeElement.focus(),
    });
  }

  private clear({ resultEnteredAt }: { resultEnteredAt: number }): Promise<void> {
    const { gameId } = this.game();
    return this.change({
      busy: 'clear',
      offline: UNDO_OFFLINE,
      failed: clearFailedText,
      run: async () => {
        const cleared = await this.clearCall.run({ gameId, expected: resultEnteredAt });
        return { text: CLEARED_TEXT, undo: this.undoOf(cleared) };
      },
    });
  }

  protected undo({ resultEnteredAt, restore }: Undo): Promise<void> {
    const { gameId } = this.game();
    if (resultEnteredAt === null) {
      return this.change({
        busy: 'undo',
        offline: RESTORE_OFFLINE,
        failed: restoreFailedText,
        run: async () => {
          const saved = await this.enter(restore!);
          return { text: restoredText(saved.winnerName, null, 'pool'), undo: null };
        },
      });
    }
    return this.change({
      busy: 'undo',
      offline: UNDO_OFFLINE,
      failed: undoFailedText,
      run: async () => {
        if (restore) await this.enter(restore, resultEnteredAt);
        else await this.clearCall.run({ gameId, expected: resultEnteredAt });
        return { text: undoneText(restore !== null), undo: null };
      },
    });
  }

  private enter(body: ResultBody, expected?: number) {
    const { gameId } = this.game();
    const stale = expected === undefined ? {} : { expected };
    return 'score' in body
      ? this.enterCall.run({ gameId, ...body, ...stale })
      : this.forfeitCall.run({ gameId, ...body, ...stale });
  }

  private undoOf({
    resultEnteredAt,
    previous,
  }: {
    resultEnteredAt: number | null;
    previous: Stored | null;
  }): Undo {
    return {
      resultEnteredAt,
      restore: previous && bodyOf(previous),
      teamIds: this.teamIds().join(),
    };
  }

  private nameOf(teamId: Id<'teams'> | null): string | null {
    const [nameA, nameB] = this.teamNames();
    if (teamId === null) return null;
    return teamId === this.teamIds()[0] ? nameA : nameB;
  }

  /** A refusal about a team that is not confirmed yet keeps the status, so its Undo works once the team is. */
  private async change({ busy, offline, failed, run }: Change): Promise<void> {
    if (this.busy() !== null) return;
    this.failure.set(null);
    if (!this.online()) return this.fail({ kind: 'offline', description: offline });
    this.busy.set(busy);
    try {
      this.showStatus(await run());
    } catch (failure) {
      if (failure instanceof ConvexOfflineError) {
        return this.fail({ kind: 'offline', description: offline });
      }
      const refusal = refusalOf(failure);
      if (refusal && STALE_CODES.includes(refusal.code)) this.status.set(null);
      // An Undo sends a score that was accepted before, so only the sets per game can now refuse it.
      const outdated = busy === 'undo' && refusal?.code === 'invalidScore';
      const reason = outdated ? UNDO_AFTER_SETS_CHANGE : (refusal?.message ?? null);
      this.fail({ kind: 'failed', ...failed(reason) });
    } finally {
      this.busy.set(null);
    }
  }

  /** The pressed button has gone with the form or the status; a reply that arrives after the user went elsewhere leaves focus there. */
  private showStatus(status: Status): void {
    this.status.set(status);
    this.focusAfterRender(() => {
      const active = this.document.activeElement;
      if (active === null || active === this.document.body) this.statusAlert()?.focus();
    });
  }

  private fail(view: ConfirmAlertView): void {
    this.failure.set(view);
    this.focusAfterRender(() => this.failureAlert()?.focus());
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
