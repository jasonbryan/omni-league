import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert, lucidePlus, lucideTrash2 } from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../../convex/_generated/dataModel';
import {
  MAX_MEETINGS,
  MAX_START_TIMES,
  type RoundRobinField,
} from '../../../../convex/lib/roundRobinInput';
import { WEEKDAY_NAMES } from '../../../../convex/lib/trainingPattern';
import { api, injectMutation, injectOnline } from '../../core/data/convex';
import { MousePressKeepsFocus } from '../../core/forms/mouse-press-keeps-focus';
import { focusLeftGroup } from '../../core/forms/shown-errors';
import { ConfirmationBadge } from '../../teams/confirmation-badge';
import { HlmCard } from '../../ui/card';
import { Checkbox } from '../../ui/checkbox';
import { chipLinkClasses } from '../../ui/chip/chip-classes';
import { HlmFieldImports } from '../../ui/field';
import { HlmInputImports } from '../../ui/input';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from '../admin/admin-alert';
import { AdminOfflineAlert } from '../admin/admin-offline-alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../admin/button-classes';
import { ChipRadioGroup, type ChipOption } from '../admin/chip-radio-group';
import { injectSectionJump } from '../admin/section-jump';
import { STICKY_FOOTER_CLEARANCE, StickyFooter } from '../admin/sticky-footer';
import { StickyFooterFocus } from '../admin/sticky-footer-focus';
import { RoundRobinPreview } from './season-generate-games-preview';
import {
  GENERATE_ALERTS,
  RoundRobinFormState,
  startingDraft,
  type RoundRobinDraft,
  type RoundRobinSource,
} from './season-generate-games-state';
import { previewOf, type Preview } from './season-generate-games-text';
import { GENERATE_GAMES_FRAGMENT } from './season-schedule-landing';

export interface GamesMade {
  made: FunctionReturnType<typeof api.leagueGames.generate>['made'];
  /** What the form held, which Undo opens it with again. */
  draft: RoundRobinDraft;
}

const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0] as const;

const MEETINGS: readonly ChipOption[] = Array.from({ length: MAX_MEETINGS }, (_, index) => ({
  key: String(index + 1),
  label: ['Once', 'Twice'][index] ?? `${index + 1} times`,
}));

const FOCUS: Record<Exclude<RoundRobinField, 'startTimes'>, string> = {
  weekdays: '#generate-weekdays button',
  gamesAtOnce: '#generate-games-at-once',
  locationIds: '#generate-locations button',
  firstDate: '#generate-first-date',
  lastDate: '#generate-last-date',
  teamIds: '#generate-teams button',
};

@Component({
  selector: 'app-season-generate-games',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    Checkbox,
    ChipRadioGroup,
    ConfirmationBadge,
    FormField,
    HlmCard,
    HlmFieldImports,
    HlmInputImports,
    HlmSpinner,
    MousePressKeepsFocus,
    NgIcon,
    RoundRobinPreview,
    StickyFooter,
    StickyFooterFocus,
  ],
  providers: [provideIcons({ lucideCircleAlert, lucidePlus, lucideTrash2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section
      #section
      [id]="fragment"
      tabindex="-1"
      aria-labelledby="generate-games-heading"
      hlmCard
      size="bare"
      class="max-w-2xl overflow-clip focus:outline-none"
    >
      <div
        class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
      >
        <h2 id="generate-games-heading" class="font-semibold">Generate games</h2>
        @if (closable()) {
          <button
            type="button"
            data-slot="button"
            [class]="outlineButton"
            [attr.aria-disabled]="state.submitting() ? 'true' : null"
            (click)="close()"
          >
            Close
          </button>
        }
      </div>
      <form
        #formElement
        appStickyFooterFocus
        novalidate
        aria-labelledby="generate-games-heading"
        class="px-4 py-4 md:px-5 md:py-5"
        (submit)="submit($event)"
      >
        @if (state.alert(); as kind) {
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
        <div hlmFieldGroup [class]="clearanceClass">
          <fieldset
            id="generate-weekdays"
            [attr.data-invalid]="state.errorOf('weekdays') ? 'true' : null"
            [attr.aria-describedby]="describedBy('weekdays', 'generate-weekdays')"
            (focusout)="leftGroup('weekdays', $event)"
          >
            <legend class="mb-1.5 text-sm font-medium">Game days</legend>
            <div class="flex flex-wrap gap-2">
              @for (day of weekdays; track day.day) {
                <button
                  type="button"
                  role="checkbox"
                  appMousePressKeepsFocus
                  appTouchKeepsFocus
                  [attr.aria-checked]="state.model().weekdays.includes(day.day)"
                  [class]="chipClass(state.model().weekdays.includes(day.day))"
                  (click)="state.toggleWeekday(day.day)"
                >
                  {{ day.name }}
                </button>
              }
            </div>
            @if (state.errorOf('weekdays'); as error) {
              <div hlmFieldError id="generate-weekdays-error" class="mt-2">
                <ng-icon
                  name="lucideCircleAlert"
                  class="mt-0.5 shrink-0 text-base"
                  aria-hidden="true"
                />
                <span>{{ error }}</span>
              </div>
            }
          </fieldset>
          <fieldset
            id="generate-times"
            [attr.data-invalid]="state.timesRefusal() ? 'true' : null"
            [attr.aria-describedby]="state.timesRefusal() ? 'generate-times-error' : null"
          >
            <legend class="mb-1.5 text-sm font-medium">Start times</legend>
            <div class="space-y-2">
              @for (time of state.model().startTimes; track $index) {
                <div
                  hlmField
                  [attr.data-matches-spartan-invalid]="state.timeErrorOf($index) ? 'true' : null"
                  [attr.data-invalid]="state.timeErrorOf($index) ? 'true' : null"
                >
                  <div class="flex items-center gap-2">
                    <input
                      hlmInput
                      type="time"
                      autocomplete="off"
                      [id]="'generate-time-' + $index"
                      [attr.aria-label]="'Start time ' + ($index + 1)"
                      [formField]="state.fields.startTimes[$index]"
                      (blur)="leftTime($index, $event)"
                      [attr.aria-describedby]="
                        state.timeErrorOf($index) ? 'generate-time-' + $index + '-error' : null
                      "
                      [attr.aria-invalid]="state.timeErrorOf($index) ? 'true' : null"
                      [attr.data-invalid]="state.timeErrorOf($index) ? 'true' : null"
                      [attr.data-matches-spartan-invalid]="
                        state.timeErrorOf($index) ? 'true' : null
                      "
                    />
                    @if (state.model().startTimes.length > 1) {
                      <button
                        type="button"
                        data-slot="button"
                        appMousePressKeepsFocus
                        [class]="outlineButton"
                        (click)="removeTime($index)"
                      >
                        <ng-icon
                          name="lucideTrash2"
                          data-icon="inline-start"
                          aria-hidden="true"
                        />Remove<span class="sr-only"> start time {{ $index + 1 }}</span>
                      </button>
                    }
                  </div>
                  @if (state.timeErrorOf($index); as error) {
                    <div hlmFieldError [id]="'generate-time-' + $index + '-error'">
                      <ng-icon
                        name="lucideCircleAlert"
                        class="mt-0.5 shrink-0 text-base"
                        aria-hidden="true"
                      />
                      <span>{{ error }}</span>
                    </div>
                  }
                </div>
              }
            </div>
            @if (state.timesRefusal(); as error) {
              <div hlmFieldError id="generate-times-error" class="mt-2">
                <ng-icon
                  name="lucideCircleAlert"
                  class="mt-0.5 shrink-0 text-base"
                  aria-hidden="true"
                />
                <span>{{ error }}</span>
              </div>
            }
            @if (state.model().startTimes.length < maxStartTimes) {
              <button
                type="button"
                data-slot="button"
                appMousePressKeepsFocus
                [class]="'mt-2 ' + outlineButton"
                (click)="addTime()"
              >
                <ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Add a time
              </button>
            }
          </fieldset>
          <div
            hlmField
            [attr.data-matches-spartan-invalid]="state.errorOf('gamesAtOnce') ? 'true' : null"
            [attr.data-invalid]="state.errorOf('gamesAtOnce') ? 'true' : null"
          >
            <label hlmFieldLabel for="generate-games-at-once">Games at the same time</label>
            <input
              hlmInput
              id="generate-games-at-once"
              type="text"
              inputmode="numeric"
              autocomplete="off"
              [formField]="state.fields.gamesAtOnce"
              (blur)="leftText('gamesAtOnce', $event)"
              [attr.aria-describedby]="atOnceDescribedBy()"
              [attr.aria-invalid]="state.errorOf('gamesAtOnce') ? 'true' : null"
              [attr.data-invalid]="state.errorOf('gamesAtOnce') ? 'true' : null"
              [attr.data-matches-spartan-invalid]="state.errorOf('gamesAtOnce') ? 'true' : null"
            />
            <p hlmFieldDescription id="generate-games-at-once-description">
              How many courts or fields each location has for this season.
            </p>
            @if (state.errorOf('gamesAtOnce'); as error) {
              <div hlmFieldError id="generate-games-at-once-error">
                <ng-icon
                  name="lucideCircleAlert"
                  class="mt-0.5 shrink-0 text-base"
                  aria-hidden="true"
                />
                <span>{{ error }}</span>
              </div>
            }
          </div>
          @if (source().locations.length > 1) {
            <fieldset
              id="generate-locations"
              [attr.data-invalid]="state.errorOf('locationIds') ? 'true' : null"
              [attr.aria-describedby]="describedBy('locationIds', 'generate-locations')"
              (focusout)="leftGroup('locationIds', $event)"
            >
              <legend class="mb-1.5 text-sm font-medium">Locations</legend>
              <div class="space-y-2">
                @for (location of source().locations; track location.locationId) {
                  <div hlmField orientation="horizontal">
                    <app-checkbox
                      [controlId]="'generate-location-' + location.locationId"
                      [checked]="state.model().locationIds.includes(location.locationId)"
                      (checkedChange)="state.chooseLocation(location.locationId)"
                    />
                    <label
                      hlmFieldLabel
                      class="wrap-anywhere"
                      [for]="'generate-location-' + location.locationId"
                      >{{ location.name }}</label
                    >
                  </div>
                }
              </div>
              @if (state.errorOf('locationIds'); as error) {
                <div hlmFieldError id="generate-locations-error" class="mt-2">
                  <ng-icon
                    name="lucideCircleAlert"
                    class="mt-0.5 shrink-0 text-base"
                    aria-hidden="true"
                  />
                  <span>{{ error }}</span>
                </div>
              }
            </fieldset>
          }
          <app-chip-radio-group
            name="generate-meetings"
            legend="Each pair plays"
            [options]="meetings"
            [value]="'' + state.model().meetings"
            (chosen)="chooseMeetings($event)"
          />
          <details #details [open]="state.detailsOpen()" (toggle)="detailsToggled(details.open)">
            <summary
              class="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border border-input px-4 text-sm font-medium select-none hover:bg-muted md:h-9 pointer-coarse:min-h-11"
            >
              Dates and teams
            </summary>
            <div class="mt-4 space-y-4">
              <div class="grid gap-6 sm:grid-cols-2">
                @for (date of dateFields; track date.field) {
                  <div
                    hlmField
                    [attr.data-matches-spartan-invalid]="state.errorOf(date.field) ? 'true' : null"
                    [attr.data-invalid]="state.errorOf(date.field) ? 'true' : null"
                  >
                    <label hlmFieldLabel [for]="date.id">{{ date.label }}</label>
                    <input
                      hlmInput
                      type="date"
                      autocomplete="off"
                      [id]="date.id"
                      [formField]="state.fields[date.field]"
                      (blur)="leftText(date.field, $event)"
                      [attr.aria-describedby]="describedBy(date.field, date.id)"
                      [attr.aria-invalid]="state.errorOf(date.field) ? 'true' : null"
                      [attr.data-invalid]="state.errorOf(date.field) ? 'true' : null"
                      [attr.data-matches-spartan-invalid]="
                        state.errorOf(date.field) ? 'true' : null
                      "
                    />
                    @if (state.errorOf(date.field); as error) {
                      <div hlmFieldError [id]="date.id + '-error'">
                        <ng-icon
                          name="lucideCircleAlert"
                          class="mt-0.5 shrink-0 text-base"
                          aria-hidden="true"
                        />
                        <span>{{ error }}</span>
                      </div>
                    }
                  </div>
                }
              </div>
              <fieldset
                id="generate-teams"
                [attr.data-invalid]="state.errorOf('teamIds') ? 'true' : null"
                [attr.aria-describedby]="describedBy('teamIds', 'generate-teams')"
                (focusout)="leftGroup('teamIds', $event)"
              >
                <legend class="mb-1.5 text-sm font-medium">Teams</legend>
                <div class="space-y-2">
                  @for (team of source().teams; track team.teamId) {
                    <div hlmField orientation="horizontal">
                      <app-checkbox
                        [controlId]="'generate-team-' + team.teamId"
                        [checked]="!state.model().leftOut.includes(team.teamId)"
                        (checkedChange)="state.chooseTeam(team.teamId)"
                      />
                      <label
                        hlmFieldLabel
                        class="wrap-anywhere"
                        [for]="'generate-team-' + team.teamId"
                        >{{ team.name }}</label
                      >
                      @if (!team.confirmed) {
                        <app-confirmation-badge [confirmed]="false" />
                      }
                    </div>
                  }
                </div>
                @if (state.errorOf('teamIds'); as error) {
                  <div hlmFieldError id="generate-teams-error" class="mt-2">
                    <ng-icon
                      name="lucideCircleAlert"
                      class="mt-0.5 shrink-0 text-base"
                      aria-hidden="true"
                    />
                    <span>{{ error }}</span>
                  </div>
                }
              </fieldset>
            </div>
          </details>
          <app-round-robin-preview [preview]="preview()" />
        </div>
        <div appStickyFooter>
          <button
            type="submit"
            data-slot="button"
            appMousePressKeepsFocus
            [class]="submitClass"
            [class.opacity-50]="!state.submitting() && (preview().blocked || !online())"
            [attr.aria-disabled]="
              state.submitting() || preview().blocked || !online() ? 'true' : null
            "
            [attr.aria-describedby]="preview().blocked ? 'generate-summary' : null"
          >
            @if (state.submitting()) {
              <hlm-spinner data-icon="inline-start" />Making games…
            } @else {
              {{ submitText() }}
            }
          </button>
        </div>
      </form>
    </section>
  `,
})
export class SeasonGenerateGames implements OnInit {
  private readonly injector = inject(Injector);
  private readonly generateCall = injectMutation(api.leagueGames.generate);

  readonly seasonId = input.required<Id<'seasons'>>();
  readonly source = input.required<RoundRobinSource>();
  /** What to open with, instead of what the season's games suggest. */
  readonly initial = input<RoundRobinDraft | null>(null);
  readonly closable = input(false);
  readonly made = output<GamesMade>();
  readonly closed = output<void>();

  protected readonly online = injectOnline();
  protected readonly state = new RoundRobinFormState(() => this.source());
  private readonly latestPreview = computed(() =>
    previewOf(this.state.plan(), this.source(), this.state.settings()),
  );
  /** Held while the games are being made, as they then join the schedule the preview is made from. */
  protected readonly preview = linkedSignal<{ latest: Preview; held: boolean }, Preview>({
    source: () => ({ latest: this.latestPreview(), held: this.state.submitting() }),
    computation: ({ latest, held }, previous) => (held && previous ? previous.value : latest),
  });
  protected readonly submitText = computed(() => {
    const { count } = this.preview();
    if (count === 0) return 'Make draft games';
    return `Make ${count} draft ${count === 1 ? 'game' : 'games'}`;
  });

  protected readonly fragment = GENERATE_GAMES_FRAGMENT;
  protected readonly alerts = GENERATE_ALERTS;
  protected readonly maxStartTimes = MAX_START_TIMES;
  protected readonly meetings = MEETINGS;
  protected readonly weekdays = MONDAY_FIRST.map((day) => ({ day, name: WEEKDAY_NAMES[day] }));
  protected readonly dateFields = [
    { field: 'firstDate', id: 'generate-first-date', label: 'First game date' },
    { field: 'lastDate', id: 'generate-last-date', label: 'Last game date' },
  ] as const;
  protected readonly chipClass = chipLinkClasses;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly submitClass = `${PRIMARY_BUTTON} w-full`;
  protected readonly clearanceClass = STICKY_FOOTER_CLEARANCE;

  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');
  private readonly formElement = viewChild.required<ElementRef<HTMLFormElement>>('formElement');
  private readonly failureAlert = viewChild<AdminAlert | AdminOfflineAlert>('failureAlert');
  private readonly sectionJump = injectSectionJump((section) =>
    section.querySelector<HTMLElement>(FOCUS.weekdays),
  );

  ngOnInit(): void {
    this.state.load(this.initial() ?? startingDraft(this.source()));
  }

  jumpTo(): void {
    this.sectionJump.jump(this.section().nativeElement);
  }

  protected describedBy(field: 'weekdays' | 'locationIds' | 'teamIds', id: string): string | null;
  protected describedBy(field: 'firstDate' | 'lastDate', id: string): string | null;
  protected describedBy(
    field: 'weekdays' | 'locationIds' | 'teamIds' | 'firstDate' | 'lastDate',
    id: string,
  ): string | null {
    return this.state.errorOf(field) ? `${id}-error` : null;
  }

  protected atOnceDescribedBy(): string {
    const id = 'generate-games-at-once';
    return this.state.errorOf('gamesAtOnce')
      ? `${id}-description ${id}-error`
      : `${id}-description`;
  }

  protected leftGroup(field: 'weekdays' | 'locationIds' | 'teamIds', event: FocusEvent): void {
    if (focusLeftGroup(event)) this.state.groupLeft(field);
  }

  protected leftText(field: 'gamesAtOnce' | 'firstDate' | 'lastDate', event: FocusEvent): void {
    this.state.textLeft(field, this.stayedInForm(event));
  }

  protected leftTime(index: number, event: FocusEvent): void {
    this.state.timeLeft(index, this.stayedInForm(event));
  }

  protected chooseMeetings(key: string): void {
    this.state.chooseMeetings(Number(key));
  }

  protected detailsToggled(open: boolean): void {
    this.state.detailsOpen.set(open);
  }

  protected addTime(): void {
    this.state.addTime();
    const added = this.state.model().startTimes.length - 1;
    this.focusOn(`#generate-time-${added}`);
  }

  protected removeTime(index: number): void {
    this.state.removeTime(index);
    this.focusOn(`#generate-time-${Math.max(0, index - 1)}`);
  }

  protected close(): void {
    if (!this.state.submitting()) this.closed.emit();
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.state.submitting()) return;
    const seasonId = this.seasonId();
    const draft = this.state.model();
    const outcome = await this.state.submit(this.online(), (settings, expected) =>
      this.generateCall.run({
        seasonId,
        settings: {
          ...settings,
          weekdays: [...settings.weekdays],
          startTimes: [...settings.startTimes],
          locationIds: [...settings.locationIds],
          teamIds: [...settings.teamIds],
        },
        expected,
      }),
    );
    if (outcome.sent) this.made.emit({ made: outcome.result.made, draft });
    else if ('focus' in outcome) this.focusField(outcome.focus);
    else if ('alert' in outcome) this.focusAfterRender(() => this.failureAlert()?.focus());
  }

  private stayedInForm({ relatedTarget }: FocusEvent): boolean {
    return (
      relatedTarget instanceof Node && this.formElement().nativeElement.contains(relatedTarget)
    );
  }

  private focusField(field: RoundRobinField): void {
    if (field !== 'startTimes') return this.focusOn(FOCUS[field]);
    // A refusal of the server's names no time, so the first takes focus then.
    this.focusAfterRender(() => {
      const form = this.formElement().nativeElement;
      const time =
        form.querySelector<HTMLElement>('input[type="time"][aria-invalid="true"]') ??
        form.querySelector<HTMLElement>('input[type="time"]');
      time?.focus();
    });
  }

  private focusOn(selector: string): void {
    this.focusAfterRender(() =>
      this.formElement().nativeElement.querySelector<HTMLElement>(selector)?.focus(),
    );
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
