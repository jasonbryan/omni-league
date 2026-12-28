import { DOCUMENT } from '@angular/common';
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
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePencil } from '@ng-icons/lucide';
import { POOL_PLAY_TIES, type Score, type Sport } from '../../../convex/lib/sports';
import { injectOnline } from '../core/data/convex';
import { MousePressKeepsFocus } from '../core/forms/mouse-press-keeps-focus';
import { keepFocusWhenAlertGoes, keepFocusWhenDestroyed } from '../core/replaced-focus';
import { AdminAlert } from '../organizations/admin/admin-alert';
import type { AlertText } from '../organizations/admin/alert-text';
import { AdminOfflineAlert } from '../organizations/admin/admin-offline-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../organizations/admin/button-classes';
import { GameResultDraft } from '../organizations/admin/game-result-state';
import { SAVE_OFFLINE, type GameStage } from '../organizations/admin/game-result-text';
import { GameScoreFields } from '../organizations/admin/game-score-fields';
import { HlmBadge } from '../ui/badge';
import { HlmSpinner } from '../ui/spinner';
import { reportedLine, reportedNote, reportedStatus, reportFailedText } from './score-report-text';

export interface ReportableGame {
  gameId: string;
  stage: GameStage;
  /** Names the game in the form's accessible name. */
  label: string;
  /** In the order of the game, `a` first. */
  teamNames: readonly [string, string];
  /** The team's own report. */
  report: { score: Score } | null;
}

/** A new game gets a new form, so no box or status carries over. */
@Component({
  selector: 'app-score-report-form',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    GameScoreFields,
    HlmBadge,
    HlmSpinner,
    MousePressKeepsFocus,
    NgIcon,
  ],
  providers: [provideIcons({ lucidePencil })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (status(); as status) {
      <app-admin-alert
        #statusAlert
        class="mt-3"
        kind="success"
        [title]="status.title"
        [description]="status.description"
      />
    }
    @if (formOpen()) {
      <form
        #form
        novalidate
        class="mt-3"
        [attr.aria-label]="'Report the score of ' + game().label"
        (submit)="submit($event)"
      >
        @if (draft.alert(); as kind) {
          @if (kind === 'offline') {
            <app-admin-offline-alert #formAlert [description]="saveOffline" class="mb-4" />
          } @else {
            <app-admin-alert
              #formAlert
              kind="error"
              [title]="failure().title"
              [description]="failure().description"
              class="mb-4"
            />
          }
        }
        <div class="flex flex-col gap-5">
          <app-game-score-fields
            [draft]="draft"
            [idPrefix]="idPrefix()"
            [sport]="sport()"
            [setsPerGame]="setsPerGame()"
            [teamNames]="game().teamNames"
          />
        </div>
        <div class="mt-4 flex flex-wrap gap-2">
          <button
            type="submit"
            appMousePressKeepsFocus
            data-slot="button"
            [class]="primaryButton"
            [class.opacity-50]="!online() && !draft.submitting()"
            [attr.aria-disabled]="draft.submitting() || !online() ? 'true' : null"
          >
            @if (draft.submitting()) {
              <hlm-spinner data-icon="inline-start" />Reporting…
            } @else {
              Report score
            }
          </button>
          @if (game().report) {
            <button
              type="button"
              data-slot="button"
              [class]="outlineButton"
              [attr.aria-disabled]="draft.submitting() ? 'true' : null"
              (click)="cancel()"
            >
              Cancel
            </button>
          }
        </div>
        <p role="status" class="sr-only">
          {{ draft.submitting() ? 'Reporting the score.' : '' }}
        </p>
      </form>
    } @else if (game().report) {
      <p class="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span hlmBadge variant="secondary">Reported</span>
        <span data-slot="reported"
          ><span class="text-muted-foreground">Your report: </span>{{ reportedText() }}</span
        >
      </p>
      <p class="mt-1 text-sm text-muted-foreground" data-slot="reported-note">
        {{ reportedNote() }}
      </p>
      @if (changeable()) {
        <button
          #openButton
          type="button"
          data-slot="button"
          [class]="outlineButton + ' mt-3'"
          (click)="edit()"
        >
          <ng-icon name="lucidePencil" data-icon="inline-start" aria-hidden="true" />Change score
        </button>
      }
    }
  `,
})
export class ScoreReportForm {
  readonly game = input.required<ReportableGame>();
  readonly sport = input.required<Sport>();
  readonly setsPerGame = input.required<number>();
  readonly send = input.required<(score: Score) => Promise<unknown>>();
  /** The server's own words for a refusal that is not about the score, or `null` for any other failure. */
  readonly refusalMessage = input.required<(failure: unknown) => string | null>();
  /** Whether the game takes a report now. One it already has shows either way, and a typed score is kept. */
  readonly changeable = input(true);
  /** Takes focus when the form goes with focus in it because the game takes no report any more. */
  readonly section = input<HTMLElement>();

  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly online = injectOnline();
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly saveOffline = SAVE_OFFLINE;

  protected readonly draft = new GameResultDraft(
    () => this.sport(),
    () => this.setsPerGame(),
    () => this.game().stage === 'pool' && POOL_PLAY_TIES[this.sport()],
    (failure) => this.refusalMessage()(failure),
  );
  private readonly editing = signal(false);
  protected readonly status = signal<AlertText | null>(null);

  protected readonly idPrefix = computed(() => `report-${this.game().gameId}`);
  protected readonly reportedText = computed(() => {
    const { report, teamNames } = this.game();
    return report ? reportedLine(teamNames, report.score) : '';
  });
  protected readonly reportedNote = computed(() => {
    const { stage } = this.game();
    return this.changeable() ? reportedNote(stage) : reportedStatus(stage).description;
  });
  protected readonly formOpen = computed(
    () => this.changeable() && (this.editing() || this.game().report === null),
  );
  protected readonly failure = computed(() => reportFailedText(this.draft.refusal()));

  private readonly form = viewChild<ElementRef<HTMLElement>>('form');
  private readonly statusAlert = viewChild<AdminAlert>('statusAlert');
  private readonly formAlert = viewChild<AdminAlert | AdminOfflineAlert>('formAlert');
  private readonly openButton = viewChild<ElementRef<HTMLElement>>('openButton');

  constructor() {
    effect(() => {
      this.changeable();
      untracked(() => this.draft.dropAlert());
    });
    keepFocusWhenAlertGoes(
      () => this.form()?.nativeElement,
      () => (this.changeable() ? undefined : this.section()),
    );
    keepFocusWhenDestroyed(() => this.section()?.focus({ preventScroll: true }));
  }

  protected edit(): void {
    const { report } = this.game();
    this.status.set(null);
    this.draft.load(report && { score: report.score, forfeitTeamId: null }, []);
    this.editing.set(true);
    this.focusAfterRender(() => this.focusBox('a1'));
  }

  protected cancel(): void {
    if (this.draft.submitting()) return;
    this.editing.set(false);
    this.focusAfterRender(() => this.openButton()?.nativeElement.focus());
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.draft.submitting()) return;
    const outcome = await this.draft.submitScore(this.online(), this.send());
    if (outcome.sent) {
      this.editing.set(false);
      this.status.set(reportedStatus(this.game().stage));
      this.focusAfterRender(() => this.focusStatusUnlessMoved());
    } else if ('focus' in outcome) {
      this.focusAfterRender(() => this.focusBox(outcome.focus));
    } else {
      this.focusAfterRender(() => this.formAlert()?.focus());
    }
  }

  /** The form and its Report score button are gone, so a reply that arrives after the user went elsewhere leaves focus there. */
  private focusStatusUnlessMoved(): void {
    const active = this.document.activeElement;
    if (active === null || active === this.document.body) this.statusAlert()?.focus();
  }

  private focusBox(box: string): void {
    this.host.nativeElement.querySelector<HTMLElement>(`#${this.idPrefix()}-${box}`)?.focus();
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
