import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowLeft, lucideLock } from '@ng-icons/lucide';
import { takesCoaches } from '../../../../convex/lib/coachInput';
import type { ProgramType } from '../../../../convex/lib/programs';
import { PageTitle } from '../../core/page-title';
import { HlmCard } from '../../ui/card';
import { PRIMARY_BUTTON } from './button-classes';

type NoAccessTo = ProgramType | 'season';

const NOUNS: Record<NoAccessTo, string> = {
  league: 'league',
  season: 'season',
  tournament: 'tournament',
  camp: 'camp',
  training: 'training program',
};

@Component({
  selector: 'app-program-no-access',
  imports: [HlmCard, NgIcon, RouterLink],
  providers: [provideIcons({ lucideArrowLeft, lucideLock })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-16' },
  template: `
    <div
      hlmCard
      size="bare"
      class="mx-auto flex max-w-lg flex-col items-center px-6 py-10 text-center md:py-12"
    >
      <span
        class="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground"
      >
        <ng-icon name="lucideLock" class="text-2xl" aria-hidden="true" />
      </span>
      <h1 class="mt-6 text-2xl font-semibold tracking-tight text-balance md:text-3xl">
        You can’t manage this {{ noun() }}
      </h1>
      <p class="mt-3 text-balance text-muted-foreground">
        Only owners, admins, and the {{ assigned() }} assigned to it can open it. If you should have
        access, ask an owner or admin to assign it to you.
      </p>
      <a routerLink="/app" data-slot="button" [class]="primaryButton + ' mt-8'">
        <ng-icon name="lucideArrowLeft" data-icon="inline-start" aria-hidden="true" />
        Go to your organizations
      </a>
    </div>
  `,
})
export class ProgramNoAccess {
  readonly programType = input.required<NoAccessTo>();

  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly noun = computed(() => NOUNS[this.programType()]);

  protected readonly assigned = computed(() =>
    takesCoaches(this.programType()) ? 'managers and coaches' : 'managers',
  );

  constructor() {
    inject(PageTitle).set(['No access']);
  }
}
