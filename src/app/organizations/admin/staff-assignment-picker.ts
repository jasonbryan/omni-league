import { ChangeDetectionStrategy, Component, computed, input, viewChildren } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { Checkbox } from '../../ui/checkbox';
import { HlmFieldImports, HlmFieldSetImports } from '../../ui/field';
import type { AssignmentChoice } from './assignment-choice';

export interface InviteLeagueChoice {
  leagueId: Id<'leagues'>;
  name: string;
}

export interface InviteTournamentChoice {
  programId: Id<'programs'>;
  name: string;
}

export interface InviteCampChoice {
  programId: Id<'programs'>;
  name: string;
}

export interface InviteTrainingChoice {
  programId: Id<'programs'>;
  name: string;
}

export interface AssignmentLists {
  leagues: readonly InviteLeagueChoice[];
  tournaments: readonly InviteTournamentChoice[];
  camps: readonly InviteCampChoice[];
  training: readonly InviteTrainingChoice[];
}

/** What the organization has for a manager to run. */
export interface StaffPrograms {
  /** `undefined` until every list has answered. */
  lists: AssignmentLists | undefined;
  /** Why they cannot be shown, when a list failed. */
  failure: string | null;
}

export const NO_LISTS: AssignmentLists = { leagues: [], tournaments: [], camps: [], training: [] };

const AND = new Intl.ListFormat('en-US', { type: 'conjunction' });

interface PickerGroup {
  id: 'leagues' | 'tournaments' | 'camps' | 'training';
  legend: string;
  items: {
    controlId: string;
    name: string;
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
                <label hlmFieldLabel [attr.for]="item.controlId">{{ item.name }}</label>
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
  readonly tournaments = input<readonly InviteTournamentChoice[]>([]);
  readonly camps = input<readonly InviteCampChoice[]>([]);
  readonly training = input<readonly InviteTrainingChoice[]>([]);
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
        items: this.leagues().map(({ leagueId, name }, index) => ({
          controlId: `${prefix}league-${index + 1}`,
          name,
          checked: selected.has(leagueId),
          toggle: (checked) => choice.toggleLeague(leagueId, checked),
        })),
      });
    }
    if (this.tournaments().length > 0) {
      groups.push({
        id: 'tournaments',
        legend: 'Tournaments',
        items: this.tournaments().map(({ programId, name }, index) => ({
          controlId: `${prefix}tournament-${index + 1}`,
          name,
          checked: selectedTournaments.has(programId),
          toggle: (checked) => choice.toggleTournament(programId, checked),
        })),
      });
    }
    if (this.camps().length > 0) {
      groups.push({
        id: 'camps',
        legend: 'Camps',
        items: this.camps().map(({ programId, name }, index) => ({
          controlId: `${prefix}camp-${index + 1}`,
          name,
          checked: selectedCamps.has(programId),
          toggle: (checked) => choice.toggleCamp(programId, checked),
        })),
      });
    }
    if (this.training().length > 0) {
      groups.push({
        id: 'training',
        legend: 'Training programs',
        items: this.training().map(({ programId, name }, index) => ({
          controlId: `${prefix}training-${index + 1}`,
          name,
          checked: selectedTrainings.has(programId),
          toggle: (checked) => choice.toggleTraining(programId, checked),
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
