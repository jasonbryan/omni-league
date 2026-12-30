import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronRight, lucideDumbbell, lucideTent } from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import type { api } from '../core/data/convex';
import { campPath } from '../organizations/admin/camp-path';
import { trainingPath } from '../organizations/admin/training-path';
import { HlmCard } from '../ui/card';

type StaffedOrganization = FunctionReturnType<typeof api.organizations.listMine>[number];

export interface CoachedProgram {
  path: string;
  name: string;
  detail: string;
  icon: 'lucideTent' | 'lucideDumbbell';
}

const detailOf = (kind: string, organization: string, { archived }: { archived?: true }) =>
  [kind, organization, ...(archived ? ['Archived'] : [])].join(' · ');

/** The camps and training programs the reader coaches, in the order `organizations.listMine` gives. */
export function coachedPrograms(organizations: readonly StaffedOrganization[]): CoachedProgram[] {
  return organizations.flatMap(({ name: organization, slug, camps = [], trainings = [] }) => [
    ...camps
      .filter(({ coached }) => coached)
      .map((camp) => ({
        path: campPath(slug, camp.slug),
        name: camp.name,
        detail: detailOf('Camp', organization, camp),
        icon: 'lucideTent' as const,
      })),
    ...trainings
      .filter(({ coached }) => coached)
      .map((training) => ({
        path: trainingPath(slug, training.slug),
        name: training.name,
        detail: detailOf('Training', organization, training),
        icon: 'lucideDumbbell' as const,
      })),
  ]);
}

@Component({
  selector: 'app-home-coaching',
  imports: [HlmCard, NgIcon, RouterLink],
  providers: [provideIcons({ lucideChevronRight, lucideDumbbell, lucideTent })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block mt-6 md:mt-8' },
  template: `
    <section aria-labelledby="coaching-heading">
      <h2 id="coaching-heading" class="text-lg font-semibold tracking-tight">You coach</h2>
      <ul role="list" hlmCard size="bare" class="mt-4 divide-y divide-border overflow-hidden">
        @for (program of programs(); track program.path) {
          <li>
            <a
              [routerLink]="program.path"
              class="flex min-h-11 items-center gap-3 px-4 py-3.5 hover:bg-muted md:px-5"
            >
              <ng-icon
                [name]="program.icon"
                class="shrink-0 text-xl text-muted-foreground"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 wrap-anywhere"
                ><span class="block font-medium">{{ program.name }}</span
                ><span class="block text-sm text-muted-foreground">{{ program.detail }}</span></span
              >
              <ng-icon
                name="lucideChevronRight"
                class="shrink-0 text-base text-muted-foreground"
                aria-hidden="true"
              />
            </a>
          </li>
        }
      </ul>
    </section>
  `,
})
export class HomeCoaching {
  readonly programs = input.required<readonly CoachedProgram[]>();
}
