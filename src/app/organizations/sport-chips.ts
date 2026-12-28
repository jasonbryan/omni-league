import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { chipLinkClasses } from '../ui/chip/chip-classes';
import { organizationPath, sportViewPath, type PublicSport } from './organization-path';

export function hasSportChoice(sports: readonly PublicSport[]): boolean {
  return sports.length > 1;
}

/**
 * Links, not buttons: the page filters before hydration, a filtered page has a URL to share, and Back returns to the previous filter.
 * An organization with fewer than two sports has nothing to choose between, so it shows none.
 */
@Component({
  selector: 'app-sport-chips',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (hasChoice()) {
      <nav aria-label="Sports" class="mx-auto w-full max-w-6xl px-4 pb-4 md:px-8">
        <ul role="list" class="flex flex-wrap gap-2">
          @for (chip of chips(); track chip.href) {
            <li>
              <a
                [routerLink]="chip.href"
                [attr.aria-current]="chip.current ? 'page' : null"
                [class]="chip.current ? currentChip : otherChip"
                >{{ chip.name }}
                <span class="tabular-nums" [class.text-muted-foreground]="!chip.current"
                  >{{ chip.count }}<span class="sr-only"> {{ chip.noun }}</span></span
                ></a
              >
            </li>
          }
        </ul>
      </nav>
    }
  `,
})
export class SportChips {
  readonly slug = input.required<string>();
  readonly sports = input.required<readonly PublicSport[]>();
  readonly allSportsLeagueCount = input.required<number>();
  readonly currentSegment = input<string | undefined>(undefined);

  protected readonly hasChoice = computed(() => hasSportChoice(this.sports()));
  protected readonly currentChip = chipLinkClasses(true);
  protected readonly otherChip = chipLinkClasses(false);

  protected readonly chips = computed(() => [
    {
      name: 'All sports',
      href: organizationPath(this.slug()),
      count: this.allSportsLeagueCount(),
      noun: this.allSportsLeagueCount() === 1 ? 'league' : 'leagues',
      current: this.currentSegment() === undefined,
    },
    ...this.sports().map((sport) => ({
      name: sport.name,
      href: sportViewPath(this.slug(), sport.segment),
      count: sport.leagueCount,
      noun: sport.leagueCount === 1 ? 'league' : 'leagues',
      current: sport.segment === this.currentSegment(),
    })),
  ]);
}
