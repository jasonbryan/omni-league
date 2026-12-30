import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArchive,
  lucideArrowLeft,
  lucideBanknote,
  lucideCircleCheck,
  lucideCrown,
  lucideEye,
  lucideInfo,
  lucideLock,
  lucidePencil,
  lucidePlus,
  lucideShieldCheck,
  lucideUserMinus,
  lucideUserPlus,
  lucideUsers,
} from '@ng-icons/lucide';
import { map } from 'rxjs';
import { isForbidden, isForbiddenTournamentTeam } from '../../../convex/lib/forbidden';
import { AuthService } from '../core/auth/auth.service';
import { FormPanel } from '../core/forms/form-panel';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../convex/_generated/dataModel';
import { api, injectQuery, skipToken } from '../core/data/convex';
import { NotFoundView } from '../not-found/not-found-view';
import { NotSavedView } from '../offline/not-saved-view';
import { injectOfflineWithoutAnswer } from '../offline/offline-without-answer';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { HlmBadge } from '../ui/badge';
import { organizationPath } from '../organizations/organization-path';
import {
  publicLeaguePath,
  publicSeasonPath,
} from '../organizations/public-league/public-league-path';
import { publicProgramPath } from '../organizations/public-program/public-program-path';
import { MarkOfflineDialog, type MarkOfflineOutcome } from '../payments/mark-offline-dialog';
import { markedOfflineText } from '../payments/mark-offline-text';
import { ServerErrorView } from '../server-error/server-error-view';
import { Shell } from '../shell';
import { isPlainClick } from '../shell/follow-link';
import { initialsOf } from '../shell/initials';
import {
  BACK_LINK,
  DESTRUCTIVE_BUTTON,
  OUTLINE_BUTTON,
  PRIMARY_BUTTON,
} from '../ui/button/button-classes';
import { AddMinorPanel } from './add-minor-panel';
import { PlayerPriceBadge, type PlayerPriceState } from './player-price-badge';
import { PlayerPriceSection } from './player-price-section';
import { RemovePlayerDialog, type RemovePlayerOutcome } from './remove-player-dialog';
import { paidPlaceText, PAYMENT_LEAVES_TEXT, removedText } from './remove-player-text';
import { rosterCount } from './roster-count';
import { SeasonTeamsPanel } from './season-teams-panel';
import { RenameMinorForm, type RenameMinorOutcome } from './rename-minor-form';
import { ScoreReportPanel } from './score-report-panel';
import { TeamConfirmationStatus } from './team-confirmation-status';
import { TeamGamesLanding } from './team-games-landing';
import { TeamGamesPanel } from './team-games-panel';
import { TeamInviteLanding } from './team-invite-landing';
import { TeamInvitePanel } from './team-invite-panel';
import { TeamPaymentSection } from './team-payment-section';
import { teamPath } from './team-paths';
import { TeamPendingInvites } from './team-pending-invites';
import { HlmCard } from '../ui/card';
import { CONTEXT_LINK } from './team-links';
import { HlmSkeleton } from '../ui/skeleton';
import type { FragmentLanding } from '../core/fragment-landing';
import { PageTitle } from '../core/page-title';

type TeamPlayer = Pick<
  NonNullable<FunctionReturnType<typeof api.teams.getForMember>>['roster'][number],
  'rosterEntryId' | 'name' | 'placement'
>;
type TeamState = 'loading' | 'ready' | 'not-found' | 'forbidden' | 'error';

type LandingStep = 'wait' | 'nothing' | 'land';

interface RosterNotice {
  title: string;
  description?: string;
}

const PANEL = 'overflow-hidden';
/** Routed to from registration with `{ registered: true }` in the navigation state, which a reload or a shared link never carries. */
export interface TeamPageNavigationState {
  registered?: boolean;
}

@Component({
  selector: 'app-team-page',
  imports: [
    AddMinorPanel,
    AdminAlert,
    FormPanel,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    MarkOfflineDialog,
    NgIcon,
    NotFoundView,
    NotSavedView,
    PlayerPriceBadge,
    PlayerPriceSection,
    RemovePlayerDialog,
    RenameMinorForm,
    RouterLink,
    ScoreReportPanel,
    SeasonTeamsPanel,
    ServerErrorView,
    Shell,
    TeamConfirmationStatus,
    TeamGamesPanel,
    TeamInvitePanel,
    TeamPaymentSection,
    TeamPendingInvites,
  ],
  providers: [
    TeamGamesLanding,
    TeamInviteLanding,
    provideIcons({
      lucideArchive,
      lucideArrowLeft,
      lucideBanknote,
      lucideCircleCheck,
      lucideCrown,
      lucideEye,
      lucideInfo,
      lucideLock,
      lucidePencil,
      lucidePlus,
      lucideShieldCheck,
      lucideUserMinus,
      lucideUserPlus,
      lucideUsers,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-shell>
      @if (offlineWithoutAnswer()) {
        <app-not-saved-view body="signedIn" [retryHref]="path()" />
      } @else {
        @switch (state()) {
          @case ('not-found') {
            <app-not-found-view />
          }
          @case ('error') {
            <app-server-error-view [retryHref]="path()" />
          }
          @case ('forbidden') {
            <div class="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-16">
              <div
                hlmCard
                size="bare"
                class="mx-auto flex max-w-lg flex-col items-center px-6 py-10 text-center md:py-12 ${PANEL}"
              >
                <span
                  class="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground"
                >
                  <ng-icon name="lucideLock" class="text-2xl" aria-hidden="true" />
                </span>
                <h1 class="mt-6 text-2xl font-semibold tracking-tight text-balance md:text-3xl">
                  You can&rsquo;t open this team page
                </h1>
                <p class="mt-3 text-balance text-muted-foreground">
                  @if (forbiddenTournamentTeam()) {
                    Only the players on teams in its tournament and the people who run it can see
                    it.
                  } @else {
                    Only the players on teams in its season and the league&rsquo;s organizers can
                    see it.
                  }
                  If you were removed from the team, ask the captain to invite you again.
                </p>
                <a routerLink="/app" data-slot="button" [class]="primaryButton + ' mt-8'"
                  ><ng-icon name="lucideArrowLeft" data-icon="inline-start" aria-hidden="true" />Go
                  to your account</a
                >
              </div>
            </div>
          }
          @case ('loading') {
            <div class="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
              <p role="status" class="sr-only">Loading the team.</p>
              <div aria-hidden="true" class="flex h-5 items-center pointer-coarse:h-11">
                <div hlmSkeleton class="rounded-md h-4 w-28"></div>
              </div>
              <div aria-hidden="true" class="mt-3">
                <div hlmSkeleton class="rounded-md h-8 w-56 max-w-full"></div>
                <div hlmSkeleton class="rounded-md mt-3 h-4 w-72 max-w-full"></div>
                <div hlmSkeleton class="rounded-md mt-4 h-5 w-56 max-w-full"></div>
              </div>
              <div class="mt-6 grid items-start gap-4 md:gap-6 lg:grid-cols-3">
                <div aria-hidden="true" hlmCard size="bare" class="${PANEL} lg:col-span-2">
                  <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
                    <div hlmSkeleton class="rounded-md h-5 w-24"></div>
                  </div>
                  <div class="divide-y divide-border">
                    @for (row of skeletonRows; track row) {
                      <div class="flex items-start gap-3 px-4 py-3.5 md:px-5">
                        <div hlmSkeleton class="size-9 shrink-0 rounded-full"></div>
                        <div class="flex-1">
                          <div hlmSkeleton class="rounded-md h-5 w-40 max-w-full"></div>
                          <div hlmSkeleton class="rounded-md mt-2 h-5 w-20"></div>
                        </div>
                      </div>
                    }
                  </div>
                </div>
              </div>
            </div>
          }
          @default {
            @if (team(); as team) {
              <div class="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
                <a routerLink="/app" [class]="backLink"
                  ><ng-icon name="lucideArrowLeft" class="text-base" aria-hidden="true" />Home</a
                >
                <div class="mt-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
                  <div class="min-w-0">
                    <h1 class="text-2xl font-semibold tracking-tight text-balance md:text-3xl">
                      {{ team.name }}
                    </h1>
                    <p class="mt-2 text-sm text-muted-foreground">
                      @if (team.archived) {
                        {{ archivedContext() }}
                      } @else if (team.tournament; as tournament) {
                        <a [routerLink]="tournamentHref()" [class]="contextLink">{{
                          tournament.name
                        }}</a>
                      } @else {
                        <a [routerLink]="seasonHref()" [class]="contextLink">{{ seasonName() }}</a>
                        &middot;
                        <a [routerLink]="leagueHref()" [class]="contextLink">{{ leagueName() }}</a>
                      }
                      &middot;
                      <a [routerLink]="organizationHref()" [class]="contextLink">{{
                        team.organization.name
                      }}</a>
                    </p>
                    @if (team.archived) {
                      <p
                        data-testid="archived-note"
                        class="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground"
                      >
                        <ng-icon
                          name="lucideArchive"
                          class="mt-0.5 shrink-0 text-base"
                          aria-hidden="true"
                        /><span>{{ archivedLine() }}</span>
                      </p>
                    } @else if (team.viewerIsCaptain) {
                      <p class="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground">
                        <ng-icon
                          name="lucideCrown"
                          class="mt-0.5 shrink-0 text-base"
                          aria-hidden="true"
                        /><span>{{ captainLine }}</span>
                      </p>
                    } @else if (team.viewerCanManage) {
                      <p class="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground">
                        <ng-icon
                          name="lucideShieldCheck"
                          class="mt-0.5 shrink-0 text-base"
                          aria-hidden="true"
                        /><span>{{ organizerLine() }}</span>
                      </p>
                    } @else if (viewerNote(); as note) {
                      <p
                        data-testid="viewer-note"
                        class="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground"
                      >
                        <ng-icon
                          [name]="note.icon"
                          class="mt-0.5 shrink-0 text-base"
                          aria-hidden="true"
                        /><span>{{ note.text }}</span>
                      </p>
                    }
                    @if (team.confirmation; as confirmation) {
                      <app-team-confirmation-status
                        class="mt-4"
                        [confirmation]="confirmation"
                        [inviteHref]="path() + '#invite'"
                        (invite)="jumpToPanel($event)"
                      />
                    }
                  </div>
                  @if (
                    !team.archived && !fullPanel() && (team.viewerCanManage || team.viewerOnTeam)
                  ) {
                    <div class="flex flex-wrap gap-2">
                      @if (team.viewerCanManage) {
                        <button
                          #inviteButton
                          type="button"
                          data-slot="button"
                          aria-haspopup="dialog"
                          [class]="primaryButton"
                          (click)="startInvite(inviteButton)"
                        >
                          <ng-icon
                            name="lucideUserPlus"
                            data-icon="inline-start"
                            aria-hidden="true"
                          />Invite players
                        </button>
                      }
                      @if (team.viewerOnTeam) {
                        <button
                          #minorButton
                          type="button"
                          data-slot="button"
                          aria-haspopup="dialog"
                          [class]="team.viewerCanManage ? outlineButton : primaryButton"
                          (click)="startMinor(minorButton)"
                        >
                          <ng-icon
                            name="lucidePlus"
                            data-icon="inline-start"
                            aria-hidden="true"
                          />Add a minor
                        </button>
                      }
                    </div>
                  }
                </div>
                @if (registered()) {
                  <app-admin-alert
                    #registeredStatus
                    kind="success"
                    [title]="registeredTitle()"
                    [description]="registeredDescription"
                    class="mt-4"
                  />
                }
                @if (minorNotice(); as title) {
                  <app-admin-alert #minorStatus kind="success" [title]="title" class="mt-4" />
                }
                <div class="mt-6 grid items-start gap-4 md:gap-6 lg:grid-cols-3">
                  <div class="flex min-w-0 flex-col gap-4 md:gap-6 lg:col-span-2">
                    @if (team.hasTeamPayment && teamIdOf(); as id) {
                      <app-team-payment-section
                        [teamId]="id"
                        [organizationName]="team.organization.name"
                      />
                    }
                    @if (showsPlayerPrice()) {
                      <app-player-price-section
                        [payments]="playerPayments.value()"
                        [failed]="playerPayments.error() !== undefined"
                        [offline]="playerPaymentsOffline()"
                        [organizationName]="team.organization.name"
                        [notOpenedEntry]="notOpenedEntry()"
                        [firstEntryInactive]="firstOwnEntryInactive()"
                      />
                    }
                    @if (team.tournament && team.viewerIsCaptain && teamIdOf(); as id) {
                      <app-score-report-panel
                        [teamId]="id"
                        [sport]="team.tournament.sport ?? 'beachVolleyball'"
                        [setsPerGame]="team.tournament.setsPerGame ?? 1"
                        [gameCount]="team.tournament.reportableGameCount ?? 1"
                        [reportableGames]="team.tournament.reportableGames"
                      />
                    }
                    @if (team.season && teamIdOf(); as id) {
                      <app-team-games-panel
                        [teamId]="id"
                        [path]="path()"
                        [teamName]="team.name"
                        [seasonSlugs]="seasonSlugs()"
                      />
                    }
                    <section aria-labelledby="roster-heading" hlmCard size="bare" class="${PANEL}">
                      <div
                        class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
                      >
                        <h2 #rosterHeading id="roster-heading" tabindex="-1" class="font-semibold">
                          Roster
                        </h2>
                        <p class="text-sm text-muted-foreground tabular-nums">
                          <span data-testid="roster-count">{{ count().count }}</span>
                          @if (pendingCount(); as pending) {
                            &middot; <span data-testid="pending-count">{{ pending }}</span>
                          }
                        </p>
                      </div>
                      @if (rosterNotice(); as notice) {
                        <div class="border-b border-border px-4 py-3 md:px-5">
                          <app-admin-alert
                            #rosterStatus
                            kind="success"
                            [title]="notice.title"
                            [description]="notice.description"
                          />
                        </div>
                      }
                      <p
                        data-testid="roster-note"
                        class="flex items-start gap-1.5 border-b border-border px-4 py-3 text-sm text-muted-foreground md:px-5"
                      >
                        <ng-icon
                          [name]="count().met || count().full ? 'lucideCircleCheck' : 'lucideInfo'"
                          class="mt-0.5 shrink-0 text-base"
                          aria-hidden="true"
                        /><span>{{ count().note }}</span>
                      </p>
                      <ul role="list" class="divide-y divide-border">
                        @for (player of team.roster; track player.rosterEntryId) {
                          <li
                            class="flex flex-wrap items-start gap-x-3 gap-y-3 px-4 py-3.5 md:px-5"
                          >
                            <span
                              aria-hidden="true"
                              class="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground"
                              >{{ initials(player.name) }}</span
                            >
                            <div class="min-w-0 flex-1">
                              <h3 class="font-medium break-words">
                                {{ player.name }}
                                @if (player.isViewer) {
                                  <span class="text-sm font-normal text-muted-foreground"
                                    >(you)</span
                                  >
                                }
                              </h3>
                              <div class="mt-1.5 flex flex-wrap gap-x-2 gap-y-1 empty:hidden">
                                @if (player.isCaptain) {
                                  <p class="flex">
                                    <span hlmBadge variant="secondary"
                                      ><ng-icon
                                        name="lucideCrown"
                                        data-icon="inline-start"
                                        aria-hidden="true"
                                      />Captain</span
                                    >
                                  </p>
                                }
                                @if (player.minor) {
                                  <p class="flex">
                                    <span hlmBadge variant="outline">Minor</span>
                                  </p>
                                }
                                @if (isInactive(player.rosterEntryId)) {
                                  <p class="flex" data-testid="not-active">
                                    <span hlmBadge variant="outline-muted">Not active</span>
                                  </p>
                                }
                                @if (rowPriceState(player.rosterEntryId); as state) {
                                  <p class="flex h-5" data-testid="player-price-state">
                                    @if (state === 'loading') {
                                      <span
                                        hlmSkeleton
                                        class="h-5 w-28 rounded-4xl"
                                        aria-hidden="true"
                                      ></span>
                                    } @else {
                                      <app-player-price-badge [state]="state" />
                                    }
                                  </p>
                                }
                              </div>
                              @for (
                                adjustment of rowAdjustments(player.rosterEntryId);
                                track $index
                              ) {
                                <p
                                  class="mt-1 text-sm text-muted-foreground"
                                  data-testid="player-price-adjustment"
                                >
                                  {{ adjustment }}
                                </p>
                              }
                              @if (player.minor; as minor) {
                                <p class="mt-1 text-sm text-muted-foreground">
                                  Guardian: {{ minor.guardianName }}
                                </p>
                              }
                            </div>
                            @if (
                              player.viewerCanRename ||
                              player.viewerCanRemove ||
                              canMarkOffline(player)
                            ) {
                              <div class="flex w-full flex-wrap gap-2 ps-12 sm:w-auto sm:ps-0">
                                @if (canMarkOffline(player)) {
                                  <button
                                    type="button"
                                    aria-haspopup="dialog"
                                    data-slot="button"
                                    [attr.data-mark-offline-entry-id]="player.rosterEntryId"
                                    [class]="outlineButton"
                                    (click)="openMarkOffline(player)"
                                  >
                                    <ng-icon
                                      name="lucideBanknote"
                                      data-icon="inline-start"
                                      aria-hidden="true"
                                    />Mark paid offline<span class="sr-only">
                                      for {{ player.name }}</span
                                    >
                                  </button>
                                }
                                @if (player.viewerCanRename) {
                                  <button
                                    type="button"
                                    aria-haspopup="dialog"
                                    data-slot="button"
                                    [class]="outlineButton"
                                    (click)="openRename(player, $event.currentTarget)"
                                  >
                                    <ng-icon
                                      name="lucidePencil"
                                      data-icon="inline-start"
                                      aria-hidden="true"
                                    />Rename<span class="sr-only"> {{ player.name }}</span>
                                  </button>
                                }
                                @if (player.viewerCanRemove) {
                                  <button
                                    type="button"
                                    aria-haspopup="dialog"
                                    data-slot="button"
                                    [attr.data-roster-entry-id]="player.rosterEntryId"
                                    [class]="destructiveButton"
                                    (click)="openRemove(player)"
                                  >
                                    <ng-icon
                                      name="lucideUserMinus"
                                      data-icon="inline-start"
                                      aria-hidden="true"
                                    />Remove<span class="sr-only">
                                      {{ player.name }} from {{ team.name }}</span
                                    >
                                  </button>
                                }
                              </div>
                            }
                          </li>
                        }
                      </ul>
                    </section>
                    @if (mayInvite()) {
                      <app-team-pending-invites
                        [rows]="pending.value()?.rows"
                        [total]="pending.value()?.total"
                        [failed]="pending.error() !== undefined"
                        [offline]="pendingOffline()"
                      />
                    }
                  </div>
                  <div class="flex flex-col gap-4 md:gap-6">
                    @if (fullPanel(); as full) {
                      <section
                        #fullSection
                        [id]="full.id"
                        aria-labelledby="team-full-heading"
                        hlmCard
                        size="bare"
                        class="${PANEL}"
                        data-testid="team-full"
                      >
                        <div
                          class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
                        >
                          <h2
                            #fullHeading
                            id="team-full-heading"
                            tabindex="-1"
                            class="rounded-sm font-semibold"
                          >
                            {{ full.heading }}
                          </h2>
                        </div>
                        <div class="flex flex-col items-center px-6 py-10 text-center">
                          <span
                            class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                            ><ng-icon name="lucideUsers" class="text-xl" aria-hidden="true"
                          /></span>
                          <p class="mt-4 font-medium">The team is full</p>
                          <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                            {{ full.text }}
                          </p>
                        </div>
                      </section>
                    }
                    <app-season-teams-panel
                      [rows]="seasonTeams.value()?.rows"
                      [total]="seasonTeams.value()?.total"
                      [failed]="seasonTeams.error() !== undefined"
                      [offline]="seasonTeamsOffline()"
                      [currentTeamId]="teamId()"
                      [scope]="team.tournament ? 'tournament' : 'season'"
                    />
                  </div>
                </div>
              </div>
              @if (mayInvite() && teamIdOf(); as id) {
                <app-form-panel
                  #invitePanel
                  panelId="invite-form"
                  heading="Invite players"
                  [busy]="inviteForm()?.saving() ?? false"
                  (closed)="inviteClosed()"
                >
                  <ng-template>
                    <app-team-invite-panel [teamId]="id" (done)="invitePanel.close()" />
                  </ng-template>
                </app-form-panel>
              }
              @if (team.viewerOnTeam && !team.archived && teamIdOf(); as id) {
                <app-form-panel
                  #minorPanel
                  panelId="add-minor-form"
                  heading="Add a minor"
                  [busy]="addMinorForm()?.submitting() ?? false"
                  (closed)="minorClosed()"
                >
                  <ng-template>
                    <app-add-minor-panel
                      [teamId]="id"
                      [organizationName]="team.organization.name"
                      [program]="team.tournament ? 'tournament' : 'season'"
                      [hasPlayerPrice]="team.hasPlayerPrice === true"
                      [payments]="playerPayments.value()"
                      [paymentsFailed]="playerPayments.error() !== undefined"
                      [paymentsOffline]="playerPaymentsOffline()"
                      (added)="minorAdded($event)"
                    />
                  </ng-template>
                </app-form-panel>
              }
              <app-form-panel
                #renamePanel
                panelId="rename-minor"
                [heading]="'Rename ' + (renaming()?.name ?? '')"
                [busy]="renameForm()?.saving() ?? false"
                (closed)="renameClosed()"
              >
                <ng-template>
                  @if (renaming(); as player) {
                    <app-rename-minor-form
                      [rosterEntryId]="player.rosterEntryId"
                      [currentName]="player.name"
                      (done)="renameDone($event)"
                    />
                  }
                </ng-template>
              </app-form-panel>
              @if (keepRemoveDialog()) {
                <app-remove-player-dialog
                  [teamName]="team.name"
                  (dismissed)="removeDismissed($event)"
                />
              }
              @if (team.hasPlayerPrice && team.viewerCanManage) {
                <app-mark-offline-dialog
                  [organizationSlug]="team.organization.slug"
                  [program]="team.tournament ? 'tournament' : 'season'"
                  (dismissed)="markOfflineDismissed($event)"
                />
              }
            }
          }
        }
      }
    </app-shell>
  `,
})
export class TeamPage {
  private readonly auth = inject(AuthService);
  private readonly pageTitle = inject(PageTitle);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly skeletonRows = [0, 1, 2];
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly destructiveButton = DESTRUCTIVE_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly backLink = BACK_LINK;
  protected readonly contextLink = CONTEXT_LINK;
  protected readonly initials = initialsOf;

  protected readonly teamId = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('teamId') ?? '')),
    { requireSync: true },
  );
  protected readonly path = computed(() => teamPath(this.teamId()));

  // Asked only once Convex has accepted the token, so the first answer is the caller's own.
  private readonly query = injectQuery(api.teams.getForMember, () =>
    this.auth.convexAuthenticated() ? { teamId: this.teamId() } : skipToken,
  );

  // The invites and season teams are sections of a ready page, so they never replace it.
  protected readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() => [this.query]);

  protected readonly state = computed<TeamState>(() => {
    const error = this.query.error();
    if (error) return isForbidden(error) ? 'forbidden' : 'error';
    const value = this.query.value();
    if (value === undefined) return 'loading';
    return value === null ? 'not-found' : 'ready';
  });

  protected readonly forbiddenTournamentTeam = computed(() =>
    isForbiddenTournamentTeam(this.query.error()),
  );

  protected readonly team = computed(() =>
    this.state() === 'ready' ? (this.query.value() ?? null) : null,
  );

  protected readonly mayInvite = computed(() => {
    const team = this.team();
    return team !== null && team.viewerCanManage && !team.archived;
  });

  /** The id Convex accepted, so the invite calls never send one it would refuse. */
  protected readonly teamIdOf = computed(() =>
    this.team() ? (this.teamId() as Id<'teams'>) : null,
  );

  // Only for the captain and organizers: other members never see the addresses.
  protected readonly pending = injectQuery(api.teamInvites.listPending, () => {
    const id = this.teamIdOf();
    return id && this.mayInvite() ? { teamId: id } : skipToken;
  });

  protected readonly seasonTeams = injectQuery(api.teams.listForSeasonMember, () => {
    const id = this.teamIdOf();
    return id ? { teamId: id } : skipToken;
  });

  // Asked only where the team has a player price and the viewer may read it: anyone else is refused.
  protected readonly playerPayments = injectQuery(api.payments.playerPayments, () => {
    const id = this.teamIdOf();
    return id && this.team()?.hasPlayerPrice ? { teamId: id } : skipToken;
  });

  // Listed only while each query is asked, so a skipped one never turns its section into a line.
  protected readonly pendingOffline = injectOfflineWithoutAnswer(() =>
    this.teamIdOf() && this.mayInvite() ? [this.pending] : [],
  );
  protected readonly playerPaymentsOffline = injectOfflineWithoutAnswer(() =>
    this.teamIdOf() && this.team()?.hasPlayerPrice ? [this.playerPayments] : [],
  );
  protected readonly seasonTeamsOffline = injectOfflineWithoutAnswer(() =>
    this.teamIdOf() ? [this.seasonTeams] : [],
  );

  private readonly inactiveEntries = computed(() => new Set(this.team()?.inactiveEntryIds));

  protected readonly firstOwnEntryInactive = computed(() => {
    const team = this.team();
    const own = team?.roster.find((player) => player.isViewer);
    if (own) return this.isInactive(own.rosterEntryId);
    // Everyone else gets only their minors' entries in the list.
    return !team?.viewerCanManage && this.inactiveEntries().size > 0;
  });

  /** Someone who manages the team with no entry on it reads the states on the roster, and here only why they are missing. */
  protected readonly showsPlayerPrice = computed(() => {
    const team = this.team();
    if (!team?.hasPlayerPrice) return false;
    const noAnswer = this.playerPayments.error() !== undefined || this.playerPaymentsOffline();
    return team.viewerOnTeam || noAnswer;
  });

  /** A minor added here whose Checkout did not open. */
  protected readonly notOpenedEntry = linkedSignal<string, Id<'rosterEntries'> | null>({
    source: this.teamId,
    computation: () => null,
  });

  private readonly priceRows = computed(
    () => new Map(this.playerPayments.value()?.rows?.map((row) => [row.rosterEntryId, row])),
  );

  protected readonly viewerNote = computed(() => {
    const team = this.team();
    if (!team) return null;
    if (team.roster.some((player) => player.isViewer)) {
      const captain = team.roster.find((player) => player.isCaptain);
      return {
        icon: 'lucideUsers',
        text: captain
          ? `You’re on this team. ${captain.name} is the captain.`
          : 'You’re on this team.',
      };
    }
    if (team.viewerOnTeam) {
      return { icon: 'lucideUsers', text: 'You’re the guardian of a minor on this team.' };
    }
    if (team.viewerTeamName === null) return null;
    return {
      icon: 'lucideEye',
      text: `You’re on ${team.viewerTeamName}. Teams in a ${team.tournament ? 'tournament' : 'season'} see each other’s rosters, so everyone who plays is listed.`,
    };
  });

  protected readonly pendingCount = computed(() => {
    const total = this.pending.value()?.total;
    if (total === undefined) return null;
    return `${total} pending ${total === 1 ? 'invite' : 'invites'}`;
  });

  private readonly arrivedRegistered =
    (inject(Router).currentNavigation()?.extras.state as TeamPageNavigationState | undefined)
      ?.registered === true;

  protected readonly registered = linkedSignal<string, boolean>({
    source: this.teamId,
    computation: (_teamId, previous) => (previous ? false : this.arrivedRegistered),
  });

  protected readonly registeredTitle = computed(() => {
    const team = this.team();
    return team
      ? `${team.name} is registered for ${team.tournament?.name ?? this.seasonName()}.`
      : '';
  });
  protected readonly registeredDescription =
    'Invite your players next. Each invite link is shown once.';
  protected readonly captainLine = 'You’re the captain. You invite players and manage the roster.';
  protected readonly organizerLine = computed(() => {
    const organized =
      this.team()?.tournament?.name ?? `${this.seasonName()} · ${this.leagueName()}`;
    return `You’re an organizer of ${organized}, so you can manage this team’s roster.`;
  });
  protected readonly archivedContext = computed(
    () => this.team()?.tournament?.name ?? `${this.seasonName()} · ${this.leagueName()}`,
  );
  protected readonly archivedLine = computed(
    () =>
      `The ${this.team()?.tournament ? 'tournament' : 'league'} is archived, so its page isn’t public and nobody can join the team.`,
  );
  protected readonly seasonName = computed(() => this.team()?.season?.name ?? '');
  protected readonly leagueName = computed(() => this.team()?.league?.name ?? '');

  protected readonly count = computed(() => {
    const team = this.team();
    return rosterCount(team?.rosterCount ?? 0, team?.minimumRosterSize ?? 0, team?.maxRosterSize);
  });

  protected readonly addMinorForm = viewChild(AddMinorPanel);
  protected readonly inviteForm = viewChild(TeamInvitePanel);
  protected readonly renameForm = viewChild(RenameMinorForm);

  /** One note replaces the invite form and Add a minor, because minors take places too. It waits for a press on Add a minor, which can take the last place and still has its Checkout to open. */
  protected readonly fullPanel = computed(() => {
    const team = this.team();
    if (this.addMinorForm()?.submitting()) return null;
    if (
      !team ||
      team.archived ||
      !this.count().full ||
      !(team.viewerCanManage || team.viewerOnTeam)
    )
      return null;
    const players = `${team.name} has ${team.rosterCount} players, this season’s maximum.`;
    return team.viewerCanManage
      ? {
          id: 'invite',
          heading: 'Invite players',
          text: `${players} Remove a player to invite someone else or add a minor.`,
        }
      : {
          id: 'add-minor',
          heading: 'Add a minor',
          text: `${players} Ask the captain to remove a player first.`,
        };
  });

  protected readonly seasonSlugs = computed(() => {
    const team = this.team();
    return team?.league && team.season
      ? {
          orgSlug: team.organization.slug,
          leagueSlug: team.league.slug,
          seasonSlug: team.season.slug,
        }
      : null;
  });
  protected readonly seasonHref = computed(() => {
    const slugs = this.seasonSlugs();
    return slugs ? publicSeasonPath(slugs.orgSlug, slugs.leagueSlug, slugs.seasonSlug) : '/';
  });
  protected readonly leagueHref = computed(() => {
    const team = this.team();
    return team?.league ? publicLeaguePath(team.organization.slug, team.league.slug) : '/';
  });
  protected readonly tournamentHref = computed(() => {
    const team = this.team();
    return team?.tournament
      ? publicProgramPath('tournament', team.organization.slug, team.tournament.slug)
      : '/';
  });
  protected readonly organizationHref = computed(() => {
    const team = this.team();
    return team ? organizationPath(team.organization.slug) : '/';
  });

  private readonly registeredStatus = viewChild<AdminAlert>('registeredStatus');
  private readonly invitePanel = viewChild<FormPanel>('invitePanel');
  private readonly minorPanel = viewChild<FormPanel>('minorPanel');
  private readonly renamePanel = viewChild<FormPanel>('renamePanel');
  private readonly inviteButton = viewChild<ElementRef<HTMLElement>>('inviteButton');
  private readonly minorStatus = viewChild<AdminAlert>('minorStatus');
  private minorOpener: HTMLElement | null = null;
  private renameOpener: HTMLElement | null = null;
  private inviteOpener: HTMLElement | null = null;
  private readonly rosterHeading = viewChild<ElementRef<HTMLElement>>('rosterHeading');
  private notOpenedOnClose: Id<'rosterEntries'> | null = null;
  private readonly fullSection = viewChild<ElementRef<HTMLElement>>('fullSection');
  private readonly fullHeading = viewChild<ElementRef<HTMLElement>>('fullHeading');
  private readonly inviteLanding = inject(TeamInviteLanding);
  private readonly paymentSection = viewChild(TeamPaymentSection);
  private readonly gamesPanel = viewChild(TeamGamesPanel);
  private readonly gamesLanding = inject(TeamGamesLanding);
  /** The payments sit above the games, and all of them above the full note on a narrow screen, so landing before they answer would leave the target moving. */
  private readonly paymentsSettled = computed(() => {
    const teamPaymentSettled =
      !this.team()?.hasTeamPayment || this.paymentSection()?.settled() === true;
    return teamPaymentSettled && this.playerPriceSettled();
  });
  private readonly gamesSettled = computed(
    () => !this.team()?.season || this.gamesPanel()?.settled() === true,
  );
  private readonly inviteLandingStep = computed<LandingStep>(() => {
    if (this.state() === 'loading') return 'wait';
    if (!this.mayInvite()) return 'nothing';
    if (this.fullPanel()?.id !== 'invite') return 'land';
    const answered = this.pending.value() !== undefined || this.pending.error() !== undefined;
    return answered && this.paymentsSettled() && this.gamesSettled() ? 'land' : 'wait';
  });
  private readonly gamesLandingStep = computed<LandingStep>(() => {
    if (this.state() === 'loading') return 'wait';
    if (!this.team()?.season) return 'nothing';
    return this.paymentsSettled() && this.gamesSettled() ? 'land' : 'wait';
  });
  private readonly playerPriceSection = viewChild(PlayerPriceSection);
  private readonly playerPriceSettled = computed(() => {
    if (!this.team()?.hasPlayerPrice) return true;
    if (this.showsPlayerPrice()) return this.playerPriceSection()?.settled() === true;
    return this.playerPayments.value() !== undefined;
  });
  private readonly statusFocused = signal(false);
  private readonly removeDialog = viewChild(RemovePlayerDialog);
  private readonly markOfflineDialog = viewChild(MarkOfflineDialog);
  private readonly rosterStatus = viewChild<AdminAlert>('rosterStatus');
  protected readonly rosterNotice = linkedSignal<string, RosterNotice | null>({
    source: this.teamId,
    computation: () => null,
  });
  protected readonly renaming = linkedSignal<
    string,
    Pick<TeamPlayer, 'rosterEntryId' | 'name'> | null
  >({ source: this.teamId, computation: () => null });
  protected readonly minorNotice = linkedSignal<string, string | null>({
    source: this.teamId,
    computation: () => null,
  });
  private readonly canRemoveAny = computed(
    () => this.team()?.roster.some((player) => player.viewerCanRemove) ?? false,
  );
  // The dialog reports the removal when it closes, which can follow the roster update that took the last Remove away.
  protected readonly keepRemoveDialog = linkedSignal<boolean, boolean>({
    source: this.canRemoveAny,
    computation: (removable, previous) => removable || (previous?.value ?? false),
  });

  constructor() {
    // The not-found and server-error views set their own title.
    effect(() => {
      const team = this.team();
      if (team) this.pageTitle.set([team.name]);
      else if (this.state() === 'forbidden') this.pageTitle.set(['No access']);
    });
    // The confirmation takes focus once, when it first shows with the team.
    effect(() => {
      const status = this.registeredStatus();
      if (!status || this.statusFocused()) return;
      this.statusFocused.set(true);
      status.focus();
    });
    effect(() =>
      this.landAt(this.inviteLanding, this.inviteLandingStep(), () =>
        this.showInvite(this.inviteButton()?.nativeElement),
      ),
    );
    effect(() =>
      this.landAt(this.gamesLanding, this.gamesLandingStep(), () => this.gamesPanel()?.jumpTo()),
    );
  }

  /** `null` where the row shows no state: the viewer may not read it, or there is no answer. */
  protected rowPriceState(rosterEntryId: Id<'rosterEntries'>): PlayerPriceState | 'loading' | null {
    const team = this.team();
    if (!team?.hasPlayerPrice || !team.viewerCanManage) return null;
    if (this.playerPayments.error() !== undefined || this.playerPaymentsOffline()) return null;
    if (this.playerPayments.value() === undefined) return 'loading';
    const row = this.priceRows().get(rosterEntryId);
    return row?.paidOffline ? 'paid_offline' : (row?.state ?? null);
  }

  /** The roster's answer decides, so the button is in the first render; a payment state that says the price is not due takes it away. */
  protected canMarkOffline(player: {
    rosterEntryId: Id<'rosterEntries'>;
    viewerCanMarkOffline?: true;
  }): boolean {
    if (!player.viewerCanMarkOffline) return false;
    return (
      this.playerPayments.value() === undefined ||
      this.priceRows().get(player.rosterEntryId)?.state === 'due'
    );
  }

  /** Refunds and disputes in words, beside a state; the server gives them to the organizers only. */
  protected rowAdjustments(rosterEntryId: Id<'rosterEntries'>): readonly string[] {
    return this.rowPriceState(rosterEntryId) === null
      ? []
      : (this.priceRows().get(rosterEntryId)?.adjustments ?? []);
  }

  protected isInactive(rosterEntryId: Id<'rosterEntries'>): boolean {
    return this.inactiveEntries().has(rosterEntryId);
  }

  protected startInvite(opener: HTMLElement): void {
    this.minorNotice.set(null);
    this.inviteOpener = opener;
    this.invitePanel()?.open(opener);
  }

  protected inviteClosed(): void {
    if (this.inviteOpener?.isConnected === false) this.focusWhatIsLeft();
  }

  protected startMinor(opener: HTMLElement): void {
    this.minorNotice.set(null);
    this.minorOpener = opener;
    this.minorPanel()?.open(opener);
  }

  protected minorAdded({
    minorName,
    notOpened,
  }: {
    minorName: string;
    notOpened: Id<'rosterEntries'> | null;
  }): void {
    this.notOpenedOnClose = notOpened;
    this.minorPanel()?.close({
      onClosed: () => this.minorNotice.set(`${minorName} was added to ${this.team()?.name}.`),
      returnFocus: notOpened === null,
    });
  }

  protected minorClosed(): void {
    // The price's alert takes focus, which scrolls to it only once the panel has released the page.
    if (this.notOpenedOnClose !== null) {
      this.notOpenedEntry.set(this.notOpenedOnClose);
      this.notOpenedOnClose = null;
      // The price shows no alert when the team has started to pay for everyone.
      this.focusAfterRender(() => {
        if (document.activeElement === document.body) this.minorStatus()?.focus();
      });
    } else if (this.minorOpener?.isConnected === false) {
      this.focusWhatIsLeft();
    }
  }

  /** The button that opened a panel can go while it is open, as when the team fills. */
  private focusWhatIsLeft(): void {
    this.focusAfterRender(() =>
      (
        this.minorStatus() ??
        this.fullHeading()?.nativeElement ??
        this.inviteButton()?.nativeElement ??
        this.rosterHeading()?.nativeElement
      )?.focus(),
    );
  }

  private focusAfterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }

  protected openRename(player: TeamPlayer, opener: EventTarget | null): void {
    this.rosterNotice.set(null);
    this.renaming.set(player);
    this.renameOpener = opener as HTMLElement;
    this.renamePanel()?.open(opener as HTMLElement);
  }

  /** The minor can be removed by the captain while the panel is open. */
  protected renameClosed(): void {
    if (this.renameOpener?.isConnected !== false) return;
    this.focusAfterRender(() => this.rosterHeading()?.nativeElement.focus());
  }

  protected renameDone({ renamed }: RenameMinorOutcome): void {
    this.renamePanel()?.close({
      onClosed: () => {
        if (renamed !== null) this.rosterNotice.set({ title: `Renamed to ${renamed}.` });
      },
    });
  }

  protected openRemove(player: TeamPlayer): void {
    this.rosterNotice.set(null);
    const { rosterEntryId, name, placement } = player;
    const { season, tournament } = this.team() ?? {};
    const paidPlace = this.isInactive(rosterEntryId)
      ? null
      : paidPlaceText(
          tournament ? { kind: 'tournament', ...tournament } : { kind: 'season', ...season },
          Date.now(),
        );
    this.removeDialog()?.open({
      rosterEntryId,
      name,
      paidPlace: placement?.takesPayment ? PAYMENT_LEAVES_TEXT : paidPlace,
      isPlacement: placement !== undefined,
    });
  }

  /** A removal focuses the status, because the row and its Remove are gone. */
  protected removeDismissed({
    rosterEntryId,
    name,
    removed,
    isPlacement,
  }: RemovePlayerOutcome): void {
    if (removed) {
      this.rosterNotice.set(removedText(name, this.team()?.name ?? '', isPlacement));
      afterNextRender(() => this.rosterStatus()?.focus(), { injector: this.injector });
      return;
    }
    afterNextRender(
      () => {
        const host: HTMLElement = this.host.nativeElement;
        const target =
          host.querySelector<HTMLElement>(`button[data-roster-entry-id="${rosterEntryId}"]`) ??
          host.querySelector<HTMLElement>('button[data-roster-entry-id]') ??
          host.querySelector<HTMLElement>('#roster-heading');
        target?.focus();
      },
      { injector: this.injector },
    );
  }

  protected openMarkOffline(player: { rosterEntryId: Id<'rosterEntries'>; name: string }): void {
    this.rosterNotice.set(null);
    const { rosterEntryId, name } = player;
    this.markOfflineDialog()?.open({ kind: 'player', rosterEntryId, name });
  }

  /** A mark focuses the status, because the row's button is gone; a cancel returns focus to the button, or to the heading when the player has paid or left since. */
  protected markOfflineDismissed({ target, feeCents }: MarkOfflineOutcome): void {
    if (feeCents !== null) {
      this.rosterNotice.set(markedOfflineText(target.name, feeCents));
      afterNextRender(() => this.rosterStatus()?.focus(), { injector: this.injector });
      return;
    }
    if (target.kind !== 'player') return;
    afterNextRender(
      () => {
        const host: HTMLElement = this.host.nativeElement;
        const button = host.querySelector<HTMLElement>(
          `button[data-mark-offline-entry-id="${target.rosterEntryId}"]`,
        );
        (button ?? host.querySelector<HTMLElement>('#roster-heading'))?.focus();
      },
      { injector: this.injector },
    );
  }

  protected jumpToPanel(event: MouseEvent): void {
    const pressed = event.currentTarget as HTMLElement;
    if (isPlainClick(event) && this.showInvite(pressed)) event.preventDefault();
  }

  private landAt(landing: FragmentLanding, step: LandingStep, show: () => void): void {
    if (!landing.pending() || step === 'wait') return;
    if (step === 'nothing') return landing.settle();
    afterNextRender(
      () => {
        if (!landing.pending()) return;
        show();
        landing.settle();
      },
      { injector: this.injector },
    );
  }

  private showInvite(opener: HTMLElement | undefined): boolean {
    const panel = this.invitePanel();
    if (panel && opener && this.fullPanel()?.id !== 'invite') {
      this.startInvite(opener);
      return true;
    }
    const note = this.fullSection()?.nativeElement;
    if (!note || this.fullPanel()?.id !== 'invite') return false;
    note.scrollIntoView();
    this.fullHeading()?.nativeElement.focus({ preventScroll: true });
    return true;
  }
}
