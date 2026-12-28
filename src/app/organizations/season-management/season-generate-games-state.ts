import { computed, linkedSignal, signal, type WritableSignal } from '@angular/core';
import { applyEach, form, required, type FieldTree } from '@angular/forms/signals';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../../convex/_generated/dataModel';
import { LEAGUE_GAME_MESSAGES, SEASON_GAMES_LIMIT } from '../../../../convex/lib/leagueGameInput';
import {
  planRoundRobin,
  startingRoundRobin,
  type PlannedGame,
  type RoundRobinPlan,
  type ScheduledGame,
} from '../../../../convex/lib/roundRobin';
import {
  MAX_START_TIMES,
  ROUND_ROBIN_FIELDS,
  checkRoundRobinSettings,
  firstRoundRobinError,
  type RoundRobinField,
  type RoundRobinSettings,
} from '../../../../convex/lib/roundRobinInput';
import { ConvexOfflineError } from '../../core/data/convex';
import { ShownUntilValid } from '../../core/forms/shown-errors';
import type { AlertTexts } from '../admin/alert-text';
import { refusalOf } from '../league/league-game-refusal';
import type { GameLocation, ScheduleGame } from './season-game-form-state';

export interface RoundRobinTeam {
  teamId: Id<'teams'>;
  name: string;
  confirmed: boolean;
}

export interface RoundRobinSource {
  today: string;
  startDate: string;
  endDate: string;
  registrationDeadline: string;
  registrationOpen: boolean;
  teams: readonly RoundRobinTeam[];
  locations: readonly GameLocation[];
  games: readonly ScheduleGame[];
}

/** What the form holds. The teams are kept as those left out, so one that joins while it is open is included. */
export interface RoundRobinDraft {
  weekdays: number[];
  startTimes: string[];
  gamesAtOnce: string;
  locationIds: Id<'locations'>[];
  meetings: number;
  firstDate: string;
  lastDate: string;
  leftOut: Id<'teams'>[];
}

export type RoundRobinSettingsSent = RoundRobinSettings<Id<'teams'>, Id<'locations'>>;
export type RoundRobinGame = PlannedGame<Id<'teams'>, Id<'locations'>>;

export type PreviewPlan =
  | { kind: 'invalid'; field: RoundRobinField; message: string }
  | RoundRobinPlan<Id<'teams'>, Id<'locations'>>;

export type GenerateAlertKind = 'offline' | 'moved' | 'failed';

export const GENERATE_ALERTS = {
  offline: { description: "The settings are still here. Try again when you're connected." },
  moved: { title: LEAGUE_GAME_MESSAGES.scheduleMoved, description: '' },
  failed: {
    title: 'The games could not be made.',
    description: 'Check your connection and try again.',
  },
} as const satisfies AlertTexts<GenerateAlertKind>;

export type GenerateOutcome<Result> =
  | { sent: true; result: Result }
  | { sent: false; focus: RoundRobinField }
  | { sent: false; alert: GenerateAlertKind }
  | { sent: false; blocked: true };

const EMPTY: RoundRobinDraft = {
  weekdays: [],
  startTimes: [''],
  gamesAtOnce: '1',
  locationIds: [],
  meetings: 1,
  firstDate: '',
  lastDate: '',
  leftOut: [],
};

const scheduledGameOf = ({
  teamA,
  teamB,
  date,
  startTime,
  locationId,
  status,
}: ScheduleGame): ScheduledGame => ({
  teamAId: teamA.teamId,
  teamBId: teamB.teamId,
  date,
  startTime,
  locationId,
  status,
});

export function startingDraft({
  today,
  startDate,
  endDate,
  locations,
  games,
}: RoundRobinSource): RoundRobinDraft {
  const start = startingRoundRobin({
    today,
    startDate,
    endDate,
    locationIds: locations.map(({ locationId }) => locationId),
    games: games.map(scheduledGameOf),
  });
  return {
    ...start,
    gamesAtOnce: String(start.gamesAtOnce),
    locationIds: start.locationIds as Id<'locations'>[],
    leftOut: [],
  };
}

const MINUTES_IN_DAY = 24 * 60;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const timeOf = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The last time plus the gap between the last two, or an hour after a single time; empty past midnight. */
export function nextStartTime(startTimes: readonly string[]): string {
  const [before, last] = [startTimes.at(-2), startTimes.at(-1)];
  if (!last) return '';
  const gap = before ? minutesOf(last) - minutesOf(before) : 60;
  const next = minutesOf(last) + gap;
  return next >= 0 && next < MINUTES_IN_DAY ? timeOf(next) : '';
}

const wholeNumber = (text: string) => (/^\s*\d+\s*$/.test(text) ? Number(text) : Number.NaN);

type OneError = Exclude<RoundRobinField, 'startTimes'>;

const fieldOf = (failure: unknown): RoundRobinField | null => {
  const data: unknown = failure instanceof ConvexError ? failure.data : null;
  const name = typeof data === 'object' && data !== null && 'field' in data ? data.field : null;
  return ROUND_ROBIN_FIELDS.find((field) => field === name) ?? null;
};

/** The rules are `convex/lib/roundRobinInput.ts` and the plan is `convex/lib/roundRobin.ts`, which the server runs again. */
export class RoundRobinFormState {
  readonly model: WritableSignal<RoundRobinDraft> = signal(EMPTY);
  readonly fields: FieldTree<RoundRobinDraft>;
  readonly submitting = signal(false);
  readonly alert = signal<GenerateAlertKind | null>(null);
  /** Whether the closed "Dates and teams" holds a field the user has to see. */
  readonly detailsOpen: WritableSignal<boolean>;

  readonly teamIds = computed(() => {
    const leftOut = new Set(this.model().leftOut);
    return this.source()
      .teams.map(({ teamId }) => teamId)
      .filter((teamId) => !leftOut.has(teamId));
  });
  readonly settings = computed<RoundRobinSettingsSent>(() => {
    const { weekdays, startTimes, gamesAtOnce, locationIds, meetings, firstDate, lastDate } =
      this.model();
    const chosen = new Set(locationIds);
    return {
      weekdays,
      startTimes,
      gamesAtOnce: wholeNumber(gamesAtOnce),
      locationIds: this.source()
        .locations.map(({ locationId }) => locationId)
        .filter((locationId) => chosen.has(locationId)),
      meetings,
      firstDate,
      lastDate,
      teamIds: this.teamIds(),
    };
  });
  private readonly clientErrors = computed(() =>
    checkRoundRobinSettings(this.settings(), {
      today: this.source().today,
      seasonEndDate: this.source().endDate,
    }),
  );
  readonly plan = computed<PreviewPlan>(() => {
    const invalid = firstRoundRobinError(this.clientErrors());
    if (invalid) return { kind: 'invalid', ...invalid };
    const { today, games } = this.source();
    return planRoundRobin(this.settings(), {
      today,
      games: games.map(scheduledGameOf),
      room: SEASON_GAMES_LIMIT - games.length,
    });
  });
  private readonly shown: Record<OneError, ShownUntilValid>;
  private readonly shownTimes: ShownUntilValid[];
  private readonly serverError: WritableSignal<{ field: RoundRobinField; message: string } | null>;

  constructor(private readonly source: () => RoundRobinSource) {
    this.fields = form(this.model, (path) => {
      applyEach(path.startTimes, (time) => required(time));
      required(path.gamesAtOnce);
      required(path.firstDate);
      required(path.lastDate);
    });
    const shownFor = (invalid: () => boolean) => new ShownUntilValid(invalid, () => true);
    const fieldShown = (field: OneError) => shownFor(() => this.clientErrors()[field] !== null);
    this.shown = {
      weekdays: fieldShown('weekdays'),
      gamesAtOnce: fieldShown('gamesAtOnce'),
      locationIds: fieldShown('locationIds'),
      firstDate: fieldShown('firstDate'),
      lastDate: fieldShown('lastDate'),
      teamIds: fieldShown('teamIds'),
    };
    this.shownTimes = Array.from({ length: MAX_START_TIMES }, (_, index) =>
      shownFor(() => (this.clientErrors().startTimes[index] ?? null) !== null),
    );
    this.serverError = linkedSignal({ source: this.model, computation: () => null });
    this.detailsOpen = linkedSignal<boolean, boolean>({
      source: () =>
        (['firstDate', 'lastDate', 'teamIds'] as const).some(
          (field) => this.errorOf(field) !== null,
        ),
      computation: (hasError, previous) => hasError || (previous?.value ?? false),
    });
  }

  load(draft: RoundRobinDraft): void {
    this.model.set(draft);
    this.fields().reset();
  }

  errorOf(field: OneError): string | null {
    if (this.shown[field].shown()) return this.clientErrors()[field];
    return this.refusedMessage(field);
  }

  timeErrorOf(index: number): string | null {
    return this.shownTimes[index].shown() ? (this.clientErrors().startTimes[index] ?? null) : null;
  }

  /** A refusal of the server's about the times, which names none of them. */
  readonly timesRefusal = computed(() => this.refusedMessage('startTimes'));

  toggleWeekday(day: number): void {
    this.patch(({ weekdays }) => ({ weekdays: toggled(weekdays, day).sort((a, b) => a - b) }));
  }

  chooseLocation(locationId: Id<'locations'>): void {
    this.patch(({ locationIds }) => ({ locationIds: toggled(locationIds, locationId) }));
  }

  chooseTeam(teamId: Id<'teams'>): void {
    this.patch(({ leftOut }) => ({ leftOut: toggled(leftOut, teamId) }));
  }

  chooseMeetings(meetings: number): void {
    this.patch(() => ({ meetings }));
  }

  addTime(): void {
    this.patch(({ startTimes }) => ({ startTimes: [...startTimes, nextStartTime(startTimes)] }));
  }

  removeTime(index: number): void {
    const shown = this.shownTimes.map((time) => time.shown());
    this.patch(({ startTimes }) => ({ startTimes: startTimes.filter((_, at) => at !== index) }));
    shown.splice(index, 1);
    for (const [at, time] of this.shownTimes.entries()) {
      if (shown[at]) time.submitted();
      else time.hide();
    }
  }

  groupLeft(field: 'weekdays' | 'locationIds' | 'teamIds'): void {
    this.shown[field].left();
  }

  /** An untouched empty field is checked only when focus stays in the form. */
  textLeft(field: 'gamesAtOnce' | 'firstDate' | 'lastDate', stayedInForm: boolean): void {
    const value = this.model()[field];
    if (stayedInForm || value !== '' || this.fields[field]().dirty()) this.shown[field].left();
    if (field === 'firstDate' && this.model().lastDate !== '') this.shown.lastDate.left();
  }

  timeLeft(index: number, stayedInForm: boolean): void {
    const { startTimes } = this.model();
    const dirty = this.fields.startTimes[index]?.().dirty() ?? false;
    if (stayedInForm || startTimes[index] !== '' || dirty) this.shownTimes[index].left();
    // A time is repeated by what another field holds.
    for (const [at, time] of startTimes.entries()) if (time !== '') this.shownTimes[at].left();
  }

  async submit<Result>(
    online: boolean,
    send: (settings: RoundRobinSettingsSent, expected: RoundRobinGame[]) => Promise<Result>,
  ): Promise<GenerateOutcome<Result>> {
    this.alert.set(null);
    for (const shown of [...Object.values(this.shown), ...this.shownTimes]) shown.submitted();
    const plan = this.plan();
    if (plan.kind === 'invalid') {
      if (['firstDate', 'lastDate', 'teamIds'].includes(plan.field)) this.detailsOpen.set(true);
      return { sent: false, focus: plan.field };
    }
    if (plan.kind !== 'games') return { sent: false, blocked: true };
    if (!online) return this.showAlert('offline');

    this.submitting.set(true);
    try {
      return { sent: true, result: await send(this.settings(), plan.games) };
    } catch (failure) {
      return this.failed(failure);
    } finally {
      this.submitting.set(false);
    }
  }

  private failed(failure: unknown): GenerateOutcome<never> {
    if (failure instanceof ConvexOfflineError) return this.showAlert('offline');
    const refusal = refusalOf(failure);
    if (refusal?.code === 'scheduleMoved') return this.showAlert('moved');
    const field = fieldOf(failure);
    if (refusal && field) {
      this.serverError.set({ field, message: refusal.message });
      return { sent: false, focus: field };
    }
    return this.showAlert('failed');
  }

  private showAlert(alert: GenerateAlertKind): GenerateOutcome<never> {
    this.alert.set(alert);
    return { sent: false, alert };
  }

  private refusedMessage(field: RoundRobinField): string | null {
    const refused = this.serverError();
    return refused?.field === field ? refused.message : null;
  }

  private patch(change: (draft: RoundRobinDraft) => Partial<RoundRobinDraft>): void {
    this.model.update((draft) => ({ ...draft, ...change(draft) }));
  }
}

const toggled = <Value>(values: readonly Value[], value: Value): Value[] =>
  values.includes(value) ? values.filter((each) => each !== value) : [...values, value];
