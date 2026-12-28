import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCheck, lucideCircleAlert, lucideUndo2 } from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../../convex/_generated/dataModel';
import type { LeagueGameField } from '../../../../convex/lib/leagueGameInput';
import {
  api,
  ConvexOfflineError,
  injectMutation,
  injectOfflineCause,
  injectOnline,
  offlineTitle,
} from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { HlmCard } from '../../ui/card';
import { HlmFieldImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { HlmSelectImports } from '../../ui/select';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../admin/button-classes';
import { FOOTER_STATUS } from '../admin/footer-status';
import { injectSectionJump } from '../admin/section-jump';
import { STICKY_FOOTER_CLEARANCE, StickyFooter } from '../admin/sticky-footer';
import { StickyFooterFocus } from '../admin/sticky-footer-focus';
import {
  GAME_ALERTS,
  SeasonGameFormState,
  type GameFormSource,
  type ScheduleGame,
} from './season-game-form-state';
import { ADD_GAME_FRAGMENT } from './season-schedule-landing';
import { refusalOf } from '../league/league-game-refusal';

type Saved = FunctionReturnType<typeof api.leagueGames.update>;

type Status =
  | { kind: 'added' }
  | { kind: 'saved'; gameId: Id<'leagueGames'>; saved: Saved; text: string }
  | { kind: 'restored' };

const UNDO_FAILED = 'The earlier details could not be restored. Try again.';

const FIELD_IDS: Record<LeagueGameField, string> = {
  teamAId: 'game-team-a',
  teamBId: 'game-team-b',
  date: 'game-date',
  startTime: 'game-time',
  locationId: 'game-location',
};

@Component({
  selector: 'app-season-game-form',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    FormField,
    HlmCard,
    HlmFieldImports,
    HlmInputImports,
    HlmSelectImports,
    HlmSpinner,
    MousePressKeepsFocus,
    NgIcon,
    StickyFooter,
    StickyFooterFocus,
  ],
  providers: [provideIcons({ lucideCheck, lucideCircleAlert, lucideUndo2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section
      #section
      [id]="fragment"
      tabindex="-1"
      aria-labelledby="add-game-heading"
      hlmCard
      size="bare"
      class="max-w-2xl overflow-clip focus:outline-none"
    >
      <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
        <h2 id="add-game-heading" class="font-semibold">
          {{ game.editing() ? 'Edit game' : 'Add a game' }}
        </h2>
      </div>
      <form
        #formElement
        appStickyFooterFocus
        novalidate
        aria-labelledby="add-game-heading"
        class="px-4 py-4 md:px-5 md:py-5"
        (submit)="submit($event)"
      >
        @if (game.alert(); as kind) {
          @if (kind === 'offline') {
            <app-admin-offline-alert
              #failureAlert
              [description]="alerts.offline.description"
              class="mb-5"
            />
          } @else {
            <app-admin-alert
              #failureAlert
              kind="error"
              [title]="alerts[kind].title"
              [description]="alerts[kind].description"
              class="mb-5"
            />
          }
        }
        <div hlmFieldGroup [class]="clearanceClass">
          <div class="grid gap-6 sm:grid-cols-2">
            @for (team of teamFields; track team.field) {
              <div
                hlmField
                [attr.data-matches-spartan-invalid]="game.errors[team.field]() ? 'true' : null"
              >
                <label hlmFieldLabel [attr.for]="ids[team.field]">{{ team.label }}</label>
                <hlm-select
                  [value]="game.model()[team.field] || null"
                  [itemToString]="teamName"
                  (valueChange)="choose(team.field, $event)"
                >
                  <button
                    type="button"
                    brnSelectTrigger
                    hlmSelectTrigger
                    [id]="ids[team.field]"
                    [forceInvalid]="game.errors[team.field]() !== null"
                    [attr.aria-describedby]="describedBy(team.field)"
                    (blur)="left(team.field, $event)"
                  >
                    <span hlmSelectValue placeholder="Choose a team"></span>
                  </button>
                  <hlm-select-content *hlmSelectPortal>
                    @for (option of source().teams; track option.teamId) {
                      <hlm-select-item [value]="option.teamId">{{ option.name }}</hlm-select-item>
                    }
                  </hlm-select-content>
                </hlm-select>
                @if (game.errors[team.field](); as error) {
                  <div hlmFieldError [id]="ids[team.field] + '-error'">
                    <ng-icon
                      name="lucideCircleAlert"
                      class="mt-0.5 shrink-0 text-base"
                      aria-hidden="true"
                    />
                    <span>{{ error }}</span>
                  </div>
                }
              </div>
            }
          </div>
          <div class="grid gap-6 sm:grid-cols-2">
            @for (when of whenFields; track when.field) {
              <div
                hlmField
                [attr.data-matches-spartan-invalid]="game.errors[when.field]() ? 'true' : null"
                [attr.data-invalid]="game.errors[when.field]() ? 'true' : null"
              >
                <label hlmFieldLabel [attr.for]="ids[when.field]">{{ when.label }}</label>
                <input
                  hlmInput
                  [id]="ids[when.field]"
                  [type]="when.field === 'date' ? 'date' : 'time'"
                  autocomplete="off"
                  [formField]="game.fields[when.field]"
                  (blur)="left(when.field, $event)"
                  [attr.aria-describedby]="describedBy(when.field)"
                  [attr.aria-invalid]="game.errors[when.field]() ? 'true' : null"
                  [attr.data-invalid]="game.errors[when.field]() ? 'true' : null"
                  [attr.data-matches-spartan-invalid]="game.errors[when.field]() ? 'true' : null"
                />
                @if (game.errors[when.field](); as error) {
                  <div hlmFieldError [id]="ids[when.field] + '-error'">
                    <ng-icon
                      name="lucideCircleAlert"
                      class="mt-0.5 shrink-0 text-base"
                      aria-hidden="true"
                    />
                    <span>{{ error }}</span>
                  </div>
                }
              </div>
            }
          </div>
          <div
            hlmField
            [attr.data-matches-spartan-invalid]="game.errors.locationId() ? 'true' : null"
          >
            <label hlmFieldLabel [attr.for]="ids.locationId">Location</label>
            <hlm-select
              [value]="game.model().locationId || null"
              [itemToString]="locationName"
              (valueChange)="choose('locationId', $event)"
            >
              <button
                type="button"
                brnSelectTrigger
                hlmSelectTrigger
                [id]="ids.locationId"
                [forceInvalid]="game.errors.locationId() !== null"
                [attr.aria-describedby]="describedBy('locationId')"
                (blur)="left('locationId', $event)"
              >
                <span hlmSelectValue placeholder="Choose a location"></span>
              </button>
              <hlm-select-content *hlmSelectPortal>
                @for (option of source().locations; track option.locationId) {
                  <hlm-select-item [value]="option.locationId">{{ option.name }}</hlm-select-item>
                }
              </hlm-select-content>
            </hlm-select>
            @if (game.errors.locationId(); as error) {
              <div hlmFieldError [id]="ids.locationId + '-error'">
                <ng-icon
                  name="lucideCircleAlert"
                  class="mt-0.5 shrink-0 text-base"
                  aria-hidden="true"
                />
                <span>{{ error }}</span>
              </div>
            }
          </div>
        </div>
        <div appStickyFooter>
          <div role="status" data-slot="game-status">
            @if (status(); as status) {
              <div #statusBox tabindex="-1" [class]="statusClass">
                <ng-icon name="lucideCheck" class="shrink-0 text-base" aria-hidden="true" />
                @switch (status.kind) {
                  @case ('added') {
                    <span class="font-medium"
                      >Game added. Add another, or publish the schedule.</span
                    >
                  }
                  @case ('saved') {
                    <span class="font-medium">{{ status.text }}</span>
                    <button
                      type="button"
                      appMousePressKeepsFocus
                      class="inline-flex items-center gap-1 rounded-md font-medium underline underline-offset-4 pointer-coarse:min-h-11"
                      [class.opacity-50]="!online() && !undoing()"
                      [attr.aria-disabled]="undoing() || !online() ? 'true' : null"
                      (click)="undo(status)"
                    >
                      <ng-icon name="lucideUndo2" class="text-base" aria-hidden="true" />{{
                        undoing() ? 'Undoing…' : 'Undo'
                      }}
                    </button>
                    @if (undoNote(); as note) {
                      <span class="basis-full">{{ note }}</span>
                    }
                  }
                  @case ('restored') {
                    <span class="font-medium">Earlier details restored.</span>
                  }
                }
              </div>
            }
          </div>
          <div class="flex gap-3">
            <button
              type="submit"
              data-slot="button"
              appMousePressKeepsFocus
              [class]="submitClass"
              [class.opacity-50]="!online() && !game.submitting()"
              [attr.aria-disabled]="game.submitting() || !online() ? 'true' : null"
            >
              @if (game.submitting()) {
                <hlm-spinner data-icon="inline-start" />{{ game.editing() ? 'Saving…' : 'Adding…' }}
              } @else {
                {{ game.editing() ? 'Save game' : 'Add game' }}
              }
            </button>
            @if (game.editing()) {
              <button
                type="button"
                data-slot="button"
                appMousePressKeepsFocus
                [class]="cancelClass"
                [attr.aria-disabled]="game.submitting() ? 'true' : null"
                (click)="cancel()"
              >
                Cancel
              </button>
            }
          </div>
        </div>
      </form>
    </section>
  `,
})
export class SeasonGameForm implements OnInit {
  private readonly injector = inject(Injector);
  private readonly createCall = injectMutation(api.leagueGames.create);
  private readonly updateCall = injectMutation(api.leagueGames.update);
  private readonly undoCall = injectMutation(api.leagueGames.undoUpdate);
  private readonly cause = injectOfflineCause();

  readonly seasonId = input.required<Id<'seasons'>>();
  readonly source = input.required<GameFormSource>();
  readonly cancelled = output<ScheduleGame>();

  protected readonly online = injectOnline();
  protected readonly game = new SeasonGameFormState(() => this.source());
  protected readonly fragment = ADD_GAME_FRAGMENT;
  protected readonly ids = FIELD_IDS;
  protected readonly alerts = GAME_ALERTS;
  protected readonly teamFields = [
    { field: 'teamAId', label: 'Team A' },
    { field: 'teamBId', label: 'Team B' },
  ] as const;
  protected readonly whenFields = [
    { field: 'date', label: 'Date' },
    { field: 'startTime', label: 'Start time' },
  ] as const;
  protected readonly submitClass = `${PRIMARY_BUTTON} flex-1`;
  protected readonly cancelClass = OUTLINE_BUTTON;
  protected readonly clearanceClass = STICKY_FOOTER_CLEARANCE;
  protected readonly statusClass = `${FOOTER_STATUS} flex flex-wrap items-center gap-x-3 gap-y-1`;

  protected readonly teamName = (teamId: string): string =>
    this.source().teams.find((team) => team.teamId === teamId)?.name ?? '';
  protected readonly locationName = (id: string): string =>
    this.source().locations.find(({ locationId }) => locationId === id)?.name ?? '';

  protected readonly status = signal<Status | null>(null);
  protected readonly undoing = signal(false);
  protected readonly undoNote = signal<string | null>(null);

  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');
  private readonly formElement = viewChild.required<ElementRef<HTMLFormElement>>('formElement');
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');
  private readonly statusBox = viewChild<ElementRef<HTMLElement>>('statusBox');
  private readonly sectionJump = injectSectionJump((section) =>
    section.querySelector<HTMLElement>(`#${FIELD_IDS.teamAId}`),
  );

  ngOnInit(): void {
    this.game.start();
  }

  jumpTo(): void {
    this.sectionJump.jump(this.section().nativeElement);
  }

  edit(row: ScheduleGame): void {
    if (this.game.submitting()) return;
    this.clearStatus();
    this.game.edit(row);
    this.jumpTo();
  }

  gameDeleted(gameId: Id<'leagueGames'>): void {
    if (this.game.editing()?.gameId === gameId) this.game.stopEditing();
    const status = this.status();
    if (status?.kind === 'saved' && status.gameId === gameId) this.clearStatus();
  }

  protected choose(field: LeagueGameField, value: string | null | undefined): void {
    if (value) this.game.choose(field, value);
  }

  protected left(field: LeagueGameField, { relatedTarget }: FocusEvent): void {
    const stayedInForm =
      relatedTarget instanceof Node && this.formElement().nativeElement.contains(relatedTarget);
    this.game.left(field, { stayedInForm });
  }

  protected describedBy(field: LeagueGameField): string | null {
    return this.game.errors[field]() ? `${FIELD_IDS[field]}-error` : null;
  }

  protected cancel(): void {
    const row = this.game.editing();
    if (!row || this.game.submitting()) return;
    this.game.stopEditing();
    this.cancelled.emit(row);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.game.submitting() || this.undoing()) return;
    this.clearStatus();
    const editing = this.game.editing();
    if (editing) return this.save(editing);
    const seasonId = this.seasonId();
    const outcome = await this.game.submit(this.online(), (values) =>
      this.createCall.run({ seasonId, ...values }),
    );
    if (!outcome.sent) return this.showRefusal(outcome);
    this.game.clearTeams();
    this.status.set({ kind: 'added' });
    this.focusField('teamAId');
  }

  private async save({ gameId }: ScheduleGame): Promise<void> {
    const outcome = await this.game.submit(this.online(), (values) =>
      this.updateCall.run({ gameId, ...values }),
    );
    if (!outcome.sent) return this.showRefusal(outcome);
    this.game.stopEditing();
    const seen = outcome.result.written.status === 'published';
    this.status.set({
      kind: 'saved',
      gameId,
      saved: outcome.result,
      text: seen ? 'Game changed. Players see the new details.' : 'Game changed.',
    });
  }

  protected async undo(shown: Extract<Status, { kind: 'saved' }>): Promise<void> {
    if (this.undoing()) return;
    this.undoNote.set(null);
    if (!this.online()) {
      this.undoNote.set(this.undoOfflineNote());
      return;
    }
    this.undoing.set(true);
    try {
      await this.undoCall.run({ gameId: shown.gameId, ...shown.saved });
      if (this.status() !== shown) return;
      this.status.set({ kind: 'restored' });
      // The Undo button that had focus is gone.
      this.focusAfterRender(() => this.statusBox()?.nativeElement.focus());
    } catch (failure) {
      this.undoNote.set(
        failure instanceof ConvexOfflineError
          ? this.undoOfflineNote()
          : (refusalOf(failure)?.message ?? UNDO_FAILED),
      );
    } finally {
      this.undoing.set(false);
    }
  }

  private showRefusal(outcome: { focus: LeagueGameField } | { alert: unknown }): void {
    if ('focus' in outcome) this.focusField(outcome.focus);
    else this.focusAfterRender(() => this.failureAlert()?.focus());
  }

  private clearStatus(): void {
    this.status.set(null);
    this.undoNote.set(null);
  }

  private undoOfflineNote(): string {
    return `${offlineTitle(this.cause(), 'undone')} Try again when you're connected.`;
  }

  private focusField(field: LeagueGameField): void {
    this.focusAfterRender(() =>
      this.formElement().nativeElement.querySelector<HTMLElement>(`#${FIELD_IDS[field]}`)?.focus(),
    );
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
