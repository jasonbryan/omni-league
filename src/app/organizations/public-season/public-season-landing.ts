import { Injectable } from '@angular/core';
import { FragmentLanding } from '../../core/fragment-landing';

export const SCHEDULE_FRAGMENT = 'schedule';

const SEASON_PATH = /^\/organizations\/[^/]+\/leagues\/[^/]+\/seasons\/[^/]+$/;

/** Provided by the public season page, whose sections can answer after the rest of the page. */
@Injectable()
export class PublicSeasonLanding extends FragmentLanding {
  constructor() {
    super({
      atLoad: (snapshot) => snapshot.fragment === SCHEDULE_FRAGMENT,
      atArrival: (path, fragment) => SEASON_PATH.test(path) && fragment === SCHEDULE_FRAGMENT,
    });
  }
}
