import { Injectable } from '@angular/core';
import { FragmentLanding } from '../../core/fragment-landing';

export const SCHEDULE_FRAGMENT = 'schedule';
export const ADD_GAME_FRAGMENT = 'add-game';

const SEASON_PATH = /^\/app\/organizations\/[^/]+\/leagues\/[^/]+\/seasons\/[^/]+$/;

const isLandingFragment = (fragment: string | null) =>
  fragment === SCHEDULE_FRAGMENT || fragment === ADD_GAME_FRAGMENT;

/** Provided by the season management page, which renders the form only once the schedule has settled. */
@Injectable()
export class SeasonScheduleLanding extends FragmentLanding {
  constructor() {
    super({
      atLoad: (snapshot) => isLandingFragment(snapshot.fragment),
      atArrival: (path, fragment) => SEASON_PATH.test(path) && isLandingFragment(fragment),
    });
  }
}
