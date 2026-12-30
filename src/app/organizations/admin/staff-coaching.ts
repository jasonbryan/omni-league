import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { COACHES_FRAGMENT } from './add-coach-landing';
import { campPath } from './camp-path';
import type { CoachedProgram } from './staff-access';
import { trainingPath } from './training-path';

export const COACHES_ARE_ADDED = 'Coaches are added on the page of the camp or training program.';

/** The camps and training programs that someone on the staff, or invited to it, coaches. Each opens on its coaches, where that changes. */
@Component({
  selector: 'app-staff-coaching',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block text-sm empty:hidden' },
  template: `
    @if (programs().length > 0) {
      <h3 class="font-medium">Coach of</h3>
      <ul role="list" class="mt-1 mb-2 flex flex-col items-start gap-1">
        @for (program of programs(); track program.type + program.slug) {
          <li>
            <a
              [routerLink]="pathOf(program)"
              [fragment]="fragment"
              class="inline-flex items-center rounded-md underline underline-offset-4 wrap-anywhere pointer-coarse:min-h-11"
              >{{ program.name }}</a
            >
          </li>
        }
      </ul>
      <p class="text-muted-foreground">{{ whereAdded }}</p>
    }
  `,
})
export class StaffCoaching {
  readonly programs = input.required<readonly CoachedProgram[]>();
  readonly organizationSlug = input.required<string>();

  protected readonly fragment = COACHES_FRAGMENT;
  protected readonly whereAdded = COACHES_ARE_ADDED;

  protected pathOf({ type, slug }: CoachedProgram): string {
    const path = type === 'camp' ? campPath : trainingPath;
    return path(this.organizationSlug(), slug);
  }
}
