import { ChangeDetectionStrategy, Component, Injectable, computed, inject } from '@angular/core';
import type { Id } from '../../../../convex/_generated/dataModel';
import { coachNamesText, coachesLabel } from '../../../../convex/lib/coachInput';
import { checkTrainingFields, trainingAgesLabel } from '../../../../convex/lib/trainingInput';
import { api, injectMutation, injectQuery, skipToken } from '../../core/data/convex';
import { AdminContext } from './admin-context';
import { AdminProgramTab } from './admin-program-tab';
import { runsOf } from '../../../../convex/lib/programStatus';
import type { ProgramCreateValues } from './program-form';
import { ProgramTab, type ProgramRow } from './program-tab';
import { trainingPath } from './training-path';
import { SCHEDULE_FRAGMENT } from './training-schedule-landing';

@Injectable()
export class TrainingTab extends ProgramTab {
  private readonly context = inject(AdminContext);
  private readonly createDraft = injectMutation(api.trainings.create);

  readonly kind = 'training';
  readonly section = 'training';
  readonly title = 'Training';
  readonly icon = 'lucideDumbbell';
  readonly text = {
    intro: 'A training program runs weekly classes led by one or more coaches.',
    listHeading: 'Training programs',
    emptyTitle: 'No training yet',
    emptyDescription: 'Create a training program, then schedule its classes.',
    nameExample: 'Tuesday Serving Clinic',
    ages: {
      minimumAge: 'The youngest age, from 4 to 99. Leave blank for no minimum.',
      maximumAge: 'The oldest age, from 4 to 99. Leave blank for no maximum.',
    },
    nextStep: { label: 'Schedule classes', fragment: SCHEDULE_FRAGMENT },
  };
  readonly offersCoach = true;

  readonly rules = {
    check: checkTrainingFields,
    required: ['name', 'slug', 'coachName'],
  } as const;
  readonly slugQuery = api.trainings.isSlugAvailable;

  readonly list = injectQuery(api.trainings.listForOrganization, () => {
    const organization = this.context.organization();
    return organization
      ? { organizationId: organization.organizationId, withArchived: true }
      : skipToken;
  });
  readonly rows = computed(() =>
    this.list.value()?.map((training): ProgramRow => ({
      id: training.trainingId,
      name: training.name,
      slug: training.slug,
      status: training.status,
      runs: runsOf(training),
      sport: training.sport,
      locations: training.locations,
      ages: trainingAgesLabel(training.minimumAge, training.maximumAge),
      detail: {
        icon: 'lucideUserRound',
        slot: 'coach',
        text: `${coachesLabel(training.coachNames)}: ${coachNamesText(training.coachNames)}`,
      },
    })),
  );

  programPath(slug: string): string {
    return trainingPath(this.context.slug(), slug);
  }

  create(organizationId: Id<'organizations'>, values: ProgramCreateValues): Promise<unknown> {
    return this.createDraft.run({ organizationId, ...values });
  }
}

@Component({
  selector: 'app-admin-training',
  imports: [AdminProgramTab],
  providers: [{ provide: ProgramTab, useClass: TrainingTab }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `<app-admin-program-tab />`,
})
export class AdminTraining {}
