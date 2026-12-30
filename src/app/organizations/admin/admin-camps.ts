import { ChangeDetectionStrategy, Component, Injectable, computed, inject } from '@angular/core';
import type { Id } from '../../../../convex/_generated/dataModel';
import { campAgesLabel, checkCampFields } from '../../../../convex/lib/campInput';
import { api, injectMutation, injectQuery, skipToken } from '../../core/data/convex';
import { AdminContext } from './admin-context';
import { AdminProgramTab } from './admin-program-tab';
import { ADD_SESSION_FRAGMENT } from './camp-add-session-landing';
import { campPath } from './camp-path';
import { runsOf } from '../../../../convex/lib/programStatus';
import type { ProgramCreateValues } from './program-form';
import { ProgramTab, type ProgramRow } from './program-tab';

function sessionCountText(count: number): string {
  return count === 0 ? 'No sessions yet' : `${count} ${count === 1 ? 'session' : 'sessions'}`;
}

@Injectable()
export class CampTab extends ProgramTab {
  private readonly context = inject(AdminContext);
  private readonly createDraft = injectMutation(api.camps.create);

  readonly kind = 'camp';
  readonly section = 'camps';
  readonly title = 'Camps';
  readonly icon = 'lucideTent';
  readonly text = {
    intro: 'A camp is run in dated sessions, for an age range.',
    listHeading: 'Camps',
    emptyTitle: 'No camps yet',
    emptyDescription: 'Create a camp, then add its sessions.',
    nameExample: 'Junior Beach Volleyball Camp',
    ages: {
      minimumAge: 'The youngest age the camp takes, from 4 to 99.',
      maximumAge: 'The oldest age the camp takes, from 4 to 99.',
    },
    nextStep: { label: 'Add sessions', fragment: ADD_SESSION_FRAGMENT },
  };
  readonly offersCoach = false;

  readonly rules = {
    check: checkCampFields,
    required: ['name', 'slug', 'minimumAge', 'maximumAge'],
  } as const;
  readonly slugQuery = api.camps.isSlugAvailable;

  readonly list = injectQuery(api.camps.listForOrganization, () => {
    const organization = this.context.organization();
    return organization
      ? { organizationId: organization.organizationId, withArchived: true }
      : skipToken;
  });
  readonly rows = computed(() =>
    this.list.value()?.map((camp): ProgramRow => ({
      id: camp.campId,
      name: camp.name,
      slug: camp.slug,
      status: camp.status,
      runs: runsOf(camp),
      sport: camp.sport,
      locations: camp.locations,
      ages: campAgesLabel(camp.minimumAge, camp.maximumAge),
      detail: {
        icon: 'lucideCalendarDays',
        slot: 'session-count',
        text: sessionCountText(camp.sessionCount),
      },
    })),
  );

  programPath(slug: string): string {
    return campPath(this.context.slug(), slug);
  }

  create(
    organizationId: Id<'organizations'>,
    { name, slug, sport, locationIds, minimumAge, maximumAge }: ProgramCreateValues,
  ): Promise<unknown> {
    return this.createDraft.run({
      organizationId,
      name,
      slug,
      sport,
      locationIds,
      minimumAge: minimumAge!,
      maximumAge: maximumAge!,
    });
  }
}

@Component({
  selector: 'app-admin-camps',
  imports: [AdminProgramTab],
  providers: [{ provide: ProgramTab, useClass: CampTab }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `<app-admin-program-tab />`,
})
export class AdminCamps {}
