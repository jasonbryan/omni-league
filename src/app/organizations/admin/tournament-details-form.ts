import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import { setsPerGameIsChosen } from '../../../../convex/lib/sports';
import { editableOf } from '../../../../convex/lib/tournamentEdit';
import { BRACKET_MESSAGES } from '../../../../convex/lib/bracket';
import { POOL_MESSAGES } from '../../../../convex/lib/pools';
import { MAX_MAXIMUM_TEAMS, MIN_MAXIMUM_TEAMS } from '../../../../convex/lib/tournamentInput';
import { api, injectMutation, injectOnline } from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { HlmFieldImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import { PRIMARY_BUTTON } from './button-classes';
import { ChipRadioGroup, type ChipOption } from './chip-radio-group';
import { SETS_OPTIONS, storedSetsText } from './sets-per-game-options';
import { STICKY_FOOTER_CLEARANCE, StickyFooter } from './sticky-footer';
import { StickyFooterFocus } from './sticky-footer-focus';
import { DETAILS_ALERTS, TournamentDetails, type DetailsField } from './tournament-details-state';
import type { ManagedTournament } from './tournament-context';

export type EarlierDetails = FunctionReturnType<typeof api.tournaments.updateDetails>;

const STRUCTURE_OPTIONS: readonly ChipOption[] = [
  { key: 'bracket', label: 'Bracket only' },
  { key: 'pools', label: 'Pools, then bracket' },
];

const BRACKET_TYPE_OPTIONS: readonly ChipOption[] = [
  { key: 'single', label: 'Single elimination' },
  { key: 'double', label: 'Double elimination' },
];

const GRAND_FINAL_OPTIONS: readonly ChipOption[] = [
  { key: 'ifNecessary', label: 'Deciding game if needed' },
  { key: 'single', label: 'Single game' },
];

const GRAND_FINAL_DESCRIPTIONS = {
  ifNecessary:
    'When the losers’ bracket team wins the first game, a second game decides the tournament.',
  single: 'The first game decides the tournament, whoever wins it.',
} as const;

const DATE_FIELDS = [
  { field: 'startDate', id: 'details-start-date', label: 'Start date', description: null },
  {
    field: 'endDate',
    id: 'details-end-date',
    label: 'End date',
    description: 'Leave it blank for a one-day tournament.',
  },
  {
    field: 'registrationDeadline',
    id: 'details-registration-deadline',
    label: 'Registration deadline',
    description:
      'Teams can register until the end of this day. It must be on or before the start date.',
  },
] as const;

const FIELD_IDS: Record<DetailsField, string> = {
  startDate: 'details-start-date',
  endDate: 'details-end-date',
  registrationDeadline: 'details-registration-deadline',
  maximumTeams: 'details-maximum-teams',
};

@Component({
  selector: 'app-tournament-details-form',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    ChipRadioGroup,
    FormField,
    HlmFieldImports,
    HlmInputImports,
    HlmSpinner,
    MousePressKeepsFocus,
    NgIcon,
    StickyFooter,
    StickyFooterFocus,
  ],
  providers: [provideIcons({ lucideCircleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <form
      appStickyFooterFocus
      novalidate
      aria-labelledby="edit-details-heading"
      class="px-4 py-5 md:px-6 md:py-6"
      (submit)="submit($event)"
    >
      @if (details.alert(); as kind) {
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
        <div class="grid gap-6 sm:max-lg:grid-cols-2">
          @for (date of dateFields; track date.field) {
            <div
              hlmField
              [attr.data-matches-spartan-invalid]="details.errors[date.field]() ? 'true' : null"
              [attr.data-invalid]="details.errors[date.field]() ? 'true' : null"
              [class]="date.field === 'registrationDeadline' ? 'sm:max-lg:col-span-2' : ''"
            >
              <label hlmFieldLabel [for]="date.id">{{ date.label }}</label>
              <input
                hlmInput
                [id]="date.id"
                type="date"
                autocomplete="off"
                [formField]="details.fields[date.field]"
                (blur)="details.left(date.field)"
                [attr.aria-describedby]="describedBy(date.field, date.description !== null)"
                [attr.aria-invalid]="details.errors[date.field]() ? 'true' : null"
                [attr.data-invalid]="details.errors[date.field]() ? 'true' : null"
                [attr.data-matches-spartan-invalid]="details.errors[date.field]() ? 'true' : null"
              />
              @if (date.description) {
                <p hlmFieldDescription [id]="date.id + '-description'">
                  {{ date.description }}
                </p>
              }
              @if (details.errors[date.field](); as error) {
                <div hlmFieldError [id]="date.id + '-error'">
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
          [attr.data-matches-spartan-invalid]="details.errors.maximumTeams() ? 'true' : null"
          [attr.data-invalid]="details.errors.maximumTeams() ? 'true' : null"
        >
          <label hlmFieldLabel for="details-maximum-teams">Maximum teams</label>
          <input
            hlmInput
            id="details-maximum-teams"
            type="text"
            inputmode="numeric"
            autocomplete="off"
            [formField]="details.fields.maximumTeams"
            (blur)="details.left('maximumTeams')"
            [attr.aria-describedby]="describedBy('maximumTeams', true)"
            [attr.aria-invalid]="details.errors.maximumTeams() ? 'true' : null"
            [attr.data-invalid]="details.errors.maximumTeams() ? 'true' : null"
            [attr.data-matches-spartan-invalid]="details.errors.maximumTeams() ? 'true' : null"
          />
          <p hlmFieldDescription id="details-maximum-teams-description">
            {{ maximumDescription() }}
          </p>
          @if (details.errors.maximumTeams(); as error) {
            <div hlmFieldError id="details-maximum-teams-error">
              <ng-icon
                name="lucideCircleAlert"
                class="mt-0.5 shrink-0 text-base"
                aria-hidden="true"
              />
              <span>{{ error }}</span>
            </div>
          }
        </div>
        @if (structureLocked()) {
          <div data-slot="structure">
            <span class="text-sm font-medium">Structure</span>
            <p class="mt-1.5 text-sm">{{ storedStructure() }}</p>
            <p hlmFieldDescription class="mt-1.5">{{ structureLockedText }}</p>
          </div>
        } @else {
          <div data-slot="structure">
            <app-chip-radio-group
              name="structure"
              legend="Structure"
              [options]="structureOptions"
              [value]="details.structure()"
              description="Pools split the teams into round-robin pools before the bracket."
              (chosen)="chooseStructure($event)"
            />
          </div>
        }
        @if (bracketTypeLocked()) {
          <div data-slot="bracket-type">
            <span class="text-sm font-medium">Bracket type</span>
            <p class="mt-1.5 text-sm">{{ storedBracketType() }}</p>
            <p hlmFieldDescription class="mt-1.5">{{ bracketTypeLockedText }}</p>
          </div>
        } @else {
          <div data-slot="bracket-type">
            <app-chip-radio-group
              name="bracket-type"
              legend="Bracket type"
              [options]="bracketTypeOptions"
              [value]="details.bracketType()"
              description="Double elimination gives every team a second game: a team goes out after its second loss."
              (chosen)="chooseBracketType($event)"
            />
          </div>
        }
        @if (details.bracketType() === 'double') {
          @if (tournament().grandFinalLocked) {
            <div data-slot="grand-final">
              <span class="text-sm font-medium">Grand final</span>
              <p class="mt-1.5 text-sm">{{ storedGrandFinal() }}</p>
              <p hlmFieldDescription class="mt-1.5">{{ grandFinalLockedText }}</p>
            </div>
          } @else {
            <div data-slot="grand-final">
              <app-chip-radio-group
                name="grand-final"
                legend="Grand final"
                [options]="grandFinalOptions"
                [value]="details.grandFinal()"
                [description]="grandFinalDescription()"
                (chosen)="chooseGrandFinal($event)"
              />
            </div>
          }
        }
        @if (hasSetsPerGame() && setsLocked()) {
          <div data-slot="sets-per-game">
            <span class="text-sm font-medium">Sets per game</span>
            <p class="mt-1.5 text-sm">{{ storedSets() }}</p>
            <p hlmFieldDescription class="mt-1.5">
              {{ setsLockedText() }}
            </p>
          </div>
        } @else if (hasSetsPerGame()) {
          <app-chip-radio-group
            name="sets-per-game"
            legend="Sets per game"
            [options]="setsOptions"
            [value]="'' + details.setsPerGame()"
            description="Each game is one set, or the best of three."
            (chosen)="chooseSets($event)"
          />
        }
      </div>
      <div appStickyFooter>
        <button
          type="submit"
          appMousePressKeepsFocus
          data-slot="button"
          [class]="buttonClass"
          [class.opacity-50]="!online() && !details.submitting()"
          [attr.aria-disabled]="details.submitting() || !online() ? 'true' : null"
        >
          @if (details.submitting()) {
            <hlm-spinner data-icon="inline-start" />Saving…
          } @else {
            Save changes
          }
        </button>
      </div>
      <p role="status" class="sr-only">
        {{ details.submitting() ? 'Saving the tournament details.' : '' }}
      </p>
    </form>
  `,
})
export class TournamentDetailsForm implements OnInit {
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly updateCall = injectMutation(api.tournaments.updateDetails);

  readonly tournament = input.required<ManagedTournament>();

  protected readonly online = injectOnline();
  protected readonly details = new TournamentDetails(() => this.tournament().teamCount);
  protected readonly alerts = DETAILS_ALERTS;
  protected readonly dateFields = DATE_FIELDS;
  protected readonly setsOptions = SETS_OPTIONS;
  protected readonly structureOptions = STRUCTURE_OPTIONS;
  protected readonly structureLockedText = POOL_MESSAGES.structureLocked;
  protected readonly bracketTypeOptions = BRACKET_TYPE_OPTIONS;
  protected readonly grandFinalOptions = GRAND_FINAL_OPTIONS;
  protected readonly bracketTypeLockedText = BRACKET_MESSAGES.bracketTypeLocked;
  protected readonly grandFinalLockedText = BRACKET_MESSAGES.grandFinalLocked;

  protected readonly buttonClass = `${PRIMARY_BUTTON} w-full sm:w-auto`;
  protected readonly clearanceClass = STICKY_FOOTER_CLEARANCE;

  readonly saved = output<EarlierDetails>();
  readonly saving = this.details.submitting.asReadonly();

  protected readonly hasSetsPerGame = computed(() => setsPerGameIsChosen(this.tournament().sport));
  protected readonly gamesCreated = computed(
    () => this.tournament().bracketCreated || this.tournament().poolGamesCreated,
  );
  protected readonly setsLocked = this.gamesCreated;
  protected readonly structureLocked = this.gamesCreated;
  protected readonly storedStructure = computed(() =>
    this.tournament().structure === 'pools' ? 'Pools, then bracket' : 'Bracket only',
  );
  protected readonly bracketTypeLocked = computed(() => this.tournament().bracketCreated);
  protected readonly storedBracketType = computed(() =>
    this.tournament().bracketType === 'double' ? 'Double elimination' : 'Single elimination',
  );
  protected readonly storedGrandFinal = computed(() =>
    this.tournament().grandFinal === 'single' ? 'Single game' : 'Deciding game if needed',
  );
  protected readonly grandFinalDescription = computed(
    () => GRAND_FINAL_DESCRIPTIONS[this.details.grandFinal()],
  );
  protected readonly setsLockedText = computed(() =>
    this.tournament().bracketCreated
      ? 'The bracket is created, so sets per game cannot change.'
      : POOL_MESSAGES.setsPerGameLocked,
  );
  protected readonly storedSets = computed(() => storedSetsText(this.tournament().setsPerGame));
  protected readonly maximumDescription = computed(() => {
    const teams = this.tournament().teamCount;
    const range = `The most teams the bracket takes, from ${MIN_MAXIMUM_TEAMS} to ${MAX_MAXIMUM_TEAMS}.`;
    if (teams === 0) return range;
    return `${range} ${teams} ${teams === 1 ? 'team is' : 'teams are'} registered.`;
  });

  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');

  private loadedTournamentId = '';

  constructor() {
    effect(() => {
      const tournament = this.tournament();
      untracked(() => this.follow(tournament));
    });
  }

  ngOnInit(): void {
    this.loadTournament(this.tournament());
  }

  protected describedBy(field: DetailsField, described: boolean): string | null {
    const id = FIELD_IDS[field];
    const ids = [
      described ? `${id}-description` : null,
      this.details.errors[field]() ? `${id}-error` : null,
    ].filter((part): part is string => part !== null);
    return ids.length > 0 ? ids.join(' ') : null;
  }

  protected chooseSets(key: string): void {
    this.details.setsPerGame.set(key === '3' ? 3 : 1);
  }

  protected chooseBracketType(key: string): void {
    this.details.bracketType.set(key === 'double' ? 'double' : 'single');
  }

  protected chooseGrandFinal(key: string): void {
    this.details.grandFinal.set(key === 'single' ? 'single' : 'ifNecessary');
  }

  protected chooseStructure(key: string): void {
    this.details.structure.set(key === 'pools' ? 'pools' : 'bracket');
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.details.submitting()) return;
    const tournamentId = this.tournament().tournamentId;
    const outcome = await this.details.submit(
      this.online(),
      {
        setsPerGame: this.hasSetsPerGame() && !this.setsLocked(),
        structure: !this.structureLocked(),
        bracketType: !this.bracketTypeLocked(),
        grandFinal: this.details.bracketType() === 'double' && !this.tournament().grandFinalLocked,
      },
      (values, expected) => this.updateCall.run({ tournamentId, ...values, expected }),
    );
    if (this.destroyRef.destroyed) return;
    if (outcome.sent) {
      this.saved.emit(outcome.result);
    } else if ('focus' in outcome) {
      this.focusAfterRender(() => this.focusField(outcome.focus));
    } else {
      this.focusAfterRender(() => this.failureAlert()?.focus());
    }
  }

  private loadTournament(tournament: ManagedTournament): void {
    this.loadedTournamentId = tournament.tournamentId;
    this.details.load(editableOf(tournament));
  }

  private follow(tournament: ManagedTournament): void {
    if (tournament.tournamentId !== this.loadedTournamentId) {
      this.loadTournament(tournament);
      return;
    }
    this.details.follow(editableOf(tournament));
  }

  private focusField(field: DetailsField): void {
    this.host.nativeElement.querySelector<HTMLElement>(`#${FIELD_IDS[field]}`)?.focus();
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
