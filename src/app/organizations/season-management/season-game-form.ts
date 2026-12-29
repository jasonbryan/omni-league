import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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
import { lucideCheck, lucideCircleAlert } from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../../convex/_generated/dataModel';
import type { LeagueGameField } from '../../../../convex/lib/leagueGameInput';
import { api, injectMutation, injectOnline } from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { HlmFieldImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { HlmSelectImports } from '../../ui/select';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../admin/button-classes';
import { FOOTER_STATUS } from '../admin/footer-status';
import { STICKY_FOOTER_CLEARANCE, StickyFooter } from '../admin/sticky-footer';
import { StickyFooterFocus } from '../admin/sticky-footer-focus';
import {
  GAME_ALERTS,
  SeasonGameFormState,
  type GameFormSource,
  type ScheduleGame,
} from './season-game-form-state';

export interface GameSaved {
  gameId: Id<'leagueGames'>;
  saved: FunctionReturnType<typeof api.leagueGames.update>;
  text: string;
}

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
    HlmFieldImports,
    HlmInputImports,
    HlmSelectImports,
    HlmSpinner,
    MousePressKeepsFocus,
    NgIcon,
    StickyFooter,
    StickyFooterFocus,
  ],
  providers: [provideIcons({ lucideCheck, lucideCircleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <form
      #formElement
      appStickyFooterFocus
      novalidate
      aria-labelledby="game-form-heading"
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
          @if (added()) {
            <div [class]="statusClass">
              <ng-icon name="lucideCheck" class="shrink-0 text-base" aria-hidden="true" />
              <span class="font-medium">Game added. Add another, or publish the schedule.</span>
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
  `,
})
export class SeasonGameForm implements OnInit {
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly createCall = injectMutation(api.leagueGames.create);
  private readonly updateCall = injectMutation(api.leagueGames.update);

  readonly seasonId = input.required<Id<'seasons'>>();
  readonly source = input.required<GameFormSource>();
  /** The game to edit, or `null` to add one. */
  readonly row = input.required<ScheduleGame | null>();
  readonly saved = output<GameSaved>();
  readonly cancelled = output<void>();

  protected readonly online = injectOnline();
  protected readonly game = new SeasonGameFormState(() => this.source());
  readonly saving = this.game.submitting.asReadonly();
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

  protected readonly added = signal(false);

  private readonly formElement = viewChild.required<ElementRef<HTMLFormElement>>('formElement');
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');

  ngOnInit(): void {
    const row = this.row();
    if (row) this.game.edit(row);
    else this.game.start();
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
    if (!this.game.submitting()) this.cancelled.emit();
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.game.submitting()) return;
    this.added.set(false);
    const editing = this.game.editing();
    if (editing) return this.save(editing);
    const seasonId = this.seasonId();
    const outcome = await this.game.submit(this.online(), (values) =>
      this.createCall.run({ seasonId, ...values }),
    );
    if (this.destroyRef.destroyed) return;
    if (!outcome.sent) return this.showRefusal(outcome);
    this.game.clearTeams();
    this.added.set(true);
    this.focusField('teamAId');
  }

  private async save({ gameId }: ScheduleGame): Promise<void> {
    const outcome = await this.game.submit(this.online(), (values) =>
      this.updateCall.run({ gameId, ...values }),
    );
    if (this.destroyRef.destroyed) return;
    if (!outcome.sent) return this.showRefusal(outcome);
    const seen = outcome.result.written.status === 'published';
    this.saved.emit({
      gameId,
      saved: outcome.result,
      text: seen ? 'Game changed. Players see the new details.' : 'Game changed.',
    });
  }

  private showRefusal(outcome: { focus: LeagueGameField } | { alert: unknown }): void {
    if ('focus' in outcome) this.focusField(outcome.focus);
    else this.focusAfterRender(() => this.failureAlert()?.focus());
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
