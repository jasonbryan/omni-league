import { Injectable } from '@angular/core';
import { FragmentLanding, type FragmentLandingRule } from '../../core/fragment-landing';

export const ADD_COACH_FRAGMENT = 'add-coach';
export const COACHES_FRAGMENT = 'coaches';
const COACHED_PROGRAM_PATH = /^\/app\/organizations\/[^/]+\/(?:camps|training)\/[^/]+$/;

function landingRule(wanted: string): FragmentLandingRule {
  return {
    atLoad: (snapshot) => snapshot.fragment === wanted,
    atArrival: (path, fragment) => COACHED_PROGRAM_PATH.test(path) && fragment === wanted,
  };
}

/** Provided by the camp page and the training page, which render the coaches only once the program has answered. */
@Injectable()
export class AddCoachLanding extends FragmentLanding {
  constructor() {
    super(landingRule(ADD_COACH_FRAGMENT));
  }
}

/** Provided as `AddCoachLanding` is. */
@Injectable()
export class CoachesLanding extends FragmentLanding {
  constructor() {
    super(landingRule(COACHES_FRAGMENT));
  }
}
