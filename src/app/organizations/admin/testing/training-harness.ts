import type { Routes } from '@angular/router';
import { appRouteTitle } from '../../../shell/testing/app-route-title';
import { TrainingPage } from '../training-page';
import { COASTAL, Elsewhere } from './admin-harness';

export const TRAINING_ROUTES: Routes = [
  {
    path: 'app/organizations/:orgSlug/training/:trainingSlug',
    title: appRouteTitle('organizations/:orgSlug/training/:trainingSlug'),
    component: TrainingPage,
  },
  { path: 'app/organizations/:slug', component: Elsewhere },
  { path: 'app', component: Elsewhere },
  { path: 'organizations/:orgSlug', component: Elsewhere },
];

export const TRAINING_BASE = `/app/organizations/${COASTAL.slug}/training`;
export const TRAINING_URL = `${TRAINING_BASE}/tuesday-serving-clinic`;
export const GET_TRAINING = 'trainings:getForManagement';
export const LIST_CLASSES = 'trainingClasses:listForTraining';
export const SCHEDULE_CLASSES = 'trainingClasses:schedule';
export const CANCEL_CLASS = 'trainingClasses:cancel';
export const RESTORE_CLASS = 'trainingClasses:restore';
export const UPDATE_CLASS_PLACES = 'trainingClasses:updatePlaces';
export const UPDATE_ALL_PLACES = 'trainingClasses:updateAllPlaces';
export const RESTORE_PLACES = 'trainingClasses:restorePlaces';
export const PUBLISH_TRAINING = 'trainings:publish';
export const LIST_COACHES = 'programCoaches:listForManagement';
export const LIST_MINE = 'organizations:listMine';
export const TRAINING_ARGS = { orgSlug: COASTAL.slug, trainingSlug: 'tuesday-serving-clinic' };
export const CLASSES_ARGS = { trainingId: 'tr_serving' };
export const COACHES_ARGS = { programId: 'pg_serving' };

export const TRAINING = {
  trainingId: 'tr_serving',
  programId: 'pg_serving',
  organizationId: COASTAL.organizationId,
  organization: { name: COASTAL.name, slug: COASTAL.slug },
  role: 'owner',
  name: 'Tuesday Serving Clinic',
  slug: 'tuesday-serving-clinic',
  status: 'draft',
  sportName: 'Beach volleyball',
  locations: [
    {
      name: 'Pelican Shoals Sand Courts',
      address: '2150 Pelican Shoals Dr, Corpus Christi, TX 78418',
    },
  ],
  pricesLocked: false,
  pricesAvailable: true,
  priceLimits: { floorCents: 200 },
};

export const SCHEDULED_TRAINING = {
  ...TRAINING,
  minimumAge: 16,
  pattern: {
    weekday: 2,
    startTime: '18:00',
    endTime: '19:00',
    firstDate: '2027-01-05',
    weeks: 8,
    placesPerClass: 12,
    registrationDeadline: '2027-01-01',
    allowSingleRegistration: true,
  },
};

export const PUBLISHED_TRAINING = { ...SCHEDULED_TRAINING, status: 'published' };

export const AS_ORGANIZER = { ...TRAINING, role: 'manager' };

export const SCHEDULED_AS_ORGANIZER = { ...SCHEDULED_TRAINING, role: 'manager' };

/** As the query answers a coach, without the prices. */
export const SCHEDULED_AS_COACH = {
  ...SCHEDULED_TRAINING,
  role: 'coach',
  pricesLocked: undefined,
  pricesAvailable: undefined,
  priceLimits: undefined,
};

export function trainingClass(change: Record<string, unknown> = {}) {
  return {
    trainingClassId: 'tc_1',
    date: '2027-01-05',
    startTime: '18:00',
    endTime: '19:00',
    places: 12,
    registeredCount: 0,
    status: 'scheduled',
    ...change,
  };
}

export const CLASSES = [
  trainingClass(),
  trainingClass({ trainingClassId: 'tc_2', date: '2027-01-12', registeredCount: 3 }),
  trainingClass({ trainingClassId: 'tc_3', date: '2027-01-19', status: 'cancelled' }),
];
