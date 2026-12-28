import { Injectable } from '@angular/core';
import { FragmentLanding } from '../core/fragment-landing';

export const GAMES_FRAGMENT = 'games';
const TEAM_PATH = /^\/app\/teams\/[^/]+$/;

@Injectable()
export class TeamGamesLanding extends FragmentLanding {
  constructor() {
    super({
      atLoad: (snapshot) => snapshot.fragment === GAMES_FRAGMENT,
      atArrival: (path, fragment) => TEAM_PATH.test(path) && fragment === GAMES_FRAGMENT,
    });
  }
}
