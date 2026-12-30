import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronDown, lucideChevronUp } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { api, injectQuery, skipToken } from '../../core/data/convex';
import { OfflineLine } from '../../offline/offline-line';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { Checkbox } from '../../ui/checkbox';
import { HlmFieldImports } from '../../ui/field';
import { HlmSkeleton } from '../../ui/skeleton';
import { AdminAlert } from './admin-alert';
import type { AssignmentChoice } from './assignment-choice';
import { OUTLINE_BUTTON } from './button-classes';

/** The seasons are asked only on opening, because an organization can have many leagues. */
@Component({
  selector: 'app-league-seasons-picker',
  imports: [AdminAlert, Checkbox, HlmFieldImports, HlmSkeleton, NgIcon, OfflineLine],
  providers: [provideIcons({ lucideChevronDown, lucideChevronUp })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <button
      #disclosure
      type="button"
      class="inline-flex items-center gap-1 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="open() ? id('seasons') : null"
      (click)="open.set(!open())"
    >
      <ng-icon
        [name]="open() ? 'lucideChevronUp' : 'lucideChevronDown'"
        class="shrink-0 text-base"
        aria-hidden="true"
      />Only some seasons<span class="sr-only"> of {{ leagueName() }}</span>
    </button>
    @if (open()) {
      <div
        [id]="id('seasons')"
        role="group"
        [attr.aria-label]="'Seasons of ' + leagueName()"
        class="mt-3"
      >
        @if (failed()) {
          <app-admin-alert
            kind="error"
            title="The seasons could not be loaded."
            description="Check your connection and try again."
          />
          <button
            type="button"
            data-slot="button"
            [class]="outlineButton + ' mt-3'"
            (click)="askAgain()"
          >
            Try again
          </button>
        } @else if (seasons(); as seasons) {
          <div data-slot="checkbox-group" class="grid gap-3">
            @for (season of seasons; track season.seasonId; let index = $index) {
              <div hlmField orientation="horizontal">
                <app-checkbox
                  [controlId]="id('season-' + (index + 1))"
                  [checked]="chosenIds().has(season.seasonId)"
                  (checkedChange)="choice().toggleSeason(season, $event)"
                />
                <div hlmFieldContent>
                  <label hlmFieldLabel [attr.for]="id('season-' + (index + 1))">{{
                    season.name
                  }}</label>
                </div>
              </div>
            } @empty {
              <p class="text-sm text-muted-foreground">This league has no seasons yet.</p>
            }
          </div>
        } @else if (offlineWithoutAnswer()) {
          <app-offline-line text="The seasons show when you're connected." />
        } @else {
          <p role="status" class="sr-only">Loading the seasons of {{ leagueName() }}.</p>
          <div aria-hidden="true" class="grid gap-3">
            @for (placeholder of placeholders; track placeholder) {
              <div class="flex h-5 items-center gap-3 pointer-coarse:h-11">
                <div hlmSkeleton class="size-4 shrink-0 rounded-sm"></div>
                <div hlmSkeleton class="h-3.5 w-32 max-w-full rounded-md"></div>
              </div>
            }
          </div>
        }
      </div>
    } @else if (chosenNames(); as names) {
      <p data-slot="chosen-seasons" class="text-sm">{{ names }}</p>
    }
  `,
})
export class LeagueSeasonsPicker {
  readonly choice = input.required<AssignmentChoice>();
  readonly leagueId = input.required<Id<'leagues'>>();
  readonly leagueName = input.required<string>();
  readonly idPrefix = input.required<string>();

  private readonly injector = inject(Injector);
  private readonly disclosure = viewChild.required<ElementRef<HTMLButtonElement>>('disclosure');

  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly placeholders = [1, 2];
  protected readonly open = signal(false);
  private readonly pausedToAskAgain = signal(false);

  private readonly list = injectQuery(api.seasons.listForOrganizer, () =>
    this.open() && !this.pausedToAskAgain() ? { leagueId: this.leagueId() } : skipToken,
  );
  protected readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() => [this.list]);
  protected readonly failed = computed(() => this.list.error() !== undefined);
  protected readonly seasons = computed(() =>
    this.list.value()?.map(({ seasonId, name }) => ({
      seasonId,
      name,
      leagueId: this.leagueId(),
      leagueName: this.leagueName(),
    })),
  );

  private readonly chosen = computed(() =>
    this.choice()
      .selectedSeasons()
      .filter(({ leagueId }) => leagueId === this.leagueId()),
  );
  protected readonly chosenIds = computed(
    () => new Set(this.chosen().map(({ seasonId }) => seasonId)),
  );
  protected readonly chosenNames = computed(() =>
    this.chosen()
      .map(({ name }) => name)
      .join(', '),
  );

  protected id(name: string): string {
    return `${this.idPrefix()}${name}`;
  }

  /** Try again goes while the seasons load, so focus moves off it first. */
  protected askAgain(): void {
    this.disclosure().nativeElement.focus();
    this.pausedToAskAgain.set(true);
    afterNextRender(() => this.pausedToAskAgain.set(false), { injector: this.injector });
  }
}
