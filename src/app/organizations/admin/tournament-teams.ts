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
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideBanknote,
  lucideInfo,
  lucideMail,
  lucideUserRound,
  lucideUsers,
  lucideUsersRound,
} from '@ng-icons/lucide';
import { MAX_MAXIMUM_TEAMS } from '../../../../convex/lib/tournamentInput';
import type { Id } from '../../../../convex/_generated/dataModel';
import { OfflineLine } from '../../offline/offline-line';
import { MarkOfflineDialog, type MarkOfflineOutcome } from '../../payments/mark-offline-dialog';
import { markedOfflineText } from '../../payments/mark-offline-text';
import { ConfirmationBadge } from '../../teams/confirmation-badge';
import { teamPath } from '../../teams/team-paths';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { teamRowLines } from '../season-management/team-row-lines';
import { AdminAlert } from './admin-alert';
import type { AlertText } from './alert-text';
import { OUTLINE_BUTTON } from './button-classes';
import { ROW_TITLE_LINK } from './link-classes';
import type { ManagedTournament, TeamsView } from './tournament-context';

export type { TeamsView } from './tournament-context';

/** What the section reads of the tournament: the count and the status are known before the teams answer. */
export type TeamsTournament = Pick<
  ManagedTournament,
  | 'organization'
  | 'status'
  | 'maximumTeams'
  | 'minimumRosterSize'
  | 'teamCount'
  | 'teamPriceCents'
  | 'playerPriceCents'
>;

const PANEL = 'overflow-hidden';
const PANEL_HEAD =
  'flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5';
const PANEL_NOTE = 'border-b border-border px-4 py-3 md:px-5';
const COUNT_LINE =
  'border-b border-border px-4 py-2 text-sm text-muted-foreground tabular-nums md:px-5';
const ROW = 'px-4 py-3.5 md:px-5';
/** The captain and roster lines, with the lines of the prices the tournament has. */
const ROW_LINES_HEIGHT = {
  none: 'min-h-11',
  player: 'min-h-17',
  team: 'min-h-21 pointer-coarse:min-h-23',
  both: 'min-h-27 pointer-coarse:min-h-29',
};
/** As tall as the button a team that owes the price has on it, whether or not this team does. */
const TEAM_PRICE_LINE = 'flex min-h-9 items-center justify-between gap-x-3 pointer-coarse:min-h-11';
const LINE = 'flex items-start gap-1.5 text-sm text-muted-foreground';
const LINE_ICON = 'mt-0.5 shrink-0 text-base';
const EMPTY = 'flex flex-col items-center px-6 py-10 text-center';
const EMPTY_ICON =
  'flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground';
const EMPTY_TEXT = 'mt-1 max-w-xs text-sm text-balance text-muted-foreground';
const RETRY_LINK =
  'underline underline-offset-4 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center';

type TeamRow = Extract<TeamsView, { status: 'ready' }>['teams']['rows'][number];

function priceLineOf({ teamPrice, teamPricePaidOffline, reasons }: TeamRow) {
  if (teamPricePaidOffline) {
    return { icon: 'lucideBanknote', slot: 'team-price', text: 'Team price paid offline' };
  }
  if (teamPrice === 'paid') {
    return { icon: 'lucideInfo', slot: 'team-price', text: 'Team price paid' };
  }
  const reason = reasons.find(({ kind }) => kind.startsWith('team_price'));
  return reason ? { icon: 'lucideInfo', slot: 'reason', text: reason.text } : null;
}

const PUBLISHED_EMPTY_TEXT = 'Teams appear here when captains register them.';
const DRAFT_EMPTY_TEXT = 'Teams can register once the tournament is published.';

@Component({
  selector: 'app-tournament-teams',
  imports: [
    AdminAlert,
    ConfirmationBadge,
    HlmCard,
    HlmSkeleton,
    MarkOfflineDialog,
    NgIcon,
    OfflineLine,
    RouterLink,
  ],
  providers: [
    provideIcons({
      lucideBanknote,
      lucideInfo,
      lucideMail,
      lucideUserRound,
      lucideUsers,
      lucideUsersRound,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section hlmCard size="bare" id="teams" aria-labelledby="teams-heading" [class]="panel">
      <div [class]="panelHead">
        <h2 id="teams-heading" tabindex="-1" class="font-semibold focus:outline-none">Teams</h2>
        @if (count(); as count) {
          <p class="text-sm text-muted-foreground tabular-nums" data-slot="team-count">
            {{ count }}
          </p>
        }
      </div>
      @if (markedOffline(); as marked) {
        <div [class]="panelNote">
          <app-admin-alert
            #markedNotice
            kind="success"
            [title]="marked.title"
            [description]="marked.description"
          />
        </div>
      }
      @switch (view().status) {
        @case ('loading') {
          <p role="status" class="sr-only">Loading the teams.</p>
          @if (skeletonRows().length > 0) {
            <div aria-hidden="true" [class]="countLine">
              <div class="flex h-5 items-center">
                <div hlmSkeleton aria-hidden="true" class="rounded-md h-3.5 w-40"></div>
              </div>
            </div>
            <div aria-hidden="true" class="divide-y divide-border">
              @for (row of skeletonRows(); track row) {
                <div data-slot="teams-skeleton-row" [class]="rowPadding">
                  <div class="flex min-h-6 items-center pointer-coarse:min-h-11">
                    <div
                      hlmSkeleton
                      aria-hidden="true"
                      class="rounded-md h-4 w-32 max-w-full"
                    ></div>
                  </div>
                  <div class="mt-1.5 flex flex-col gap-1">
                    <div class="flex h-5 items-center">
                      <div
                        hlmSkeleton
                        aria-hidden="true"
                        class="rounded-md h-3.5 w-44 max-w-full"
                      ></div>
                    </div>
                    <div class="flex h-5 items-center">
                      <div
                        hlmSkeleton
                        aria-hidden="true"
                        class="rounded-md h-3.5 w-36 max-w-full"
                      ></div>
                    </div>
                    @for (price of priceLines(); track price) {
                      <div [class]="price === 'team' ? teamPriceLine : 'flex h-5 items-center'">
                        <div
                          hlmSkeleton
                          aria-hidden="true"
                          class="rounded-md h-3.5 w-28 max-w-full"
                        ></div>
                      </div>
                    }
                  </div>
                </div>
              }
            </div>
          } @else {
            <div data-slot="teams-skeleton-empty" aria-hidden="true" [class]="empty">
              <div hlmSkeleton aria-hidden="true" class="size-10 rounded-lg"></div>
              <div class="mt-4 flex min-h-6 items-center">
                <div hlmSkeleton aria-hidden="true" class="rounded-md h-4 w-28"></div>
              </div>
              <p [class]="emptyTextClass + ' relative'">
                <span class="invisible">{{ emptyText() }}</span>
                <span
                  hlmSkeleton
                  aria-hidden="true"
                  class="rounded-md absolute inset-x-6 top-1 h-3.5"
                ></span>
              </p>
            </div>
          }
        }
        @case ('offline') {
          <div class="px-4 py-4 md:px-5">
            <app-offline-line text="The teams show when you're connected." />
          </div>
        }
        @case ('error') {
          <div class="px-4 py-4 md:px-5">
            <app-admin-alert
              kind="error"
              title="The teams could not be loaded."
              description="Check your connection and try again."
              ><a [href]="retryHref()" [class]="retryLink">Try again</a></app-admin-alert
            >
          </div>
        }
        @case ('ready') {
          @if (rows().length > 0) {
            <p data-testid="confirmed-count" [class]="countLine">{{ confirmedCount() }}</p>
            <ul id="teams-list" role="list" class="divide-y divide-border">
              @for (team of rows(); track team.teamId) {
                <li [class]="rowPadding">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                    <h3 class="me-1 min-w-0 font-medium wrap-anywhere">
                      <a [routerLink]="team.path" [class]="rowLink">{{ team.name }}</a>
                    </h3>
                    <app-confirmation-badge [confirmed]="team.confirmed" />
                  </div>
                  <div [class]="rowLines()">
                    <p [class]="line">
                      <ng-icon
                        name="lucideUserRound"
                        [class]="lineIcon"
                        aria-hidden="true"
                      /><span>{{ team.captainLine }}</span>
                    </p>
                    <p [class]="line">
                      <ng-icon name="lucideUsers" [class]="lineIcon" aria-hidden="true" /><span
                        data-slot="roster"
                        >{{ team.lines.roster }}</span
                      >
                    </p>
                    @if (team.priceLine; as price) {
                      <div [class]="teamPriceLine">
                        <p [class]="line">
                          <ng-icon [name]="price.icon" [class]="lineIcon" aria-hidden="true" /><span
                            [attr.data-slot]="price.slot"
                            >{{ price.text }}</span
                          >
                        </p>
                        @if (team.teamPrice === 'due') {
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            data-slot="button"
                            [attr.data-mark-offline-team-id]="team.teamId"
                            [class]="outlineButton"
                            (click)="openMarkOffline(team)"
                          >
                            <ng-icon
                              name="lucideBanknote"
                              data-icon="inline-start"
                              aria-hidden="true"
                            />Mark paid offline<span class="sr-only"> for {{ team.name }}</span>
                          </button>
                        }
                      </div>
                    }
                    @for (reason of team.feeReasons; track reason.kind) {
                      <p [class]="line">
                        <ng-icon name="lucideInfo" [class]="lineIcon" aria-hidden="true" /><span
                          data-slot="reason"
                          >{{ reason.text }}</span
                        >
                      </p>
                    }
                    @if (team.teamPriceAdjustment; as adjustment) {
                      <p [class]="line">
                        <ng-icon name="lucideInfo" [class]="lineIcon" aria-hidden="true" /><span
                          data-slot="team-price-adjustment"
                          >{{ adjustment }}</span
                        >
                      </p>
                    }
                    @if (team.lines.invites; as invites) {
                      <p [class]="line">
                        <ng-icon name="lucideMail" [class]="lineIcon" aria-hidden="true" /><span
                          data-slot="invites"
                          >{{ invites }}</span
                        >
                      </p>
                    }
                  </div>
                </li>
              }
            </ul>
          } @else {
            <div [class]="empty">
              <span [class]="emptyIcon"
                ><ng-icon name="lucideUsersRound" class="text-xl" aria-hidden="true"
              /></span>
              <p class="mt-4 font-medium">No teams yet</p>
              <p [class]="emptyTextClass">{{ emptyText() }}</p>
            </div>
          }
        }
      }
    </section>
    <app-mark-offline-dialog
      program="tournament"
      [organizationSlug]="tournament().organization.slug"
      (dismissed)="markOfflineDismissed($event)"
    />
  `,
})
export class TournamentTeams {
  readonly tournament = input.required<TeamsTournament>();
  readonly view = input.required<TeamsView>();
  readonly retryHref = input.required<string>();

  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly markOfflineDialog = viewChild.required(MarkOfflineDialog);
  private readonly markedNotice = viewChild<AdminAlert>('markedNotice');

  readonly dialogOpen = computed(() => this.markOfflineDialog().isOpen());

  protected readonly markedOffline = signal<AlertText | null>(null);

  protected readonly panel = PANEL;
  protected readonly panelNote = PANEL_NOTE;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly teamPriceLine = TEAM_PRICE_LINE;
  protected readonly panelHead = PANEL_HEAD;
  protected readonly countLine = COUNT_LINE;
  protected readonly rowPadding = ROW;
  protected readonly line = LINE;
  protected readonly lineIcon = LINE_ICON;
  protected readonly empty = EMPTY;
  protected readonly emptyIcon = EMPTY_ICON;
  protected readonly emptyTextClass = EMPTY_TEXT;
  protected readonly retryLink = RETRY_LINK;
  protected readonly rowLink = ROW_TITLE_LINK;

  protected readonly emptyText = computed(() =>
    this.tournament().status === 'published' ? PUBLISHED_EMPTY_TEXT : DRAFT_EMPTY_TEXT,
  );

  protected readonly rows = computed(() => {
    const view = this.view();
    if (view.status !== 'ready') return [];
    const { minimumRosterSize } = this.tournament();
    return view.teams.rows.map((team) => ({
      ...team,
      path: teamPath(team.teamId),
      captainLine: team.captainName === '' ? 'No captain' : `Captain: ${team.captainName}`,
      lines: teamRowLines(team.rosterCount, minimumRosterSize, team.pendingInviteCount),
      priceLine: priceLineOf(team),
      feeReasons: team.reasons.filter(({ kind }) => kind === 'fees'),
    }));
  });

  protected readonly count = computed(() => {
    const view = this.view();
    return view.status === 'ready' && view.teams.rows.length > 0
      ? `${view.teams.teamCount} of ${this.tournament().maximumTeams} teams`
      : null;
  });

  protected readonly confirmedCount = computed(() => {
    const rows = this.rows();
    const confirmed = rows.filter((team) => team.confirmed).length;
    return `${confirmed} of ${rows.length} ${rows.length === 1 ? 'team' : 'teams'} confirmed`;
  });

  /** The prices that can each take a line in a row. */
  protected readonly priceLines = computed(() => {
    const { teamPriceCents, playerPriceCents } = this.tournament();
    return [
      ...(teamPriceCents === undefined ? [] : (['team'] as const)),
      ...(playerPriceCents === undefined ? [] : (['player'] as const)),
    ];
  });

  private readonly pricesHeld = computed(() => {
    const [first = 'none', second] = this.priceLines();
    return second ? 'both' : first;
  });

  /** As tall as the skeleton's, whichever of its lines a team needs. */
  protected readonly rowLines = computed(
    () => `mt-1.5 flex flex-col gap-1 ${ROW_LINES_HEIGHT[this.pricesHeld()]}`,
  );

  /** One row for each team the tournament holds, so the section keeps its height when the answer arrives. */
  protected readonly skeletonRows = computed(() =>
    Array.from({ length: Math.min(this.tournament().teamCount, MAX_MAXIMUM_TEAMS) }, (_, i) => i),
  );

  protected openMarkOffline({ teamId, name }: { teamId: Id<'teams'>; name: string }): void {
    this.markedOffline.set(null);
    this.markOfflineDialog().open({ kind: 'team', teamId, name });
  }

  /** A mark moves focus to the status, because the row's button is gone; a cancel puts it back on the button, or on the heading when the team has paid since. */
  protected markOfflineDismissed({ target, feeCents }: MarkOfflineOutcome): void {
    if (feeCents !== null) this.markedOffline.set(markedOfflineText(target.name, feeCents));
    afterNextRender(
      () => {
        if (feeCents !== null) return this.markedNotice()?.focus();
        const host = this.host.nativeElement;
        const button =
          target.kind === 'team'
            ? host.querySelector<HTMLElement>(
                `button[data-mark-offline-team-id="${target.teamId}"]`,
              )
            : null;
        (button ?? host.querySelector<HTMLElement>('#teams-heading'))?.focus();
      },
      { injector: this.injector },
    );
  }
}
