import { ChangeDetectionStrategy, Component, computed, input, viewChildren } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import type { LeagueStatus } from '../../../../convex/lib/leagueStatus';
import { Checkbox } from '../../ui/checkbox';
import { HlmFieldImports, HlmFieldSetImports } from '../../ui/field';
import type { AssignmentChoice, ChosenIds } from './assignment-choice';
import { isArchived } from './program-archived';

interface NamedChoice {
  name: string;
  status: LeagueStatus;
}

export interface InviteLeagueChoice extends NamedChoice {
  leagueId: Id<'leagues'>;
}

export interface InviteProgramChoice extends NamedChoice {
  programId: Id<'programs'>;
}

export interface AssignmentLists {
  leagues: readonly InviteLeagueChoice[];
  tournaments: readonly InviteProgramChoice[];
  camps: readonly InviteProgramChoice[];
  training: readonly InviteProgramChoice[];
}

/** What the organization has for a manager to run. */
export interface StaffPrograms {
  /** `undefined` until every list has answered. */
  lists: AssignmentLists | undefined;
  /** Why they cannot be shown, when a list failed. */
  failure: string | null;
}

const NO_LISTS: AssignmentLists = { leagues: [], tournaments: [], camps: [], training: [] };

/** An archived program is offered only to someone who runs it already, so it can be kept or taken away. */
export function listsFor(
  { leagues, tournaments, camps, training } = NO_LISTS,
  { leagueIds, programIds }: ChosenIds = { leagueIds: [], programIds: [] },
): AssignmentLists {
  const programs = (list: readonly InviteProgramChoice[]) =>
    list.filter((program) => !isArchived(program) || programIds.includes(program.programId));
  return {
    leagues: leagues.filter((league) => !isArchived(league) || leagueIds.includes(league.leagueId)),
    tournaments: programs(tournaments),
    camps: programs(camps),
    training: programs(training),
  };
}

const AND = new Intl.ListFormat('en-US', { type: 'conjunction' });

interface PickerGroup {
  id: 'leagues' | 'tournaments' | 'camps' | 'training';
  legend: string;
  items: {
    controlId: string;
    name: string;
    archived: boolean;
    checked: boolean;
    toggle: (checked: boolean) => void;
  }[];
}

function phrasesOf(lists: AssignmentLists): string[] {
  return [
    lists.leagues.length > 0 ? 'leagues' : null,
    lists.tournaments.length > 0 ? 'tournaments' : null,
    lists.camps.length > 0 ? 'camps' : null,
    lists.training.length > 0 ? 'training programs' : null,
  ].filter((phrase) => phrase !== null);
}

/** The kinds there are to choose from, such as "leagues and camps". */
export function assignmentPhrase(lists = NO_LISTS): string {
  return AND.format(phrasesOf(lists)) || 'leagues';
}

export function assignmentLoadFailure(failed: {
  leagues: boolean;
  tournaments: boolean;
  camps: boolean;
  training: boolean;
}): string | null {
  if (failed.leagues) return 'The leagues could not be loaded.';
  if (failed.tournaments) return 'The tournaments could not be loaded.';
  if (failed.camps) return 'The camps could not be loaded.';
  return failed.training ? 'The training programs could not be loaded.' : null;
}

@Component({
  selector: 'app-staff-assignment-picker',
  imports: [Checkbox, HlmFieldImports, HlmFieldSetImports, NgIcon],
  providers: [provideIcons({ lucideCircleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents', '(focusout)': 'choice().leftGroup($event)' },
  template: `
    @for (group of groups(); track group.id; let last = $last) {
      <fieldset
        hlmFieldSet
        [id]="id(group.id)"
        [attr.aria-describedby]="choice().error() ? id('leagues-error') : null"
        [attr.data-invalid]="choice().error() ? 'true' : null"
      >
        <legend hlmFieldLegend variant="label" [class.text-destructive]="choice().error()">
          {{ group.legend }}
        </legend>
        <div data-slot="checkbox-group" class="grid gap-3 pointer-coarse:gap-0">
          @for (item of group.items; track item.controlId) {
            <div
              hlmField
              orientation="horizontal"
              [attr.data-matches-spartan-invalid]="choice().error() ? 'true' : null"
            >
              <app-checkbox
                [controlId]="item.controlId"
                [checked]="item.checked"
                (checkedChange)="item.toggle($event)"
                [showInvalid]="!!choice().error()"
              />
              <div hlmFieldContent>
                <label hlmFieldLabel [attr.for]="item.controlId"
                  >{{ item.name }}
                  @if (item.archived) {
                    <span class="font-normal text-muted-foreground">(archived)</span>
                  }
                </label>
              </div>
            </div>
          }
        </div>
        @if (last && choice().error(); as error) {
          <div hlmFieldError [id]="id('leagues-error')">
            <ng-icon
              name="lucideCircleAlert"
              class="mt-0.5 shrink-0 text-base"
              aria-hidden="true"
            />
            <span>{{ error }}</span>
          </div>
        }
      </fieldset>
    }
  `,
})
export class StaffAssignmentPicker {
  readonly choice = input.required<AssignmentChoice>();
  readonly leagues = input<readonly InviteLeagueChoice[]>([]);
  readonly tournaments = input<readonly InviteProgramChoice[]>([]);
  readonly camps = input<readonly InviteProgramChoice[]>([]);
  readonly training = input<readonly InviteProgramChoice[]>([]);
  readonly idPrefix = input('');

  private readonly boxes = viewChildren(Checkbox);

  protected readonly groups = computed<PickerGroup[]>(() => {
    const choice = this.choice();
    const prefix = this.idPrefix();
    const selected = choice.selected();
    const selectedTournaments = choice.selectedTournaments();
    const selectedCamps = choice.selectedCamps();
    const selectedTrainings = choice.selectedTrainings();
    const groups: PickerGroup[] = [];
    if (this.leagues().length > 0) {
      groups.push({
        id: 'leagues',
        legend: 'Leagues',
        items: this.leagues().map((item, index) => ({
          controlId: `${prefix}league-${index + 1}`,
          name: item.name,
          archived: isArchived(item),
          checked: selected.has(item.leagueId),
          toggle: (checked) => choice.toggleLeague(item.leagueId, checked),
        })),
      });
    }
    if (this.tournaments().length > 0) {
      groups.push({
        id: 'tournaments',
        legend: 'Tournaments',
        items: this.tournaments().map((item, index) => ({
          controlId: `${prefix}tournament-${index + 1}`,
          name: item.name,
          archived: isArchived(item),
          checked: selectedTournaments.has(item.programId),
          toggle: (checked) => choice.toggleTournament(item.programId, checked),
        })),
      });
    }
    if (this.camps().length > 0) {
      groups.push({
        id: 'camps',
        legend: 'Camps',
        items: this.camps().map((item, index) => ({
          controlId: `${prefix}camp-${index + 1}`,
          name: item.name,
          archived: isArchived(item),
          checked: selectedCamps.has(item.programId),
          toggle: (checked) => choice.toggleCamp(item.programId, checked),
        })),
      });
    }
    if (this.training().length > 0) {
      groups.push({
        id: 'training',
        legend: 'Training programs',
        items: this.training().map((item, index) => ({
          controlId: `${prefix}training-${index + 1}`,
          name: item.name,
          archived: isArchived(item),
          checked: selectedTrainings.has(item.programId),
          toggle: (checked) => choice.toggleTraining(item.programId, checked),
        })),
      });
    }
    return groups;
  });

  focusFirst(): void {
    this.boxes()[0]?.focus();
  }

  protected id(name: string): string {
    return `${this.idPrefix()}${name}`;
  }
}
