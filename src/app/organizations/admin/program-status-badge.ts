import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArchive,
  lucideCircleCheck,
  lucideCircleDashed,
  lucideCirclePlay,
  lucideFlag,
} from '@ng-icons/lucide';
import { HlmBadge, type HlmBadgeVariant } from '../../ui/badge';
import type { ShownProgramStatus } from '../../../../convex/lib/programStatus';
import { PROGRAM_STATUSES } from './program-filters';

const LOOKS: Readonly<Record<ShownProgramStatus, { variant: HlmBadgeVariant; icon: string }>> = {
  draft: { variant: 'outline', icon: 'lucideCircleDashed' },
  published: { variant: 'secondary', icon: 'lucideCircleCheck' },
  inProgress: { variant: 'secondary', icon: 'lucideCirclePlay' },
  ended: { variant: 'muted', icon: 'lucideFlag' },
  archived: { variant: 'outline-muted', icon: 'lucideArchive' },
};

@Component({
  selector: 'app-program-status-badge',
  imports: [HlmBadge, NgIcon],
  providers: [
    provideIcons({
      lucideArchive,
      lucideCircleCheck,
      lucideCircleDashed,
      lucideCirclePlay,
      lucideFlag,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    <span hlmBadge [variant]="look().variant"
      ><ng-icon [name]="look().icon" data-icon="inline-start" aria-hidden="true" />{{
        label()
      }}</span
    >
  `,
})
export class ProgramStatusBadge {
  readonly status = input.required<ShownProgramStatus>();

  protected readonly look = computed(() => LOOKS[this.status()]);
  protected readonly label = computed(
    () => PROGRAM_STATUSES.find(({ status }) => status === this.status())!.label,
  );
}
