import type { Signal } from '@angular/core';
import type { Id } from '../../../../convex/_generated/dataModel';
import type { api, QueryRef } from '../../core/data/convex';
import type { PlacesProgramType } from './program-nouns';
import type { ProgramFacts } from './program-filters';
import type { ProgramCreateValues, ProgramFormRules } from './program-form';

export interface ProgramRow extends ProgramFacts {
  id: string;
  name: string;
  slug: string;
  ages: string;
  detail: { icon: 'lucideCalendarDays' | 'lucideUserRound'; slot: string; text: string };
}

export interface ProgramTabText {
  intro: string;
  listHeading: string;
  emptyTitle: string;
  emptyDescription: string;
  nameExample: string;
  ages: { minimumAge: string; maximumAge: string };
  /** The link that follows "<name> created." */
  nextStep: { label: string; fragment: string };
}

/** What the admin tab of one program type, and its create form, need to know about that type. */
export abstract class ProgramTab {
  abstract readonly kind: PlacesProgramType;
  /** The tab's segment in the address, and the start of its list's ids. */
  abstract readonly section: 'camps' | 'training';
  abstract readonly title: string;
  abstract readonly icon: 'lucideTent' | 'lucideDumbbell';
  abstract readonly text: ProgramTabText;
  abstract readonly offersCoach: boolean;

  abstract readonly rules: ProgramFormRules;
  abstract readonly slugQuery:
    typeof api.camps.isSlugAvailable | typeof api.trainings.isSlugAvailable;

  abstract readonly list: Pick<QueryRef<unknown>, 'value' | 'error'>;
  abstract readonly rows: Signal<readonly ProgramRow[] | undefined>;

  abstract programPath(slug: string): string;
  abstract create(
    organizationId: Id<'organizations'>,
    values: ProgramCreateValues,
  ): Promise<unknown>;
}
