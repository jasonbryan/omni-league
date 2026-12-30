import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { HlmFieldImports, HlmFieldSetImports } from '../../ui/field';
import { HlmRadioGroupImports } from '../../ui/radio-group';
import type { StaffRole } from '../staff-roles';

const ROLES: Record<StaffRole, { label: string; does: (managed: string) => string }> = {
  owner: {
    label: 'Owner',
    does: () => 'Manages everything, including Stripe and platform bills.',
  },
  admin: {
    label: 'Admin',
    does: () => 'Manages everything but Stripe, platform bills, owners, and admins.',
  },
  assigned: { label: 'Manager', does: (managed) => `Runs only the ${managed} you choose.` },
  coach: {
    label: 'Coach only',
    does: () => 'Only sees the camps and training programs they coach.',
  },
};

/** What someone on the staff is, or is invited as. One role to choose from is plain text. */
@Component({
  selector: 'app-staff-role-choice',
  imports: [HlmFieldImports, HlmFieldSetImports, HlmRadioGroupImports],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (options().length > 1) {
      <fieldset hlmFieldSet [id]="id('role')">
        <legend hlmFieldLegend [id]="id('role-legend')" variant="label">Role</legend>
        <hlm-radio-group
          [name]="id('role')"
          [aria-labelledby]="id('role-legend')"
          [value]="role()"
          (valueChange)="role.set($event)"
        >
          @for (option of options(); track option.role) {
            <div hlmField orientation="horizontal" class="py-0!">
              <hlm-radio
                [inputId]="option.id"
                [value]="option.role"
                [disabled]="option.isUnavailable"
                [aria-describedby]="option.describedBy"
              >
                <hlm-radio-indicator />
              </hlm-radio>
              <div hlmFieldContent>
                <label
                  hlmFieldLabel
                  [attr.for]="option.id"
                  [class.opacity-50]="option.isUnavailable"
                  >{{ option.label }}</label
                >
                <p hlmFieldDescription [id]="option.id + '-description'">{{ option.does }}</p>
              </div>
            </div>
          }
        </hlm-radio-group>
        @if (whyNoManager(); as why) {
          <p hlmFieldDescription [id]="id('role-unavailable')">{{ why }}</p>
        }
        @for (note of notes(); track note) {
          <p hlmFieldDescription>{{ note }}</p>
        }
      </fieldset>
    } @else {
      <div [id]="id('role')" class="text-sm text-muted-foreground">
        <h3 class="font-medium text-foreground">Role</h3>
        @for (option of options(); track option.role) {
          <p class="mt-1 text-foreground">{{ option.label }}</p>
          <p>{{ option.does }}</p>
        }
        @for (note of notes(); track note) {
          <p class="mt-2">{{ note }}</p>
        }
      </div>
    }
  `,
})
export class StaffRoleChoice {
  readonly roles = input.required<readonly StaffRole[]>();
  readonly role = model.required<StaffRole>();
  /** What there is to run, such as "leagues and camps". */
  readonly managed = input('leagues and programs');
  /** Set while nobody can be made a manager. */
  readonly whyNoManager = input<string | null>(null);
  readonly notes = input<readonly string[]>([]);
  readonly idPrefix = input('');

  protected readonly options = computed(() =>
    this.roles().map((role) => {
      const id = this.id(`role-${role}`);
      const isUnavailable = ROLES[role] === ROLES.assigned && this.whyNoManager() !== null;
      return {
        ...{ role, id, isUnavailable, label: ROLES[role].label },
        does: ROLES[role].does(this.managed()),
        describedBy: `${id}-description${isUnavailable ? ` ${this.id('role-unavailable')}` : ''}`,
      };
    }),
  );

  protected id(name: string): string {
    return `${this.idPrefix()}${name}`;
  }
}
