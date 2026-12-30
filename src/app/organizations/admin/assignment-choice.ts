import { computed, linkedSignal, signal, type Signal, type WritableSignal } from '@angular/core';
import type { Id } from '../../../../convex/_generated/dataModel';
import { checkInviteAssignments, type ProgramOffers } from '../../../../convex/lib/inviteInput';
import { changedSince, focusLeftGroup, ShownUntilValid } from '../../core/forms/shown-errors';

export interface ChosenSeason {
  seasonId: Id<'seasons'>;
  name: string;
  leagueId: Id<'leagues'>;
  leagueName: string;
}

export interface ChosenIds {
  leagueIds: Id<'leagues'>[];
  /** Of leagues that are not in `leagueIds`, whose managers run every season. */
  seasonIds: Id<'seasons'>[];
  programIds: Id<'programs'>[];
}

function withToggled<T>(current: ReadonlySet<T>, id: T, checked: boolean): Set<T> {
  const next = new Set(current);
  if (checked) next.add(id);
  else next.delete(id);
  return next;
}

export class AssignmentChoice {
  readonly selected = signal<ReadonlySet<Id<'leagues'>>>(new Set());
  readonly selectedSeasons = signal<readonly ChosenSeason[]>([]);
  readonly selectedTournaments = signal<ReadonlySet<Id<'programs'>>>(new Set());
  readonly selectedCamps = signal<ReadonlySet<Id<'programs'>>>(new Set());
  readonly selectedTrainings = signal<ReadonlySet<Id<'programs'>>>(new Set());

  readonly chosen: Signal<Id<'leagues'>[]>;
  readonly chosenSeasons: Signal<ChosenSeason[]>;
  readonly chosenTournaments: Signal<Id<'programs'>[]>;
  readonly chosenCamps: Signal<Id<'programs'>[]>;
  readonly chosenTrainings: Signal<Id<'programs'>[]>;
  readonly offers: Signal<ProgramOffers>;
  readonly error: Signal<string | null>;

  private readonly clientError: Signal<string | null>;
  private readonly shown: ShownUntilValid;
  private readonly changed = changedSince(() => [
    this.selected(),
    this.selectedSeasons(),
    this.selectedTournaments(),
    this.selectedCamps(),
    this.selectedTrainings(),
  ]);
  private readonly serverError: WritableSignal<string | null>;

  constructor(
    available: () => readonly Id<'leagues'>[],
    availableTournaments: () => readonly Id<'programs'>[],
    availableCamps: () => readonly Id<'programs'>[],
    availableTrainings: () => readonly Id<'programs'>[],
    private readonly active: () => boolean,
    /** For a coach, who stays on the staff with nothing to manage. */
    private readonly mayBeEmpty: () => boolean = () => false,
  ) {
    this.offers = computed(() => ({
      tournaments: availableTournaments().length > 0,
      camps: availableCamps().length > 0,
      trainings: availableTrainings().length > 0,
    }));
    this.chosen = computed(() => available().filter((id) => this.selected().has(id)));
    this.chosenSeasons = computed(() => {
      const leagueIds = available();
      return this.selectedSeasons().filter(({ leagueId }) => leagueIds.includes(leagueId));
    });
    this.chosenTournaments = computed(() =>
      availableTournaments().filter((id) => this.selectedTournaments().has(id)),
    );
    this.chosenCamps = computed(() =>
      availableCamps().filter((id) => this.selectedCamps().has(id)),
    );
    this.chosenTrainings = computed(() =>
      availableTrainings().filter((id) => this.selectedTrainings().has(id)),
    );
    this.clientError = computed(() =>
      this.active() && !this.mayBeEmpty()
        ? (checkInviteAssignments(
            this.chosen().length +
              this.chosenSeasons().length +
              this.chosenTournaments().length +
              this.chosenCamps().length +
              this.chosenTrainings().length,
            this.offers(),
          )?.message ?? null)
        : null,
    );
    this.shown = new ShownUntilValid(
      () => this.clientError() !== null,
      () => this.changed(),
    );
    this.serverError = linkedSignal<unknown, string | null>({
      source: () => [
        this.active(),
        this.chosen(),
        this.chosenSeasons(),
        this.chosenTournaments(),
        this.chosenCamps(),
        this.chosenTrainings(),
      ],
      computation: () => null,
    });
    this.error = computed(() => (this.shown.shown() ? this.clientError() : this.serverError()));
  }

  toggleLeague(id: Id<'leagues'>, checked: boolean): void {
    this.selected.update((current) => withToggled(current, id, checked));
    if (checked) {
      this.selectedSeasons.update((current) => current.filter(({ leagueId }) => leagueId !== id));
    }
  }

  toggleSeason(season: ChosenSeason, checked: boolean): void {
    this.selectedSeasons.update((current) => {
      const others = current.filter(({ seasonId }) => seasonId !== season.seasonId);
      return checked ? [...others, season] : others;
    });
  }

  toggleTournament(id: Id<'programs'>, checked: boolean): void {
    this.selectedTournaments.update((current) => withToggled(current, id, checked));
  }

  toggleCamp(id: Id<'programs'>, checked: boolean): void {
    this.selectedCamps.update((current) => withToggled(current, id, checked));
  }

  toggleTraining(id: Id<'programs'>, checked: boolean): void {
    this.selectedTrainings.update((current) => withToggled(current, id, checked));
  }

  leftGroup(event: FocusEvent): void {
    if (focusLeftGroup(event)) this.shown.left();
  }

  submitted(): boolean {
    this.shown.submitted();
    return this.clientError() !== null;
  }

  setServerError(message: string): void {
    this.serverError.set(message);
  }

  ids(): ChosenIds {
    return {
      leagueIds: this.chosen(),
      seasonIds: this.chosenSeasons().map(({ seasonId }) => seasonId),
      programIds: [...this.chosenTournaments(), ...this.chosenCamps(), ...this.chosenTrainings()],
    };
  }

  clear(): void {
    this.selected.set(new Set());
    this.selectedSeasons.set([]);
    this.selectedTournaments.set(new Set());
    this.selectedCamps.set(new Set());
    this.selectedTrainings.set(new Set());
    this.changed.set(false);
    this.shown.hide();
    this.serverError.set(null);
  }
}
