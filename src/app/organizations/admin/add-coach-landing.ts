import { Injectable } from '@angular/core';
import { FragmentLanding } from '../../core/fragment-landing';

export const ADD_COACH_FRAGMENT = 'add-coach';
const COACHED_PROGRAM_PATH = /^\/app\/organizations\/[^/]+\/(?:camps|training)\/[^/]+$/;

/** Provided by the camp page and the training page, which render the coaches only once the program has answered. */
@Injectable()
export class AddCoachLanding extends FragmentLanding {
  constructor() {
    super({
      atLoad: (snapshot) => snapshot.fragment === ADD_COACH_FRAGMENT,
      atArrival: (path, fragment) =>
        COACHED_PROGRAM_PATH.test(path) && fragment === ADD_COACH_FRAGMENT,
    });
  }
}
