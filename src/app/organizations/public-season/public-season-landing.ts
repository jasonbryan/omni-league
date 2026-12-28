import { Injectable } from '@angular/core';
import { FragmentLanding } from '../../core/fragment-landing';

export const SCHEDULE_FRAGMENT = 'schedule';
export const STANDINGS_FRAGMENT = 'standings';

const SECTIONS: readonly (string | null)[] = [SCHEDULE_FRAGMENT, STANDINGS_FRAGMENT];
const SEASON_PATH = /^\/organizations\/[^/]+\/leagues\/[^/]+\/seasons\/[^/]+$/;

/** Provided by the public season page, whose sections can answer after the rest of the page. */
@Injectable()
export class PublicSeasonLanding extends FragmentLanding {
  constructor() {
    super({
      atLoad: (snapshot) => SECTIONS.includes(snapshot.fragment),
      atArrival: (path, fragment) => SEASON_PATH.test(path) && SECTIONS.includes(fragment),
    });
  }
}
