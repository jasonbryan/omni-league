import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowLeft } from '@ng-icons/lucide';
import { HlmCard } from '../../ui/card';
import type { Fact } from './program-registration';

/** Clips its overflow rather than hiding it, because a hidden overflow makes the card the sticky footer's scroll container. */
@Component({
  selector: 'app-register-program-card',
  imports: [HlmCard, NgIcon, RouterLink],
  providers: [provideIcons({ lucideArrowLeft })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div class="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-16">
      <div class="mx-auto w-full max-w-lg">
        <a
          [routerLink]="programHref()"
          class="inline-flex max-w-full items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"
          ><ng-icon name="lucideArrowLeft" class="shrink-0 text-base" aria-hidden="true" /><span
            class="min-w-0 wrap-anywhere"
            >{{ name() }}</span
          ></a
        >
        <div hlmCard size="bare" class="mt-3 overflow-clip">
          <div class="px-4 pt-6 md:px-8 md:pt-8">
            <p class="text-sm font-medium text-muted-foreground">{{ kicker() }}</p>
            <h1
              id="register-heading"
              class="mt-1 text-2xl font-semibold tracking-tight text-balance wrap-anywhere"
            >
              {{ name() }}
            </h1>
            <p class="mt-2 text-sm text-muted-foreground wrap-anywhere">
              {{ organizationName() }}
            </p>
          </div>
          @if (facts().length > 0) {
            <div class="px-4 pt-5 md:px-8">
              <dl class="divide-y divide-border rounded-lg border border-border text-sm">
                @for (fact of facts(); track fact.label) {
                  <div class="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-2.5">
                    <dt class="text-muted-foreground">{{ fact.label }}</dt>
                    <dd class="min-w-0 font-medium wrap-anywhere sm:text-end">{{ fact.value }}</dd>
                  </div>
                }
              </dl>
            </div>
          }
          <ng-content />
        </div>
      </div>
    </div>
  `,
})
export class RegisterProgramCard {
  readonly name = input.required<string>();
  readonly organizationName = input.required<string>();
  readonly programHref = input.required<string>();
  readonly kicker = input.required<string>();
  readonly facts = input.required<readonly Fact[]>();
}
