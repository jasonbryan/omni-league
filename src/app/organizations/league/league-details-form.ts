import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert, lucideSparkles } from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import { filledFromNameMessage } from '../admin/league-division';
import { api, injectMutation, injectOnline } from '../../core/data/convex';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import { PRIMARY_BUTTON } from '../admin/button-classes';
import { FieldNoteText } from '../admin/field-note';
import {
  LeagueDivisionFields,
  type DivisionField,
  type OwnCustomLevel,
} from '../admin/league-division-fields';
import { STICKY_FOOTER_CLEARANCE, StickyFooter } from '../admin/sticky-footer';
import { StickyFooterFocus } from '../admin/sticky-footer-focus';
import type { OrganizerLeague } from './league-context';
import {
  DETAILS_ALERTS,
  LeagueDetails,
  savedDetails,
  type DetailsField,
} from './league-details-state';
import { formatHint, publishedSeasonsEarliestFirst } from './league-format-hint';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { HlmFieldImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { HlmSpinner } from '../../ui/spinner';

export type EarlierLeague = FunctionReturnType<typeof api.leagues.update>;

@Component({
  selector: 'app-league-details-form',
  imports: [
    HlmSpinner,
    MousePressKeepsFocus,
    AdminAlert,
    AdminOfflineAlert,
    FieldNoteText,
    FormField,
    HlmFieldImports,
    HlmInputImports,
    LeagueDivisionFields,
    NgIcon,
    StickyFooter,
    StickyFooterFocus,
  ],
  providers: [
    provideIcons({
      lucideCircleAlert,
      lucideSparkles,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <form
      appStickyFooterFocus
      novalidate
      aria-labelledby="edit-league-details-heading"
      class="px-4 py-5 md:px-6 md:py-6"
      (submit)="submit($event)"
    >
      @if (details.alert(); as kind) {
        @if (kind === 'offline') {
          <app-admin-offline-alert
            #failureAlert
            [description]="alerts.offline.description"
            class="mb-5"
          />
        } @else {
          <app-admin-alert
            #failureAlert
            kind="error"
            [title]="alerts[kind].title"
            [description]="alerts[kind].description"
            class="mb-5"
          />
        }
      }
      <div data-slot="field-group" [class]="clearanceClass + ' flex flex-col gap-6'">
        <div
          hlmField
          [attr.data-matches-spartan-invalid]="details.errors.name() ? 'true' : null"
          [attr.data-invalid]="details.errors.name() ? 'true' : null"
        >
          <label hlmFieldLabel for="league-name">Name</label>
          <input
            hlmInput
            #name
            id="league-name"
            type="text"
            autocomplete="off"
            [formField]="details.fields.name"
            (blur)="details.left('name')"
            [attr.aria-describedby]="nameDescribedBy()"
            [attr.aria-invalid]="details.errors.name() ? 'true' : null"
            [attr.data-invalid]="details.errors.name() ? 'true' : null"
            [attr.data-matches-spartan-invalid]="details.errors.name() ? 'true' : null"
          />
          <p hlmFieldDescription id="league-name-description">
            The name players know it by every season, such as Sunday Coed 4s. Up to 100 characters.
          </p>
          @if (details.notes.name(); as note) {
            <app-field-note id="league-name-note" [note]="note" />
          }
          @if (details.errors.name(); as error) {
            <div hlmFieldError id="league-name-error">
              <ng-icon
                name="lucideCircleAlert"
                class="mt-0.5 shrink-0 text-base"
                aria-hidden="true"
              />
              <span>{{ error }}</span>
            </div>
          }
        </div>
        <fieldset data-slot="field-set" class="border-t border-border pt-5">
          <legend class="float-start w-full text-base font-semibold">Division</legend>
          <p class="clear-both pt-1 text-sm text-muted-foreground">
            Players filter leagues by these on your public page and in Find a program.
          </p>
          <div role="status">
            @if (filledMessage(); as message) {
              <p
                class="mt-3 flex items-start gap-2 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground"
              >
                <ng-icon
                  name="lucideSparkles"
                  class="mt-0.5 shrink-0 text-base"
                  aria-hidden="true"
                />
                <span>{{ message }}</span>
              </p>
            }
          </div>
          <app-league-division-fields
            class="mt-5"
            idPrefix="details-"
            [division]="details.division"
            [sport]="league().sport"
            [organizationId]="league().organizationId"
            [errors]="details.errors"
            [formatDescription]="formatDescription()"
            [canAddCustomLevel]="canAddCustomLevel()"
            [ownCustomLevel]="ownCustomLevel()"
            (minimumLeft)="details.left('minimumRosterSize')"
          />
        </fieldset>
      </div>
      <div appStickyFooter>
        <button
          type="submit"
          appMousePressKeepsFocus
          data-slot="button"
          [class]="buttonClass"
          [class.opacity-50]="!online() && !details.submitting()"
          [attr.aria-disabled]="details.submitting() || !online() ? 'true' : null"
        >
          @if (details.submitting()) {
            <hlm-spinner data-icon="inline-start" />Saving…
          } @else {
            Save changes
          }
        </button>
      </div>
      <p role="status" class="sr-only">
        {{ details.submitting() ? 'Saving the league details.' : '' }}
      </p>
      <div role="status" class="sr-only" data-slot="note-announcement">
        @for (text of details.announcement(); track text) {
          <p>{{ text }}</p>
        }
      </div>
    </form>
  `,
})
export class LeagueDetailsForm implements OnInit {
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly updateCall = injectMutation(api.leagues.update);

  readonly league = input.required<OrganizerLeague>();
  readonly seasons = input<
    readonly { name: string; startDate: string; formatName: string; status: string }[]
  >([]);

  protected readonly online = injectOnline();
  protected readonly canAddCustomLevel = computed(() =>
    mayInOrganization(this.league().role, 'manageOrganization'),
  );
  protected readonly details = new LeagueDetails(() => this.league().sport);
  protected readonly alerts = DETAILS_ALERTS;

  protected readonly buttonClass = `${PRIMARY_BUTTON} w-full sm:w-auto`;
  protected readonly clearanceClass = STICKY_FOOTER_CLEARANCE;

  readonly saved = output<EarlierLeague>();
  readonly saving = this.details.submitting.asReadonly();

  // Kept once seen, so the level can be chosen again after a change replaced it with a standard one.
  protected readonly ownCustomLevel = linkedSignal<
    OrganizerLeague['division'],
    OwnCustomLevel | null
  >({
    source: () => this.league().division,
    computation: (division, previous) =>
      division.customLevel
        ? { ...division.customLevel, standardLevel: division.level }
        : (previous?.value ?? null),
  });

  protected readonly nameDescribedBy = computed(() =>
    [
      'league-name-description',
      this.details.notes.name() ? 'league-name-note' : null,
      this.details.errors.name() ? 'league-name-error' : null,
    ]
      .filter((id) => id !== null)
      .join(' '),
  );
  protected readonly formatDescription = computed(() =>
    formatHint(publishedSeasonsEarliestFirst(this.seasons())),
  );
  protected readonly filledMessage = computed(() =>
    filledFromNameMessage(this.details.division.filledFromName()),
  );

  private readonly nameInput = viewChild.required<ElementRef<HTMLInputElement>>('name');
  private readonly divisionFields = viewChild.required(LeagueDivisionFields);
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');

  private loadedLeagueId = '';

  constructor() {
    effect(() => {
      const league = this.league();
      untracked(() => this.follow(league));
    });
  }

  ngOnInit(): void {
    this.loadLeague(this.league());
  }

  private loadLeague({ leagueId, name, division }: OrganizerLeague): void {
    this.loadedLeagueId = leagueId;
    this.details.load(savedDetails(name, division));
  }

  private follow(league: OrganizerLeague): void {
    if (league.leagueId !== this.loadedLeagueId) {
      this.loadLeague(league);
      return;
    }
    this.details.takeNewerLeague(savedDetails(league.name, league.division));
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.details.submitting()) return;
    const leagueId = this.league().leagueId;
    const outcome = await this.details.submit(this.online(), (values, expected) =>
      this.updateCall.run({ leagueId, ...values, expected }),
    );
    if (this.destroyRef.destroyed) return;
    if (outcome.sent) {
      this.saved.emit(outcome.result);
    } else if ('focus' in outcome) {
      this.focusAfterRender(() => this.focusField(outcome.focus));
    } else {
      const { customLevel, level } = outcome.current?.division ?? {};
      // The newer level may be a custom level this form has not shown yet.
      if (customLevel && level) this.ownCustomLevel.set({ ...customLevel, standardLevel: level });
      this.focusAfterRender(() => this.failureAlert()?.focus());
    }
  }

  private focusField(field: DetailsField): void {
    if (field === 'name') this.nameInput().nativeElement.focus();
    else this.divisionFields().focus(field satisfies DivisionField);
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
