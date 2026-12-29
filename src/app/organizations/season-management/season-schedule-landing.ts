import { Injectable } from '@angular/core';
import { FragmentLanding } from '../../core/fragment-landing';

export const SCHEDULE_FRAGMENT = 'schedule';
export const ADD_GAME_FRAGMENT = 'add-game';
export const GENERATE_GAMES_FRAGMENT = 'generate-games';

const SEASON_PATH = /^\/app\/organizations\/[^/]+\/leagues\/[^/]+\/seasons\/[^/]+$/;

const LANDING_FRAGMENTS: readonly (string | null)[] = [
  SCHEDULE_FRAGMENT,
  ADD_GAME_FRAGMENT,
  GENERATE_GAMES_FRAGMENT,
];

const isLandingFragment = (fragment: string | null) => LANDING_FRAGMENTS.includes(fragment);

/** Provided by the season management page, which renders the buttons that open the forms only once the schedule has settled. */
@Injectable()
export class SeasonScheduleLanding extends FragmentLanding {
  constructor() {
    super({
      atLoad: (snapshot) => isLandingFragment(snapshot.fragment),
      atArrival: (path, fragment) => SEASON_PATH.test(path) && isLandingFragment(fragment),
    });
  }
}
