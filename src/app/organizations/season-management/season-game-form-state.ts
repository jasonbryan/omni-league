import { computed, linkedSignal, signal, type Signal, type WritableSignal } from '@angular/core';
import { form, required, type FieldTree } from '@angular/forms/signals';
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../../convex/_generated/dataModel';
import {
  LEAGUE_GAME_FIELDS,
  LEAGUE_GAME_MESSAGES,
  checkLeagueGame,
  type LeagueGameContext,
  type LeagueGameEntry,
  type LeagueGameField,
  type LeagueGameValues,
} from '../../../../convex/lib/leagueGameInput';
import { ConvexOfflineError, type api } from '../../core/data/convex';
import { ShownUntilValid } from '../../core/forms/shown-errors';
import type { AlertTexts } from '../admin/alert-text';
import { refusalOf } from '../league/league-game-refusal';

export type ScheduleGame = FunctionReturnType<typeof api.leagueGames.listForOrganizer>[number];

export interface GameLocation {
  locationId: Id<'locations'>;
  name: string;
}

export interface GameFormSource {
  today: string;
  seasonEndDate: string;
  teams: LeagueGameContext['teams'];
  locations: readonly GameLocation[];
  games: readonly ScheduleGame[];
}

export type GameAlertKind = 'offline' | 'failed' | 'limit' | 'gone';

const FAILED = 'The game could not be saved.';

export const GAME_ALERTS = {
  offline: { description: "The game is still here. Try again when you're connected." },
  failed: { title: FAILED, description: 'Check your connection and try again.' },
  limit: { title: FAILED, description: LEAGUE_GAME_MESSAGES.seasonGamesLimit },
  gone: {
    title: FAILED,
    description: 'It is no longer on the schedule. Press Cancel, then add it as a new game.',
  },
} as const satisfies AlertTexts<GameAlertKind>;

export type GameSubmitOutcome<Result> =
  | { sent: true; result: Result }
  | { sent: false; focus: LeagueGameField }
  | { sent: false; alert: GameAlertKind };

const EMPTY: LeagueGameEntry = {
  teamAId: '',
  teamBId: '',
  date: '',
  startTime: '',
  locationId: '',
};

const NO_TEAMS = { teamAId: '', teamBId: '' } as const;
const TEAM_FIELDS = ['teamAId', 'teamBId'] as const;

export const gameEntryOf = ({
  teamA,
  teamB,
  date,
  startTime,
  locationId,
}: ScheduleGame): LeagueGameEntry => ({
  teamAId: teamA.teamId,
  teamBId: teamB.teamId,
  date,
  startTime,
  locationId,
});

const fieldOf = (failure: unknown): LeagueGameField | null => {
  const data: unknown = failure instanceof ConvexError ? failure.data : null;
  const name = typeof data === 'object' && data !== null && 'field' in data ? data.field : null;
  return LEAGUE_GAME_FIELDS.find((field) => field === name) ?? null;
};

/** The rules and messages are `convex/lib/leagueGameInput.ts`, which `convex/leagueGames.ts` applies again. */
export class SeasonGameFormState {
  readonly model: WritableSignal<LeagueGameEntry>;
  readonly fields: FieldTree<LeagueGameEntry>;
  readonly editing = signal<ScheduleGame | null>(null);
  readonly submitting = signal(false);
  readonly alert = signal<GameAlertKind | null>(null);

  /** What the Add game form held when Edit was pressed. */
  private held: LeagueGameEntry = EMPTY;
  private readonly clientErrors = computed(() => {
    const { games, locations, ...source } = this.source();
    const editing = this.editing();
    const others = games.map((game) => ({ gameId: game.gameId, ...gameEntryOf(game) }));
    const stored = editing && (games.find(({ gameId }) => gameId === editing.gameId) ?? editing);
    return checkLeagueGame(this.model(), {
      ...source,
      locationIds: locations.map(({ locationId }) => locationId),
      games: others,
      stored: stored
        ? { gameId: stored.gameId, status: stored.status, ...gameEntryOf(stored) }
        : undefined,
    });
  });
  private readonly shown: Record<LeagueGameField, ShownUntilValid>;
  private readonly serverError: WritableSignal<{ field: LeagueGameField; message: string } | null>;
  readonly errors: Record<LeagueGameField, Signal<string | null>>;

  constructor(private readonly source: () => GameFormSource) {
    this.model = signal({ ...EMPTY });
    // `required` puts the attribute on the inputs; the messages come from `leagueGameInput.ts`.
    this.fields = form(this.model, (path) => {
      required(path.date);
      required(path.startTime);
    });
    this.shown = Object.fromEntries(
      LEAGUE_GAME_FIELDS.map((field) => [
        field,
        new ShownUntilValid(
          () => this.clientErrors()[field] !== undefined,
          () => true,
        ),
      ]),
    ) as Record<LeagueGameField, ShownUntilValid>;
    this.serverError = linkedSignal({ source: this.model, computation: () => null });
    this.errors = Object.fromEntries(
      LEAGUE_GAME_FIELDS.map((field) => [field, computed(() => this.errorOf(field))]),
    ) as Record<LeagueGameField, Signal<string | null>>;
  }

  /** Picks the only location there is, before anything is entered. */
  start(): void {
    const { locations } = this.source();
    this.load({ ...EMPTY, locationId: locations.length === 1 ? locations[0].locationId : '' });
  }

  choose(field: LeagueGameField, value: string): void {
    this.model.update((entry) => ({ ...entry, [field]: value }));
  }

  /** An untouched empty field is checked only when focus stays in the form, so opening a list or leaving the form scolds no one. */
  left(field: LeagueGameField, { stayedInForm }: { stayedInForm: boolean }): void {
    const entry = this.model();
    if (stayedInForm || entry[field] !== '' || this.fields[field]().dirty()) {
      this.shown[field].left();
    }
    // A team is busy, or chosen twice, by what another field holds.
    for (const team of TEAM_FIELDS) if (entry[team] !== '') this.shown[team].left();
  }

  edit(game: ScheduleGame): void {
    if (this.editing() === null) this.held = { ...this.model(), ...NO_TEAMS };
    this.editing.set(game);
    this.alert.set(null);
    const entry = gameEntryOf(game);
    const { teams, locations } = this.source();
    const known = (teamId: string) => teams.some((team) => team.teamId === teamId);
    this.load({
      ...entry,
      teamAId: known(entry.teamAId) ? entry.teamAId : '',
      teamBId: known(entry.teamBId) ? entry.teamBId : '',
      locationId: locations.some(({ locationId }) => locationId === entry.locationId)
        ? entry.locationId
        : '',
    });
  }

  stopEditing(): void {
    if (this.editing() === null) return;
    this.editing.set(null);
    this.alert.set(null);
    this.load(this.held);
  }

  /** The next game of the week differs only by its teams. */
  clearTeams(): void {
    this.load({ ...this.model(), ...NO_TEAMS });
  }

  async submit<Result>(
    online: boolean,
    send: (values: LeagueGameValues) => Promise<Result>,
  ): Promise<GameSubmitOutcome<Result>> {
    this.alert.set(null);
    const errors = this.clientErrors();
    for (const field of LEAGUE_GAME_FIELDS) this.shown[field].submitted();
    const firstInvalid = LEAGUE_GAME_FIELDS.find((field) => errors[field] !== undefined);
    if (firstInvalid) return { sent: false, focus: firstInvalid };
    if (!online) return this.showAlert('offline');

    this.submitting.set(true);
    try {
      return { sent: true, result: await send(this.model() as LeagueGameValues) };
    } catch (failure) {
      return this.failed(failure);
    } finally {
      this.submitting.set(false);
    }
  }

  private failed(failure: unknown): GameSubmitOutcome<never> {
    if (failure instanceof ConvexOfflineError) return this.showAlert('offline');
    const refusal = refusalOf(failure);
    const field = fieldOf(failure);
    if (refusal && field) {
      this.serverError.set({ field, message: refusal.message });
      return { sent: false, focus: field };
    }
    if (refusal?.code === 'seasonGamesLimit') return this.showAlert('limit');
    const editing = this.editing();
    const gone =
      editing !== null && !this.source().games.some(({ gameId }) => gameId === editing.gameId);
    return this.showAlert(gone ? 'gone' : 'failed');
  }

  private showAlert(alert: GameAlertKind): GameSubmitOutcome<never> {
    this.alert.set(alert);
    return { sent: false, alert };
  }

  private load(entry: LeagueGameEntry): void {
    this.model.set({ ...entry });
    this.fields().reset();
    for (const field of LEAGUE_GAME_FIELDS) this.shown[field].hide();
  }

  private errorOf(field: LeagueGameField): string | null {
    if (this.shown[field].shown()) return this.clientErrors()[field]?.message ?? null;
    const refused = this.serverError();
    return refused?.field === field ? refused.message : null;
  }
}
