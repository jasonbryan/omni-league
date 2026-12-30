import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { FunctionReturnType } from 'convex/server';
import type { api } from '../../core/data/convex';
import { HlmBadge } from '../../ui/badge';
import { COACHES_FRAGMENT } from './add-coach-landing';
import { campPath } from './camp-path';
import { trainingPath } from './training-path';

type CoachedProgram = NonNullable<
  FunctionReturnType<typeof api.memberships.listForOrganization>[number]['coaches']
>[number];

/** The camps and training programs that someone on the staff, or invited to it, coaches. Each opens on its coaches, where that changes. */
@Component({
  selector: 'app-staff-coaching',
  imports: [HlmBadge, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <p
      data-slot="member-coaches"
      class="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm"
    >
      <span hlmBadge variant="outline">Coach</span>
      <span class="text-muted-foreground">&ngsp;·&ngsp;</span>
      @for (program of programs(); track program.type + program.slug) {
        <a
          [routerLink]="pathOf(program)"
          [fragment]="fragment"
          class="inline-flex items-center rounded-md font-medium underline underline-offset-4 wrap-anywhere pointer-coarse:min-h-11"
          >{{ program.name }}</a>{{ $last ? '' : ',' }}
      }
    </p>
  `,
})
export class StaffCoaching {
  readonly programs = input.required<readonly CoachedProgram[]>();
  readonly organizationSlug = input.required<string>();

  protected readonly fragment = COACHES_FRAGMENT;

  protected pathOf({ type, slug }: CoachedProgram): string {
    const path = type === 'camp' ? campPath : trainingPath;
    return path(this.organizationSlug(), slug);
  }
}
