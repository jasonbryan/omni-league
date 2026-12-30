import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideBanknote,
  lucideCalendarClock,
  lucideCalendarDays,
  lucideCircleCheck,
  lucideCircleDashed,
  lucideGlobe,
  lucideInfo,
  lucideListOrdered,
  lucideMail,
  lucideUserPlus,
  lucideUserRound,
  lucideUsers,
  lucideUsersRound,
} from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import { formatUsd } from '../../../../convex/lib/price';
import { registrationIsOpen } from '../../../../convex/lib/registration';
import { formatCalendarDate } from '../../../../convex/lib/seasonInput';
import { seasonPriceRules } from '../../../../convex/lib/seasonPricing';
import { sportName } from '../../../../convex/lib/sports';
import { everyTeamPrice } from '../../../../convex/lib/teamPricing';
import { api, injectMutation } from '../../core/data/convex';
import { injectNow } from '../../core/now';
import { MarkOfflineDialog, type MarkOfflineOutcome } from '../../payments/mark-offline-dialog';
import { markedOfflineText } from '../../payments/mark-offline-text';
import { ConfirmationBadge } from '../../teams/confirmation-badge';
import { teamPath } from '../../teams/team-paths';
import { HlmBreadcrumbImports } from '../../ui/breadcrumb';
import { injectProgramArchived } from '../admin/program-archived';
import { ProgramStatusBadge } from '../admin/program-status-badge';
import { AdminAlert } from '../admin/admin-alert';
import type { AlertText } from '../admin/alert-text';
import { adminPath } from '../admin/admin-path';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../admin/button-classes';
import { HlmBadge } from '../../ui/badge';
import { formatDay } from '../admin/format-day';
import { ROW_TITLE_LINK } from '../admin/link-classes';
import { CAP_NOTE } from '../admin/note-classes';
import { WaitlistPanel } from '../admin/waitlist-panel';
import { CRUMB_LINK, LEAGUE_CRUMB_LINK, NAME_CRUMB } from '../admin/program-breadcrumb';
import { leaguePath } from '../league/league-path';
import { PublishSeasonDialog, type PublishSeasonOutcome } from '../league/publish-season-dialog';
import { seasonDates } from '../league/season-dates';
import { SEASON_PRICE_TEXTS } from '../prices/price-text';
import { PricesCard } from '../prices/prices-card';
import type { ProgramPricing, SavePrices } from '../prices/program-pricing';
import { publicSeasonPath } from '../public-league/public-league-path';
import { FreeAgentRefundNotice } from './free-agent-refund-notice';
import { PlaceFreeAgentDialog, type PlaceFreeAgentOutcome } from './place-free-agent-dialog';
import {
  freeAgentPaymentText,
  freeAgentRefundText,
  placedText,
  RETURN_BY_HAND,
} from './place-free-agent-text';
import { SeasonContext, type OrganizerSeason, type SeasonFreeAgents } from './season-context';
import { SeasonLimits } from './season-limits';
import { SeasonSchedule } from './season-schedule';
import { seasonManagementPath } from './season-management-path';
import { teamRowLines } from './team-row-lines';
import { HlmCard } from '../../ui/card';
import { paymentsViewer } from '../admin/payments-viewer';

const LINE = 'flex items-start gap-1.5 text-sm text-muted-foreground';
const LINE_ICON = 'mt-0.5 shrink-0 text-base';
const PANEL = 'overflow-hidden';
const PANEL_HEAD =
  'flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5';
const TILE = 'px-3 py-3 md:px-4 md:py-4';
const TILE_LABEL = 'flex items-center gap-2 text-xs font-medium text-muted-foreground md:text-sm';
const TILE_ICON =
  'hidden size-7 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground md:flex';
const TILE_VALUE = 'mt-1 text-2xl font-semibold tabular-nums md:mt-2';
const EMPTY = 'flex flex-col items-center px-6 py-10 text-center';
const EMPTY_ICON =
  'flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground';
const EMPTY_TEXT = 'mt-1 max-w-xs text-sm text-balance text-muted-foreground';
const PANEL_NOTE = 'border-b border-border px-4 py-3 md:px-5';
const EMAIL_LINK =
  'inline-flex items-center break-all underline underline-offset-4 hover:text-foreground pointer-coarse:min-h-11';

type FreeAgentRow = SeasonFreeAgents['rows'][number];
type FreeAgentRef = Pick<FreeAgentRow, 'freeAgentId' | 'name'>;

/** The one button a row has: Mark paid offline, or Place on team. */
const freeAgentButton = (freeAgentId: FreeAgentRow['freeAgentId']) =>
  `button[data-free-agent-id="${freeAgentId}"]`;

/** Stands where a priced row's button would, so the row keeps its height as they pay. */
function noPlaceYetText(
  { state }: NonNullable<FreeAgentRow['payment']>,
  hasTeams: boolean,
): string | null {
  if (!hasTeams) return 'No team to place them on yet.';
  return state === 'paid' ? null : "You can place them once they've paid.";
}

const twoDigits = (n: number) => String(n).padStart(2, '0');

/** The viewer's own calendar day, as the visible date shows it. */
function localDay(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
}

@Component({
  selector: 'app-season-management',
  imports: [
    AdminAlert,
    ConfirmationBadge,
    FreeAgentRefundNotice,
    HlmBadge,
    HlmBreadcrumbImports,
    HlmCard,
    MarkOfflineDialog,
    NgIcon,
    PlaceFreeAgentDialog,
    ProgramStatusBadge,
    PublishSeasonDialog,
    RouterLink,
    SeasonLimits,
    SeasonSchedule,
    PricesCard,
    WaitlistPanel,
  ],
  providers: [
    provideIcons({
      lucideBanknote,
      lucideCalendarClock,
      lucideCalendarDays,
      lucideCircleCheck,
      lucideCircleDashed,
      lucideGlobe,
      lucideInfo,
      lucideListOrdered,
      lucideMail,
      lucideUserPlus,
      lucideUserRound,
      lucideUsers,
      lucideUsersRound,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'block mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8',
    '[attr.inert]':
      'publishOpen() || placeOpen() || markOfflineOpen() || scheduleDialogOpen() ? "" : null',
  },
  template: `
    @if (league(); as league) {
      @if (season(); as season) {
        <nav hlmBreadcrumb aria-label="Breadcrumb">
          <ol hlmBreadcrumbList class="flex-nowrap gap-x-1.5 whitespace-nowrap">
            <li hlmBreadcrumbItem [class]="nameCrumb">
              <a hlmBreadcrumbLink [link]="leagueHref()" [class]="leagueCrumbLink"
                ><span class="truncate">{{ league.name }}</span></a
              >
            </li>
            <li hlmBreadcrumbSeparator class="shrink-0"></li>
            <li hlmBreadcrumbItem class="flex min-w-16 shrink-100">
              <a hlmBreadcrumbPage [link]="seasonHref()" [class]="crumbLink"
                ><span class="truncate">{{ season.name }}</span></a
              >
            </li>
          </ol>
        </nav>
        <h1 class="mt-2 text-2xl font-semibold tracking-tight text-balance md:text-3xl">
          {{ season.name }}
        </h1>
        <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
          @if (archived()) {
            <app-program-status-badge status="archived" />
          } @else if (season.status === 'published') {
            <span hlmBadge variant="default"
              ><ng-icon
                name="lucideCircleCheck"
                data-icon="inline-start"
                aria-hidden="true"
              />Published</span
            >
          } @else {
            <span hlmBadge variant="outline"
              ><ng-icon
                name="lucideCircleDashed"
                data-icon="inline-start"
                aria-hidden="true"
              />Draft</span
            >
          }
          <span hlmBadge variant="secondary">{{ sport() }}</span>
        </div>
        <div class="mt-2 flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:gap-x-4">
          <p [class]="line">
            <ng-icon name="lucideCalendarDays" [class]="lineIcon" aria-hidden="true" /><span
              ><span class="sr-only">Dates: </span
              >{{ dates(season.startDate, season.endDate) }}</span
            >
          </p>
          <p [class]="line">
            <ng-icon name="lucideCalendarClock" [class]="lineIcon" aria-hidden="true" /><span
              >Registration deadline {{ day(season.registrationDeadline) }}</span
            >
          </p>
          <p [class]="line">
            <ng-icon name="lucideUsers" [class]="lineIcon" aria-hidden="true" /><span
              >{{ season.formatName }} · at least {{ season.minimumRosterSize }} players</span
            >
          </p>
        </div>
        @if (archived()) {
          <app-admin-alert
            data-slot="league-archived"
            class="mt-4"
            kind="info"
            [title]="league.name + ' is archived'"
            description="Its seasons are off the public page, and nobody can change them."
            ><a [routerLink]="leagueHref()">Open {{ league.name }}</a></app-admin-alert
          >
        } @else if (season.status !== 'published') {
          @if (league.status === 'published') {
            <button
              id="publish-season"
              type="button"
              data-slot="button"
              aria-haspopup="dialog"
              [class]="primaryButton + ' mt-4'"
              (click)="publish(season, league.name)"
            >
              <ng-icon name="lucideGlobe" data-icon="inline-start" aria-hidden="true" />Publish
              season
            </button>
          } @else {
            <p data-slot="league-draft" class="mt-4 text-sm">
              The league must be published first.
              @if (managesOrganization()) {
                <a [routerLink]="leaguesPath()" class="underline underline-offset-4"
                  >Publish {{ league.name }} in Leagues</a
                >.
              } @else {
                Ask an owner or admin.
              }
            </p>
          }
        }
        @if (archived() ? null : published(); as name) {
          <app-admin-alert
            #publishedNotice
            class="mt-4"
            kind="success"
            [title]="name + ' is published.'"
            description="It’s on the league’s public page now."
            ><a [routerLink]="publicPath()">View season page</a></app-admin-alert
          >
        }
        <app-season-limits
          [seasonId]="season.seasonId"
          [maxTeams]="season.maxTeams"
          [teamCount]="season.teamCount"
          [maxRosterSize]="season.maxRosterSize"
          [minimumRosterSize]="season.minimumRosterSize"
          [largestRoster]="season.largestRoster"
          [waitlistCount]="waitlistCount()"
        />
        @if (pricing(); as pricing) {
          <app-prices-card margin="mt-6" [pricing]="pricing" [save]="savePrices" />
        }
        <dl class="mt-6 grid grid-cols-3 gap-3 md:gap-4">
          <div hlmCard size="bare" [class]="tile">
            <dt [class]="tileLabel">
              <span [class]="tileIcon"
                ><ng-icon name="lucideUsersRound" class="text-base" aria-hidden="true" /></span
              >Teams
            </dt>
            <dd [class]="tileValue" data-testid="team-count">
              {{ season.teamCount }}
              @if (season.maxTeams !== undefined) {
                <span class="text-base font-medium text-muted-foreground">
                  of {{ season.maxTeams }}</span
                >
              }
            </dd>
          </div>
          <div hlmCard size="bare" [class]="tile">
            <dt [class]="tileLabel">
              <span [class]="tileIcon"
                ><ng-icon name="lucideUserRound" class="text-base" aria-hidden="true" /></span
              >Free agents waiting
            </dt>
            <dd [class]="tileValue" data-testid="free-agent-count">{{ freeAgentCount() }}</dd>
          </div>
          <div hlmCard size="bare" [class]="tile">
            <dt [class]="tileLabel">
              <span [class]="tileIcon"
                ><ng-icon name="lucideListOrdered" class="text-base" aria-hidden="true" /></span
              >On the waitlist
            </dt>
            <dd [class]="tileValue" data-testid="waitlist-tile">{{ waitlistTile() }}</dd>
          </div>
        </dl>
        <div class="mt-4 grid items-start gap-4 md:mt-6 md:gap-6 lg:grid-cols-3">
          <section
            hlmCard
            size="bare"
            aria-labelledby="teams-heading"
            [class]="panel + ' lg:col-span-2'"
          >
            <div [class]="panelHead">
              <h2 id="teams-heading" tabindex="-1" class="font-semibold">Teams</h2>
              @if (confirmedCount(); as confirmedCount) {
                <p data-testid="confirmed-count" class="text-sm text-muted-foreground tabular-nums">
                  {{ confirmedCount }}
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
            @if (teams().length > 0) {
              <ul id="teams-list" role="list" class="divide-y divide-border">
                @for (team of teams(); track team.teamId) {
                  <li class="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3.5 md:px-5">
                    <div class="min-w-0 flex-1">
                      <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                        <h3 class="me-1 font-medium">
                          <a [routerLink]="team.path" [class]="rowLink">{{ team.name }}</a>
                        </h3>
                        <app-confirmation-badge [confirmed]="team.confirmed" />
                      </div>
                      <div class="mt-1.5 flex flex-col gap-1">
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
                        @for (reason of team.feeReasons; track reason.kind) {
                          <p [class]="line">
                            <ng-icon name="lucideInfo" [class]="lineIcon" aria-hidden="true" /><span
                              data-slot="reason"
                              >{{ reason.text }}</span
                            >
                          </p>
                        }
                        @if (team.teamPrice === 'paid_offline') {
                          <p [class]="line">
                            <ng-icon
                              name="lucideBanknote"
                              [class]="lineIcon"
                              aria-hidden="true"
                            /><span data-slot="team-price-offline">Team price paid offline</span>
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
                    </div>
                    @if (team.teamPrice === 'due') {
                      <div class="w-full sm:w-auto">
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
                      </div>
                    }
                  </li>
                }
              </ul>
              @if (season.teamCount > teams().length) {
                <p [class]="capNote">
                  Showing the first {{ teams().length }} of {{ season.teamCount }} teams.
                </p>
              }
            } @else {
              <div [class]="empty">
                <span [class]="emptyIcon"
                  ><ng-icon name="lucideUsersRound" class="text-xl" aria-hidden="true"
                /></span>
                <p class="mt-4 font-medium">No teams yet</p>
                @if (season.status === 'published' && !archived()) {
                  <p [class]="emptyText">Teams appear here when captains register them.</p>
                } @else if (!archived()) {
                  <p [class]="emptyText">Teams can register once the season is published.</p>
                }
              </div>
            }
          </section>
          <app-waitlist-panel
            class="lg:col-span-2"
            subject="season"
            [waitlist]="waitlist()"
            [teamCount]="season.teamCount"
            [maxTeams]="season.maxTeams"
            [paymentsViewer]="paymentsViewer()"
          />
          <section
            id="free-agents"
            hlmCard
            size="bare"
            aria-labelledby="free-agents-heading"
            [class]="panel + ' lg:col-start-3 lg:row-span-2 lg:row-start-1'"
          >
            <div [class]="panelHead">
              <h2 id="free-agents-heading" tabindex="-1" class="font-semibold">Free agents</h2>
            </div>
            @if (freeAgentStatus(); as status) {
              <div [class]="panelNote">
                <app-admin-alert
                  #freeAgentNotice
                  kind="success"
                  [title]="status.title"
                  [description]="status.description"
                />
              </div>
            }
            @if (freeAgents(); as freeAgents) {
              @if (freeAgents.rows.length > 0 || unplacedPayments().length > 0) {
                @if (hasPricedFreeAgents()) {
                  <app-free-agent-refund-notice
                    [registrationClosed]="registrationClosed()"
                    [owedCount]="owedCount()"
                    [listedCount]="freeAgents.rows.length"
                    [hasMore]="freeAgents.hasMore"
                  />
                }
                @if (freeAgents.rows.length > 0 && teams().length === 0 && !archived()) {
                  <div [class]="panelNote">
                    <app-admin-alert
                      kind="info"
                      title="No team to place them on yet"
                      description="Place free agents once a team registers."
                    />
                  </div>
                }
                <ul id="free-agents-list" role="list" class="divide-y divide-border">
                  @for (row of freeAgentRows(); track row.freeAgentId) {
                    <li class="px-4 py-3.5 md:px-5">
                      <h3 class="font-medium">{{ row.name }}</h3>
                      <div class="mt-1 flex flex-col gap-1">
                        <p [class]="line">
                          <ng-icon name="lucideMail" [class]="lineIcon" aria-hidden="true" /><span
                            ><span class="sr-only">Email: </span
                            ><a [href]="row.mailto" [class]="emailLink">{{ row.email }}</a></span
                          >
                        </p>
                        <p [class]="line">
                          <ng-icon
                            name="lucideCalendarDays"
                            [class]="lineIcon"
                            aria-hidden="true"
                          /><span
                            >Registered
                            <time [attr.datetime]="row.datetime">{{ row.registered }}</time></span
                          >
                        </p>
                        @if (row.paymentText; as paymentText) {
                          <p [class]="line">
                            <ng-icon
                              name="lucideBanknote"
                              [class]="lineIcon"
                              aria-hidden="true"
                            /><span data-slot="free-agent-payment">{{ paymentText }}</span>
                          </p>
                          @if (registrationClosed()) {
                            <div class="grid">
                              <!-- As tall as the longest text, so the rows below stay where they are. -->
                              <p
                                [class]="line + ' invisible col-start-1 row-start-1'"
                                aria-hidden="true"
                              >
                                <ng-icon name="lucideInfo" [class]="lineIcon" /><span>{{
                                  returnByHand
                                }}</span>
                              </p>
                              @if (row.refundText; as refundText) {
                                <p [class]="line + ' col-start-1 row-start-1'">
                                  <ng-icon
                                    name="lucideInfo"
                                    [class]="lineIcon"
                                    aria-hidden="true"
                                  /><span data-slot="free-agent-refund">{{ refundText }}</span>
                                </p>
                              }
                            </div>
                          }
                        }
                      </div>
                      @if (row.canMark) {
                        <div class="mt-3">
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            data-slot="button"
                            [attr.data-free-agent-id]="row.freeAgentId"
                            [class]="outlineButton"
                            (click)="openMarkFreeAgent(row)"
                          >
                            <ng-icon
                              name="lucideBanknote"
                              data-icon="inline-start"
                              aria-hidden="true"
                            />Mark paid offline<span class="sr-only"> for {{ row.name }}</span>
                          </button>
                        </div>
                      } @else if (archived() ? null : row.noPlaceYet) {
                        <p
                          class="mt-3 flex min-h-9 items-center text-sm text-muted-foreground pointer-coarse:min-h-11"
                        >
                          {{ row.noPlaceYet }}
                        </p>
                      } @else if (teams().length > 0 && !archived()) {
                        <div class="mt-3">
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            data-slot="button"
                            [attr.data-free-agent-id]="row.freeAgentId"
                            [attr.aria-label]="'Place on team: ' + row.name"
                            [class]="outlineButton"
                            (click)="openPlace(row)"
                          >
                            <ng-icon
                              name="lucideUserPlus"
                              data-icon="inline-start"
                              aria-hidden="true"
                            />Place on team
                          </button>
                        </div>
                      }
                    </li>
                  }
                  @for (payment of unplacedPayments(); track payment.paymentId) {
                    <li class="px-4 py-3.5 md:px-5">
                      <p class="font-medium">Account deleted.</p>
                      <div class="mt-1 flex flex-col gap-1">
                        <p [class]="line">
                          <ng-icon
                            name="lucideBanknote"
                            [class]="lineIcon"
                            aria-hidden="true"
                          /><span>Refund {{ payment.amount }}, paid {{ payment.paid }}.</span>
                        </p>
                        @if (payment.stripePaymentId; as stripePaymentId) {
                          <p [class]="line">
                            <ng-icon name="lucideInfo" [class]="lineIcon" aria-hidden="true" /><span
                              >Find it in your Stripe Dashboard:
                              <span class="inline-block break-all">{{
                                stripePaymentId
                              }}</span></span
                            >
                          </p>
                        }
                      </div>
                    </li>
                  }
                </ul>
                @if (freeAgents.hasMore) {
                  <p [class]="capNote">
                    Showing the {{ freeAgents.rows.length }} who registered first.
                    @if (!archived()) {
                      Place some to see the rest.
                    }
                  </p>
                }
              } @else {
                <div [class]="empty">
                  <span [class]="emptyIcon"
                    ><ng-icon name="lucideUserRound" class="text-xl" aria-hidden="true"
                  /></span>
                  <p class="mt-4 font-medium">No free agents waiting</p>
                  <p [class]="emptyText">
                    People who register without a team wait here until you place them on one.
                  </p>
                </div>
              }
            } @else {
              <div class="px-4 py-4 md:px-5">
                <app-admin-alert
                  kind="error"
                  title="The free agents could not be loaded."
                  description="Check your connection and try again."
                />
              </div>
            }
          </section>
        </div>
        <app-season-schedule
          class="mt-4 md:mt-6"
          [season]="season"
          [locations]="league.locations"
          [sport]="league.sport"
          [seasonPath]="seasonHref()"
        />
        @if (league.status === 'published') {
          <app-publish-season-dialog
            [paymentsViewer]="paymentsViewer()"
            (dismissed)="publishDismissed($event)"
          />
        }
        <app-place-free-agent-dialog
          [teams]="teams()"
          [minimumRosterSize]="season.minimumRosterSize"
          [maxRosterSize]="season.maxRosterSize"
          [paymentsViewer]="paymentsViewer()"
          (dismissed)="placeDismissed($event)"
        />
        <app-mark-offline-dialog
          program="season"
          [organizationSlug]="orgSlug()"
          (dismissed)="markOfflineDismissed($event)"
        />
      }
    }
  `,
})
export class SeasonManagement {
  private readonly context = inject(SeasonContext);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly setPrices = injectMutation(api.seasons.setPrices);

  protected readonly league = this.context.league;
  protected readonly season = this.context.season;
  protected readonly archived = injectProgramArchived();
  protected readonly freeAgents = this.context.freeAgents;
  protected readonly waitlist = this.context.waitlist;
  protected readonly waitlistCount = computed(() => this.waitlist()?.waitlistCount ?? 0);
  protected readonly waitlistTile = computed(() => {
    const waitlist = this.waitlist();
    return waitlist ? String(waitlist.waitlistCount) : '–';
  });

  protected readonly leagueCrumbLink = LEAGUE_CRUMB_LINK;
  protected readonly crumbLink = CRUMB_LINK;
  protected readonly nameCrumb = NAME_CRUMB;
  protected readonly line = LINE;
  protected readonly lineIcon = LINE_ICON;
  protected readonly panel = PANEL;
  protected readonly panelHead = PANEL_HEAD;
  protected readonly tile = TILE;
  protected readonly tileLabel = TILE_LABEL;
  protected readonly tileIcon = TILE_ICON;
  protected readonly tileValue = TILE_VALUE;
  protected readonly empty = EMPTY;
  protected readonly emptyIcon = EMPTY_ICON;
  protected readonly emptyText = EMPTY_TEXT;
  protected readonly capNote = CAP_NOTE;
  protected readonly rowLink = ROW_TITLE_LINK;
  protected readonly emailLink = EMAIL_LINK;
  protected readonly panelNote = PANEL_NOTE;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly dates = seasonDates;
  protected readonly day = formatCalendarDate;
  protected readonly returnByHand = RETURN_BY_HAND;

  protected readonly orgSlug = this.context.orgSlug;
  protected readonly paymentsViewer = computed(() =>
    paymentsViewer(this.context.league()?.role, this.orgSlug()),
  );
  protected readonly leagueHref = computed(() =>
    leaguePath(this.context.orgSlug(), this.context.leagueSlug()),
  );
  protected readonly seasonHref = computed(() =>
    seasonManagementPath(
      this.context.orgSlug(),
      this.context.leagueSlug(),
      this.context.seasonSlug(),
    ),
  );
  protected readonly publicPath = computed(() =>
    publicSeasonPath(this.context.orgSlug(), this.context.leagueSlug(), this.context.seasonSlug()),
  );
  protected readonly leaguesPath = computed(() => adminPath(this.orgSlug(), 'leagues'));
  protected readonly managesOrganization = computed(() =>
    mayInOrganization(this.league()?.role, 'manageOrganization'),
  );
  protected readonly sport = computed(() => {
    const league = this.league();
    return league ? sportName(league.sport) : '';
  });

  protected readonly teams = computed(() => {
    const season = this.season();
    if (!season) return [];
    return season.teams.map((team) => ({
      ...team,
      path: teamPath(team.teamId),
      captainLine: team.captainName === '' ? 'No captain' : `Captain: ${team.captainName}`,
      lines: teamRowLines(team.rosterCount, season.minimumRosterSize, team.pendingInviteCount),
      // The roster line already says how many players the team needs.
      feeReasons: team.reasons.filter(({ kind }) => kind !== 'players'),
    }));
  });

  /** Left out when the list is empty or shows only the first teams, since the rest are not counted. */
  protected readonly confirmedCount = computed(() => {
    const season = this.season();
    const total = season?.teams.length ?? 0;
    if (!season || total === 0 || season.teamCount > total) return null;
    const confirmed = season.teams.filter((team) => team.confirmed).length;
    return `${confirmed} of ${total} ${total === 1 ? 'team' : 'teams'} confirmed`;
  });

  protected readonly pricing = computed<ProgramPricing | null>(() => {
    const season = this.season();
    return (
      season && {
        rules: seasonPriceRules(season.priceLimits),
        prices: everyTeamPrice(season),
        floorCents: season.priceLimits?.floorCents,
        locked: season.pricesLocked,
        available: season.pricesAvailable,
        texts: SEASON_PRICE_TEXTS,
      }
    );
  });
  protected readonly savePrices: SavePrices = ({ prices, expected }) =>
    this.setPrices.run({
      seasonId: this.season()!.seasonId,
      ...everyTeamPrice(prices),
      expected: everyTeamPrice(expected),
    });

  protected readonly freeAgentRows = computed(() => {
    const hasTeams = this.teams().length > 0;
    return (this.freeAgents()?.rows ?? []).map((row) => ({
      ...row,
      mailto: `mailto:${row.email}`,
      registered: formatDay(row.registeredAt),
      datetime: localDay(row.registeredAt),
      paymentText: row.payment && freeAgentPaymentText(row.payment),
      refundText: row.payment && freeAgentRefundText(row.payment),
      canMark: row.payment?.state === 'due',
      noPlaceYet: row.payment ? noPlaceYetText(row.payment, hasTeams) : null,
    }));
  });

  private readonly now = injectNow();
  protected readonly registrationClosed = computed(() => {
    const season = this.season();
    return season !== null && !registrationIsOpen(season, this.now());
  });
  protected readonly hasPricedFreeAgents = computed(() =>
    this.freeAgentRows().some(({ payment }) => payment !== undefined),
  );
  protected readonly owedCount = computed(
    () => this.freeAgentRows().filter(({ payment }) => payment?.refundableCents).length,
  );
  protected readonly unplacedPayments = computed(() =>
    (this.freeAgents()?.unplacedPayments ?? []).map((payment) => ({
      ...payment,
      amount: formatUsd(payment.amountCents),
      paid: formatDay(payment.paidAt),
    })),
  );

  private readonly publishDialog = viewChild(PublishSeasonDialog);
  private readonly publishedNotice = viewChild<AdminAlert>('publishedNotice');
  protected readonly publishOpen = computed(() => this.publishDialog()?.isOpen() ?? false);
  /** The name of the season published here; another season's page starts without it. */
  protected readonly published = linkedSignal<string | undefined, string | null>({
    source: () => this.season()?.seasonId,
    computation: () => null,
  });

  protected publish(
    { seasonId, name, registrationDeadline }: OrganizerSeason,
    leagueName: string,
  ): void {
    this.publishDialog()?.open({ seasonId, name, registrationDeadline, leagueName });
  }

  /** A published season moves focus to the status, because the button is gone. */
  protected publishDismissed({ name, published }: PublishSeasonOutcome): void {
    if (published) {
      this.published.set(name);
      afterNextRender(() => this.publishedNotice()?.focus(), { injector: this.injector });
      return;
    }
    this.focusFirstOf('#publish-season', '#teams-heading');
  }

  private readonly placeDialog = viewChild(PlaceFreeAgentDialog);
  protected readonly placeOpen = computed(() => this.placeDialog()?.isOpen() ?? false);

  private readonly schedule = viewChild(SeasonSchedule);
  protected readonly scheduleDialogOpen = computed(() => this.schedule()?.dialogOpen() ?? false);

  private readonly freeAgentNotice = viewChild<AdminAlert>('freeAgentNotice');
  protected readonly freeAgentStatus = signal<AlertText | null>(null);

  private readonly markOfflineDialog = viewChild(MarkOfflineDialog);
  private readonly markedNotice = viewChild<AdminAlert>('markedNotice');
  protected readonly markOfflineOpen = computed(() => this.markOfflineDialog()?.isOpen() ?? false);
  protected readonly markedOffline = signal<AlertText | null>(null);

  protected openMarkOffline({ teamId, name }: { teamId: Id<'teams'>; name: string }): void {
    this.markedOffline.set(null);
    this.markOfflineDialog()?.open({ kind: 'team', teamId, name });
  }

  protected openMarkFreeAgent({ freeAgentId, name }: FreeAgentRef): void {
    this.freeAgentStatus.set(null);
    this.markOfflineDialog()?.open({ kind: 'free_agent', freeAgentId, name });
  }

  /** A mark moves focus to the status, because the row's button is gone; a cancel puts it back on the row's button, or on the heading when that is gone. */
  protected markOfflineDismissed({ target, feeCents }: MarkOfflineOutcome): void {
    const isFreeAgent = target.kind === 'free_agent';
    if (feeCents !== null) {
      const status = isFreeAgent ? this.freeAgentStatus : this.markedOffline;
      const notice = isFreeAgent ? this.freeAgentNotice : this.markedNotice;
      status.set(markedOfflineText(target.name, feeCents));
      afterNextRender(() => notice()?.focus(), { injector: this.injector });
      return;
    }
    if (target.kind === 'team') {
      this.focusFirstOf(`button[data-mark-offline-team-id="${target.teamId}"]`, '#teams-heading');
    } else if (isFreeAgent) {
      this.focusFirstOf(freeAgentButton(target.freeAgentId), '#free-agents-heading');
    }
  }

  protected openPlace({ freeAgentId, name, payment }: FreeAgentRow): void {
    this.freeAgentStatus.set(null);
    this.placeDialog()?.open({ freeAgentId, name, refunded: payment?.refunded === true });
  }

  /** A placement moves focus to the status, because the row and its button are gone; a cancel puts focus back on the row's button, or on the first remaining button or the heading when the row is gone. */
  protected placeDismissed({ freeAgentId, name, placedOn }: PlaceFreeAgentOutcome): void {
    if (placedOn) {
      const minimum = this.season()?.minimumRosterSize ?? 0;
      this.freeAgentStatus.set(placedText(name, placedOn.teamName, placedOn.rosterCount, minimum));
      afterNextRender(() => this.freeAgentNotice()?.focus(), { injector: this.injector });
      return;
    }
    this.focusFirstOf(
      freeAgentButton(freeAgentId),
      '#free-agents-list button[data-free-agent-id]',
      '#free-agents-heading',
    );
  }

  private focusFirstOf(...selectors: string[]): void {
    afterNextRender(
      () => {
        const host: HTMLElement = this.host.nativeElement;
        for (const selector of selectors) {
          const element = host.querySelector<HTMLElement>(selector);
          if (element) return element.focus();
        }
      },
      { injector: this.injector },
    );
  }

  protected readonly freeAgentCount = computed(() => {
    const freeAgents = this.freeAgents();
    if (!freeAgents) return '–';
    return freeAgents.hasMore ? `${freeAgents.rows.length}+` : String(freeAgents.rows.length);
  });
}
