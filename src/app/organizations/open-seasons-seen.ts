import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { hasDivisionFilters, type DivisionFilters } from '../../../convex/lib/leagueFilters';
import type { OpenCardKind } from './open-registration';

export const UNSEEN_OPEN_SEASON_COUNT = 2;

export interface OpenSeasonsView {
  readonly slug: string;
  readonly sport: string | undefined;
  readonly filters: DivisionFilters;
}

const viewKey = ({ slug, sport, filters }: OpenSeasonsView): string =>
  JSON.stringify([
    slug,
    sport ?? null,
    filters.gender,
    filters.playersPerSide,
    filters.level,
    filters.ageGroup,
  ]);

@Injectable({ providedIn: 'root' })
export class OpenSeasonsSeen {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly sportNamesByView = new Map<string, readonly string[]>();
  private readonly latestCountByOrganization = new Map<string, number>();
  private readonly kindByView = new Map<string, OpenCardKind>();
  private readonly latestKindByOrganization = new Map<string, OpenCardKind>();

  record(
    view: OpenSeasonsView,
    sportNames: readonly string[],
    kind: OpenCardKind = 'season',
  ): void {
    if (!this.browser) return;
    this.sportNamesByView.set(viewKey(view), sportNames);
    this.latestCountByOrganization.set(view.slug, sportNames.length);
    this.kindByView.set(viewKey(view), kind);
    if (sportNames.length > 0) this.latestKindByOrganization.set(view.slug, kind);
  }

  hasShownCards({ slug }: OpenSeasonsView): boolean {
    return (this.latestCountByOrganization.get(slug) ?? 0) > 0;
  }

  expectedKind(view: OpenSeasonsView): OpenCardKind {
    return (
      this.kindByView.get(viewKey(view)) ?? this.latestKindByOrganization.get(view.slug) ?? 'season'
    );
  }

  expectedCount(view: OpenSeasonsView): number {
    const own = this.sportNamesByView.get(viewKey(view));
    if (own) return own.length;
    return (
      this.countInAllSports(view) ??
      this.latestCountByOrganization.get(view.slug) ??
      UNSEEN_OPEN_SEASON_COUNT
    );
  }

  private countInAllSports({ slug, sport, filters }: OpenSeasonsView): number | undefined {
    if (sport === undefined || hasDivisionFilters(filters)) return undefined;
    const names = this.sportNamesByView.get(viewKey({ slug, sport: undefined, filters }));
    return names?.filter((name) => name === sport).length;
  }
}
