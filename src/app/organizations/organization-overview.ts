import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowDown,
  lucideCalendarDays,
  lucideChevronRight,
  lucideCircleDollarSign,
  lucideMapPin,
  lucidePencil,
  lucideSearch,
  lucideTrophy,
  lucideUsers,
} from '@ng-icons/lucide';
import { FollowLink } from '../shell/follow-link';
import { SavedCopyNote } from '../offline/saved-copy-note';
import { OrganizationMark } from './organization-mark';
import { seasonDates } from './league/season-dates';
import { LIST_PAGE_SIZE } from '../core/list-page';
import {
  listPagesQuery,
  organizationPath,
  pageQueryFor,
  sportViewPath,
  type PagedList,
  type PublicCampRows,
  type PublicLeagueRows,
  type PublicOpenCampRows,
  type PublicOpenSeasonRows,
  type PublicOpenTournamentRows,
  type PublicTournamentRows,
  type PublicTrainingRows,
  type PublicLocationRows,
  type PublicOrganizationHeader,
  type PublicSport,
} from './organization-path';
import { UNSEEN_OPEN_SEASON_COUNT } from './open-seasons-seen';
import { leadingKind, openIntro, registerForText, type OpenCardKind } from './open-registration';
import { campAgesLabel } from '../../../convex/lib/campInput';
import { coachesText } from '../../../convex/lib/coachInput';
import { campStatus, shownCampSession, upcomingCamps } from './camp-status';
import { campOfferDates, campOfferPrice, openCampOffers } from './open-camp-offers';
import { pagingWithoutDropped, type ListPaging } from './list-paging';
import { trainingAgesLabel } from '../../../convex/lib/trainingInput';
import { trainingPatternText } from '../../../convex/lib/trainingPattern';
import { publicProgramNames } from './public-program/public-program-names';
import { publicProgramPath } from './public-program/public-program-path';
import { trainingStatusLine, upcomingTrainings } from './training-status';
import { OpenSeasonsSkeleton, OrganizationRowsSkeleton } from './organization-skeleton';
import { ROW_STATUS_CLASSES } from './row-status-classes';
import { PageControl } from './page-control';
import { LeagueFilters } from './league-filters';
import { filterPills, type FilterGroup, type LeagueFacet } from './division-filters';
import { noMatchSentence, removalSuggestions } from './no-match-suggestions';
import type { SportCounts } from '../../../convex/lib/sports';
import {
  NO_DIVISION_FILTERS,
  hasDivisionFilters,
  type DivisionFilters,
} from '../../../convex/lib/leagueFilters';
import { HlmBadge } from '../ui/badge';
import { HlmCard } from '../ui/card';
import {
  BUTTON_BASE,
  BUTTON_SIZE_LARGE,
  OUTLINE_BUTTON,
  OUTLINE_BUTTON_LARGE,
  PRIMARY_BUTTON,
  PRIMARY_BUTTON_LARGE,
} from '../ui/button/button-classes';
import { HlmSkeleton } from '../ui/skeleton';
import { publicLeaguePath, publicSeasonPath } from './public-league/public-league-path';
import { publicPageNames } from './public-league/public-page-names';
import { teamPriceLine } from './program-price-lines';
import { closesText, compare, FULL_BADGE_TEXT, leagueSeasonStatus } from './season-status';
import { SportChips } from './sport-chips';
import { sportsCommaList, sportsInSentence } from './sport-list';
import { tournamentStatus, upcomingTournaments } from './tournament-status';

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** A page left with no row after a date change still shows its section, for the way back to the pages before it. */
function sectionShown(rowCount: number, paging: ListPaging | undefined): boolean {
  return rowCount > 0 || ((paging?.page ?? 1) > 1 && (paging?.total ?? 0) > LIST_PAGE_SIZE);
}

function closesLabel(full: boolean, single: boolean): string {
  const closes = single ? 'closes' : 'first closes';
  return full ? `Waitlist open · ${closes}` : `${closes.charAt(0).toUpperCase()}${closes.slice(1)}`;
}

function placesLeftText(placesLeft: number): string {
  if (placesLeft === 0) return 'no places left';
  return `${placesLeft} ${placesLeft === 1 ? 'place' : 'places'} left`;
}

function rowId(
  list: 'league' | 'location' | 'tournament' | 'camp' | 'training',
  paging: ListPaging | undefined,
  i: number,
): string {
  const rowsBefore = ((paging?.page ?? 1) - 1) * LIST_PAGE_SIZE;
  return `${list}-${rowsBefore + i + 1}`;
}

@Component({
  selector: 'app-organization-overview',
  imports: [
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    LeagueFilters,
    NgIcon,
    OpenSeasonsSkeleton,
    OrganizationMark,
    OrganizationRowsSkeleton,
    PageControl,
    RouterLink,
    SavedCopyNote,
    SportChips,
  ],
  providers: [
    provideIcons({
      lucideArrowDown,
      lucideCalendarDays,
      lucideChevronRight,
      lucideCircleDollarSign,
      lucideMapPin,
      lucidePencil,
      lucideSearch,
      lucideTrophy,
      lucideUsers,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div class="mx-auto w-full max-w-6xl px-4 pt-6 pb-5 md:px-8 md:pt-10 md:pb-6">
      <div class="flex flex-col gap-5 md:flex-row md:items-center md:justify-between md:gap-8">
        <div class="min-w-0 flex-1">
          <div class="flex items-start gap-3 md:items-center md:gap-4">
            <app-organization-mark [name]="page().name" [logoUrl]="page().logoUrl" />
            <h1 class="min-w-0 text-2xl font-semibold tracking-tight text-balance md:text-4xl">
              {{ page().name }}
            </h1>
          </div>
          <p class="mt-2 text-muted-foreground md:mt-3">{{ summary() }}</p>
          @if (savedAt(); as savedAt) {
            <app-saved-copy-note [savedAt]="savedAt" />
          }
        </div>
        <div
          data-hero-actions
          class="flex min-h-11 flex-wrap items-center gap-2 md:shrink-0 md:gap-3"
        >
          @if (canManage()) {
            <a [routerLink]="manageHref()" data-slot="button" [class]="manageButton"
              ><ng-icon name="lucidePencil" data-icon="inline-start" aria-hidden="true" />Manage</a
            >
          }
          @if (registrationOpenShown()) {
            @if (openCards() === undefined) {
              @if (expectedOpenSeasons() > 0) {
                <span hlmSkeleton aria-hidden="true" [class]="registerPlaceholder"
                  ><span class="invisible">{{ placeholderText() }}</span
                  ><ng-icon
                    name="lucideArrowDown"
                    data-icon="inline-end"
                    class="invisible"
                    aria-hidden="true"
                /></span>
              }
            } @else if (openCards()?.length) {
              <a
                [href]="openHref()"
                data-slot="button"
                (click)="followLink.clicked($event)"
                [class]="registerButtonLarge"
                >{{ heroRegisterText()
                }}<ng-icon name="lucideArrowDown" data-icon="inline-end" aria-hidden="true"
              /></a>
            }
          }
        </div>
      </div>
    </div>
    <app-sport-chips
      [slug]="page().slug"
      [sports]="page().sports"
      [allSportsLeagueCount]="page().leagueCount"
      [currentSegment]="sport()?.segment"
    />
    @if (!isEmpty()) {
      <app-league-filters
        [path]="pagePath()"
        [sportView]="sport() !== undefined"
        [filters]="filters()"
        [groups]="filterGroups()"
        [locationsPage]="locationPaging()?.page ?? 1"
        [total]="leagueTotal()"
        [matching]="matchingCount()"
        [facets]="facets()"
        [sportLeagueCounts]="sportLeagueCounts()"
        [sport]="sport()?.key"
      />
    }
    @if (isEmpty()) {
      <div class="border-t border-border">
        <div class="mx-auto w-full max-w-6xl px-4 py-12 md:px-8 md:py-20">
          <div class="mx-auto flex max-w-md flex-col items-center text-center">
            <span
              class="flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground"
              ><ng-icon name="lucideTrophy" class="text-2xl" aria-hidden="true"
            /></span>
            <h2 class="mt-5 text-xl font-semibold tracking-tight">No leagues yet</h2>
            <p class="mt-2 text-balance text-muted-foreground">
              Leagues this organization runs will be listed here, with their seasons and how to
              register.
            </p>
            <a routerLink="/programs" data-slot="button" [class]="findButton" class="mt-6">
              <ng-icon name="lucideSearch" data-icon="inline-start" aria-hidden="true" />
              Find another program
            </a>
          </div>
        </div>
      </div>
    }
    @if (
      !isEmpty() ||
      locationsLoading() ||
      locationRows().length ||
      tournamentsShown() ||
      campsShown() ||
      trainingShown()
    ) {
      <div class="mx-auto w-full max-w-6xl px-4 md:px-8">
        @if (registrationOpenShown()) {
          <section
            id="registration-open"
            aria-labelledby="registration-open-heading"
            class="pt-8 md:pt-10"
          >
            <h2
              id="registration-open-heading"
              class="text-xl font-semibold tracking-tight md:text-2xl"
            >
              Registration open
            </h2>
            @if (openCards(); as cards) {
              @if (cards.length) {
                <p class="mt-1 text-sm text-muted-foreground">{{ openIntro() }}</p>
                <ul role="list" class="mt-5 grid gap-4 md:mt-6 md:grid-cols-2 lg:grid-cols-3">
                  @for (card of cards; track card.key) {
                    <li hlmCard size="bare" class="flex flex-col p-5">
                      <p class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                        <span hlmBadge variant="secondary" size="fit">{{ card.sportName }}</span>
                        @if (card.full) {
                          <span hlmBadge variant="outline" size="fit">{{ fullBadgeText }}</span>
                        }
                      </p>
                      <h3 class="mt-3 text-lg font-semibold tracking-tight">
                        <a
                          [routerLink]="card.href"
                          [state]="card.names"
                          class="rounded-md hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                          >{{ card.title }}</a
                        >
                      </h3>
                      <p class="text-sm text-muted-foreground">{{ card.subtitle }}</p>
                      <ul role="list" class="mt-4 space-y-2 text-sm">
                        <li class="flex items-start gap-2.5">
                          <ng-icon
                            name="lucideCalendarDays"
                            class="mt-0.5 shrink-0 text-base text-muted-foreground"
                            aria-hidden="true"
                          />{{ card.dates }}
                        </li>
                        <li class="flex items-start gap-2.5">
                          <ng-icon
                            name="lucideUsers"
                            class="mt-0.5 shrink-0 text-base text-muted-foreground"
                            aria-hidden="true"
                          />{{ card.teams }}
                        </li>
                        @if (card.price) {
                          <li class="flex items-start gap-2.5">
                            <ng-icon
                              name="lucideCircleDollarSign"
                              class="mt-0.5 shrink-0 text-base text-muted-foreground"
                              aria-hidden="true"
                            />{{ card.price }}
                          </li>
                        }
                        @if (card.where) {
                          <li class="flex items-start gap-2.5">
                            <ng-icon
                              name="lucideMapPin"
                              class="mt-0.5 shrink-0 text-base text-muted-foreground"
                              aria-hidden="true"
                            />{{ card.where }}
                          </li>
                        }
                      </ul>
                      <div class="mt-auto pt-5">
                        <div
                          class="flex items-center justify-between gap-3 border-t border-border pt-4"
                        >
                          <p class="text-sm text-muted-foreground">
                            {{ card.closesLabel }}
                            <span class="font-medium text-foreground">{{ card.closes }}</span>
                          </p>
                          <a
                            [routerLink]="card.href"
                            [state]="card.names"
                            [fragment]="card.fragment"
                            data-slot="button"
                            [class]="registerButton"
                            >Register<span class="sr-only"> {{ card.registerFor }}</span></a
                          >
                        </div>
                      </div>
                    </li>
                  }
                </ul>
              } @else {
                <p class="mt-1 text-sm text-muted-foreground">{{ noOpenText() }}</p>
              }
            } @else {
              <p role="status" class="sr-only">Loading the open seasons.</p>
              <app-open-seasons-skeleton
                [count]="expectedOpenSeasons()"
                [noOpenText]="noOpenText()"
              />
            }
          </section>
        }
        <div class="pb-10 md:pb-14">
          @if (!isEmpty()) {
            <section id="leagues" aria-labelledby="leagues-heading" class="pt-10 md:pt-12">
              <h2
                #heading
                id="leagues-heading"
                tabindex="-1"
                class="text-xl font-semibold tracking-tight focus:outline-none md:text-2xl"
              >
                {{ leaguesHeading() }}
              </h2>
              @if (leaguesLoading()) {
                <p role="status" class="sr-only">Loading the leagues.</p>
                <app-organization-rows-skeleton kind="league" class="mt-4 block" />
              } @else if (noMatches()) {
                <div
                  class="mt-4 flex max-w-md flex-col items-start rounded-xl border border-dashed border-border p-6"
                >
                  <p class="font-medium">No leagues match these filters</p>
                  <p class="mt-1 text-sm text-muted-foreground">
                    {{ noMatchSentence() }} Remove a filter to see more.
                  </p>
                  @if (removals(); as removals) {
                    @if (removals.length) {
                      <ul role="list" class="mt-4 flex flex-wrap gap-2">
                        @for (removal of removals; track removal.label) {
                          <li class="max-w-full">
                            <a
                              [routerLink]="pagePath()"
                              [queryParams]="removal.query"
                              data-slot="button"
                              [class]="removeButton"
                              (click)="filterBar()?.focusCountNext($event)"
                              >Remove {{ removal.label }}
                              <span class="whitespace-nowrap text-muted-foreground">{{
                                removal.text
                              }}</span></a
                            >
                          </li>
                        }
                      </ul>
                    }
                  } @else {
                    <div data-suggestions-skeleton class="mt-4 flex flex-wrap gap-2">
                      <p role="status" class="sr-only">Loading the suggestions.</p>
                      @for (pill of activeValues(); track pill) {
                        <span
                          hlmSkeleton
                          aria-hidden="true"
                          class="block h-9 w-44 rounded-lg pointer-coarse:h-11"
                        ></span>
                      }
                    </div>
                  }
                  <a
                    [routerLink]="pagePath()"
                    [queryParams]="filterBar()?.clearQuery()"
                    data-slot="button"
                    [class]="clearButton"
                    class="mt-4"
                    (click)="filterBar()?.focusCountNext($event)"
                    >Clear all</a
                  >
                </div>
              } @else {
                <div hlmCard size="bare" class="mt-4">
                  <ul
                    role="list"
                    class="divide-y divide-border"
                    [attr.aria-busy]="leaguesBusy() ? 'true' : null"
                  >
                    @for (league of leagueRows(); track league.id) {
                      <li [id]="league.id" class="group relative">
                        <div class="flex min-h-18 items-center gap-4 px-4 py-4 md:px-5">
                          <div
                            class="min-w-0 flex-1 md:flex md:items-center md:justify-between md:gap-6"
                          >
                            <div class="min-w-0">
                              <h3 class="font-medium">
                                <a
                                  [routerLink]="league.href"
                                  [state]="league.names"
                                  class="rounded-md group-hover:underline focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-ring"
                                  >{{ league.name }}</a
                                >
                              </h3>
                              @if (league.divisionLabel) {
                                <p class="mt-0.5 text-sm">{{ league.divisionLabel }}</p>
                              }
                              <p class="mt-0.5 text-sm text-muted-foreground">{{ league.where }}</p>
                            </div>
                            @if (league.status; as status) {
                              <p data-row-status [class]="statusClass">
                                @if (status.badge && status.badgeVariant; as variant) {
                                  <span hlmBadge size="fit" [variant]="variant">{{
                                    status.badge
                                  }}</span>
                                }
                                <span class="text-xs text-muted-foreground">{{ status.text }}</span>
                                @if (league.register; as register) {
                                  <a
                                    [routerLink]="register.href"
                                    [state]="register.names"
                                    fragment="registration"
                                    class="relative z-10 rounded-md text-xs font-medium text-primary underline underline-offset-4 pointer-fine:-my-1 pointer-fine:py-1 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                                    >Register<span class="sr-only">
                                      for {{ league.name }}, {{ register.seasonName }}</span
                                    ></a
                                  >
                                }
                              </p>
                            }
                          </div>
                          <ng-icon
                            name="lucideChevronRight"
                            class="shrink-0 text-lg text-muted-foreground"
                            aria-hidden="true"
                          />
                        </div>
                      </li>
                    }
                  </ul>
                  @if (leaguePaging(); as paging) {
                    <app-page-control
                      label="Leagues pages"
                      noun="leagues"
                      [page]="paging.page"
                      [pageCount]="paging.pageCount"
                      [total]="paging.total"
                      [path]="pagePath()"
                      fragment="leagues"
                      [queryFor]="leagueQueryFor()"
                      (pageActivated)="pageRequested.leagues = true"
                    />
                  }
                </div>
              }
            </section>
          }
          @if (tournamentsShown()) {
            <section id="tournaments" aria-labelledby="tournaments-heading" class="pt-10 md:pt-12">
              <h2
                #tournamentsHeading
                id="tournaments-heading"
                tabindex="-1"
                class="text-xl font-semibold tracking-tight focus:outline-none md:text-2xl"
              >
                {{ tournamentsHeadingText() }}
              </h2>
              <div hlmCard size="bare" class="mt-4">
                <ul
                  role="list"
                  class="divide-y divide-border"
                  [attr.aria-busy]="tournamentsBusy() ? 'true' : null"
                >
                  @for (tournament of tournamentRows(); track tournament.id) {
                    <li [id]="tournament.id" class="group relative">
                      <div class="flex min-h-18 items-center gap-4 px-4 py-4 md:px-5">
                        <div
                          class="min-w-0 flex-1 md:flex md:items-center md:justify-between md:gap-6"
                        >
                          <div class="min-w-0">
                            <h3 class="font-medium">
                              <a
                                [routerLink]="tournament.href"
                                [state]="tournament.names"
                                class="rounded-md group-hover:underline focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-ring"
                                >{{ tournament.name }}</a
                              >
                            </h3>
                            <p class="mt-0.5 text-sm">{{ tournament.divisionLabel }}</p>
                            <p class="mt-0.5 text-sm text-muted-foreground">
                              {{ tournament.where }}
                            </p>
                          </div>
                          <p data-row-status [class]="statusClass">
                            <span hlmBadge size="fit" [variant]="tournament.status.badgeVariant">{{
                              tournament.status.badge
                            }}</span>
                            <span class="text-xs text-muted-foreground">{{
                              tournament.status.text
                            }}</span>
                            @if (tournament.status.registrationOpen) {
                              <a
                                [routerLink]="tournament.href"
                                [state]="tournament.names"
                                fragment="registration"
                                class="relative z-10 rounded-md text-xs font-medium text-primary underline underline-offset-4 pointer-fine:-my-1 pointer-fine:py-1 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                                >Register<span class="sr-only"> for {{ tournament.name }}</span></a
                              >
                            }
                          </p>
                        </div>
                        <ng-icon
                          name="lucideChevronRight"
                          class="shrink-0 text-lg text-muted-foreground"
                          aria-hidden="true"
                        />
                      </div>
                    </li>
                  }
                </ul>
                @if (shownTournamentPaging(); as paging) {
                  <app-page-control
                    label="Tournaments pages"
                    noun="tournaments"
                    [page]="paging.page"
                    [pageCount]="paging.pageCount"
                    [total]="paging.total"
                    [shown]="tournamentRows().length"
                    [path]="pagePath()"
                    fragment="tournaments"
                    [queryFor]="tournamentQueryFor()"
                    (pageActivated)="pageRequested.tournaments = true"
                  />
                }
              </div>
            </section>
          }
          @if (campsShown()) {
            <section id="camps" aria-labelledby="camps-heading" class="pt-10 md:pt-12">
              <h2
                #campsHeading
                id="camps-heading"
                tabindex="-1"
                class="text-xl font-semibold tracking-tight focus:outline-none md:text-2xl"
              >
                {{ campsHeadingText() }}
              </h2>
              <div hlmCard size="bare" class="mt-4">
                <ul
                  role="list"
                  class="divide-y divide-border"
                  [attr.aria-busy]="campsBusy() ? 'true' : null"
                >
                  @for (camp of campRows(); track camp.id) {
                    <li [id]="camp.id" class="group relative">
                      <div class="flex min-h-18 items-center gap-4 px-4 py-4 md:px-5">
                        <div
                          class="min-w-0 flex-1 md:flex md:items-center md:justify-between md:gap-6"
                        >
                          <div class="min-w-0">
                            <h3 class="font-medium">
                              <a
                                [routerLink]="camp.href"
                                [state]="camp.names"
                                class="rounded-md group-hover:underline focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-ring"
                                >{{ camp.name }}</a
                              >
                            </h3>
                            <p class="mt-0.5 text-sm">{{ camp.ages }}</p>
                            @if (camp.coaches; as coaches) {
                              <p
                                data-slot="coach"
                                class="mt-0.5 text-sm text-muted-foreground wrap-anywhere"
                              >
                                {{ coaches }}
                              </p>
                            }
                            <p class="mt-0.5 text-sm text-muted-foreground">{{ camp.where }}</p>
                          </div>
                          <p data-row-status [class]="statusClass">
                            <span hlmBadge size="fit" [variant]="camp.status.badgeVariant">{{
                              camp.status.badge
                            }}</span>
                            <span class="text-xs text-muted-foreground">{{
                              camp.status.text
                            }}</span>
                            @if (camp.status.registrationOpen) {
                              <a
                                [routerLink]="camp.href"
                                [state]="camp.names"
                                fragment="sessions"
                                class="relative z-10 rounded-md text-xs font-medium text-primary underline underline-offset-4 pointer-fine:-my-1 pointer-fine:py-1 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                                >Register<span class="sr-only"> for {{ camp.name }}</span></a
                              >
                            }
                          </p>
                        </div>
                        <ng-icon
                          name="lucideChevronRight"
                          class="shrink-0 text-lg text-muted-foreground"
                          aria-hidden="true"
                        />
                      </div>
                    </li>
                  }
                </ul>
                @if (shownCampPaging(); as paging) {
                  <app-page-control
                    label="Camps pages"
                    noun="camps"
                    [page]="paging.page"
                    [pageCount]="paging.pageCount"
                    [total]="paging.total"
                    [shown]="campRows().length"
                    [path]="pagePath()"
                    fragment="camps"
                    [queryFor]="campQueryFor()"
                    (pageActivated)="pageRequested.camps = true"
                  />
                }
              </div>
            </section>
          }
          @if (trainingShown()) {
            <section id="training" aria-labelledby="training-heading" class="pt-10 md:pt-12">
              <h2
                #trainingHeading
                id="training-heading"
                tabindex="-1"
                class="text-xl font-semibold tracking-tight focus:outline-none md:text-2xl"
              >
                {{ trainingHeadingText() }}
              </h2>
              <div hlmCard size="bare" class="mt-4">
                <ul
                  role="list"
                  class="divide-y divide-border"
                  [attr.aria-busy]="trainingBusy() ? 'true' : null"
                >
                  @for (program of trainingListRows(); track program.id) {
                    <li [id]="program.id" class="group relative">
                      <div class="flex min-h-18 items-center gap-4 px-4 py-4 md:px-5">
                        <div
                          class="min-w-0 flex-1 md:flex md:items-center md:justify-between md:gap-6"
                        >
                          <div class="min-w-0">
                            <h3 class="font-medium wrap-anywhere">
                              <a
                                [routerLink]="program.href"
                                [state]="program.names"
                                class="rounded-md group-hover:underline focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-ring"
                                >{{ program.name }}</a
                              >
                            </h3>
                            <p class="mt-0.5 text-sm">{{ program.pattern }}</p>
                            <p class="mt-0.5 text-sm text-muted-foreground wrap-anywhere">
                              {{ program.who }}
                            </p>
                            <p class="mt-0.5 text-sm text-muted-foreground wrap-anywhere">
                              {{ program.where }}
                            </p>
                          </div>
                          <p data-row-status [class]="statusClass">
                            <span hlmBadge size="fit" [variant]="program.status.badgeVariant">{{
                              program.status.badge
                            }}</span>
                            <span class="text-xs text-muted-foreground">{{
                              program.status.text
                            }}</span>
                          </p>
                        </div>
                        <ng-icon
                          name="lucideChevronRight"
                          class="shrink-0 text-lg text-muted-foreground"
                          aria-hidden="true"
                        />
                      </div>
                    </li>
                  }
                </ul>
                @if (shownTrainingPaging(); as paging) {
                  <app-page-control
                    label="Training pages"
                    noun="training programs"
                    [page]="paging.page"
                    [pageCount]="paging.pageCount"
                    [total]="paging.total"
                    [shown]="trainingListRows().length"
                    [path]="pagePath()"
                    fragment="training"
                    [queryFor]="trainingQueryFor()"
                    (pageActivated)="pageRequested.training = true"
                  />
                }
              </div>
            </section>
          }
          @if (locationsLoading() || locationRows().length) {
            <section id="locations" aria-labelledby="locations-heading" class="pt-10 md:pt-12">
              <h2
                #locationsHeading
                id="locations-heading"
                tabindex="-1"
                class="text-xl font-semibold tracking-tight focus:outline-none md:text-2xl"
              >
                Locations
              </h2>
              @if (locationsLoading()) {
                <p role="status" class="sr-only">Loading the locations.</p>
                <app-organization-rows-skeleton kind="location" class="mt-4 block" />
              } @else {
                <ul
                  role="list"
                  class="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3"
                  [attr.aria-busy]="locationsBusy() ? 'true' : null"
                >
                  @for (location of locationRows(); track location.id) {
                    <li [id]="location.id" class="flex gap-3">
                      <span
                        class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground"
                        ><ng-icon name="lucideMapPin" class="text-lg" aria-hidden="true"
                      /></span>
                      <div class="min-w-0">
                        <h3 class="font-medium">{{ location.name }}</h3>
                        <p class="mt-0.5 text-sm text-muted-foreground">{{ location.address }}</p>
                        @if (location.sports) {
                          <p class="mt-1 text-xs text-muted-foreground">{{ location.sports }}</p>
                        }
                      </div>
                    </li>
                  }
                </ul>
              }
              @if (locationPaging(); as paging) {
                <div class="-mx-4 md:-mx-5">
                  <app-page-control
                    label="Locations pages"
                    noun="locations"
                    [page]="paging.page"
                    [pageCount]="paging.pageCount"
                    [total]="paging.total"
                    [path]="pagePath()"
                    fragment="locations"
                    [queryFor]="locationQueryFor()"
                    (pageActivated)="pageRequested.locations = true"
                  />
                </div>
              }
            </section>
          }
        </div>
      </div>
    }
  `,
})
export class OrganizationOverview {
  readonly page = input.required<PublicOrganizationHeader>();
  readonly leagues = input.required<PublicLeagueRows | undefined>();
  readonly locations = input.required<PublicLocationRows | undefined>();
  readonly savedAt = input<number | undefined>(undefined);
  readonly sport = input<PublicSport | undefined>(undefined);
  readonly leaguePaging = input<ListPaging | undefined>(undefined);
  readonly locationPaging = input<ListPaging | undefined>(undefined);
  readonly leaguesBusy = input(false);
  readonly locationsBusy = input(false);
  readonly tournaments = input<PublicTournamentRows | undefined>(undefined);
  readonly tournamentPaging = input<ListPaging | undefined>(undefined);
  readonly tournamentsBusy = input(false);
  readonly camps = input<PublicCampRows | undefined>(undefined);
  readonly campPaging = input<ListPaging | undefined>(undefined);
  readonly campsBusy = input(false);
  readonly training = input<PublicTrainingRows | undefined>(undefined);
  readonly trainingPaging = input<ListPaging | undefined>(undefined);
  readonly trainingBusy = input(false);
  readonly openSeasons = input<PublicOpenSeasonRows | undefined>(undefined);
  readonly openTournaments = input<PublicOpenTournamentRows | undefined>(undefined);
  readonly openCamps = input<PublicOpenCampRows | undefined>(undefined);
  readonly expectedOpenSeasons = input(UNSEEN_OPEN_SEASON_COUNT);
  readonly expectedOpenKind = input<OpenCardKind>('season');
  readonly openCardsShownBefore = input(false);
  readonly now = input.required<number>();
  readonly canManage = input(false);
  readonly filters = input<DivisionFilters>(NO_DIVISION_FILTERS);
  readonly filterGroups = input<readonly FilterGroup[] | undefined>(undefined);
  readonly facets = input<readonly LeagueFacet[] | undefined>(undefined);

  protected readonly followLink = inject(FollowLink);
  protected readonly registerButtonLarge = PRIMARY_BUTTON_LARGE;
  protected readonly registerButton = PRIMARY_BUTTON;
  protected readonly registerPlaceholder = `${BUTTON_BASE} ${BUTTON_SIZE_LARGE}`;
  protected readonly manageButton = OUTLINE_BUTTON_LARGE;
  protected readonly findButton = OUTLINE_BUTTON_LARGE;
  protected readonly clearButton = `${OUTLINE_BUTTON} pointer-coarse:h-11`;
  protected readonly removeButton = `${OUTLINE_BUTTON} h-auto! min-h-9 max-w-full whitespace-normal! py-1.5 text-start`;
  protected readonly filterBar = viewChild(LeagueFilters);
  protected readonly statusClass = ROW_STATUS_CLASSES;
  protected readonly fullBadgeText = FULL_BADGE_TEXT;

  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly locationsHeading = viewChild<ElementRef<HTMLElement>>('locationsHeading');
  private readonly tournamentsHeading = viewChild<ElementRef<HTMLElement>>('tournamentsHeading');
  private readonly campsHeading = viewChild<ElementRef<HTMLElement>>('campsHeading');
  private readonly trainingHeading = viewChild<ElementRef<HTMLElement>>('trainingHeading');
  private readonly injector = inject(Injector);

  protected readonly pageRequested: Record<PagedList, boolean> = {
    leagues: false,
    locations: false,
    tournaments: false,
    camps: false,
    training: false,
  };

  protected readonly leaguesLoading = computed(() => this.leagues() === undefined);
  private readonly locationCount = computed(
    () => this.sport()?.locationCount ?? this.page().locationCount,
  );

  // A header with no locations reserves no section, so the footer does not jump when the empty list answers.
  protected readonly locationsLoading = computed(
    () => this.locations() === undefined && this.locationCount() > 0,
  );

  protected readonly isEmpty = computed(
    () => this.page().leagueCount === 0 && (this.leagues() ?? []).length === 0,
  );

  // From `getPublicPage`, never the number of rows shown, which is at most 5 per list.
  protected readonly summary = computed(() => {
    const { leagueCount, locationCount, sports } = this.page();
    if (this.isEmpty()) return 'No leagues published yet';
    const counts = [
      plural(leagueCount, 'league'),
      ...(locationCount > 0 ? [`at ${plural(locationCount, 'location')}`] : []),
    ].join(' ');
    const names = sportsInSentence(sports.map((sport) => sport.name));
    return names ? `${names} · ${counts}` : counts;
  });

  protected readonly sportLeagueCounts = computed((): SportCounts =>
    Object.fromEntries(this.page().sports.map((sport) => [sport.key, sport.leagueCount])),
  );

  protected readonly leagueTotal = computed(
    () => this.sport()?.leagueCount ?? this.page().leagueCount,
  );

  // While a filter change loads, the held page is the previous filters' result, so its total is not shown.
  protected readonly matchingCount = computed(() =>
    hasDivisionFilters(this.filters()) && !this.leaguesBusy()
      ? this.leaguePaging()?.total
      : undefined,
  );

  // The Registration open section and the hero's Register link would speak of the whole organization, so a view with no match leaves them out.
  protected readonly noMatches = computed(() => this.matchingCount() === 0);

  protected readonly noMatchSentence = computed(() =>
    noMatchSentence(this.page().name, this.filters(), this.sport()?.name),
  );

  protected readonly activeValues = computed(() => filterPills(this.filters()).map((_, i) => i));

  protected readonly removals = computed(() => {
    const facets = this.facets();
    if (facets === undefined) return undefined;
    const locations = this.locationPaging()?.page ?? 1;
    return removalSuggestions({
      facets,
      filters: this.filters(),
      sportLeagueCounts: this.sportLeagueCounts(),
      sport: this.sport()?.key,
      total: this.leagueTotal(),
      queryFor: (without) =>
        listPagesQuery({ leagues: 1, locations }, this.sport() !== undefined, without),
    });
  });

  protected readonly leaguesHeading = computed(() => {
    const sport = this.sport();
    return sport ? `${sport.name} leagues` : 'Leagues';
  });

  protected readonly tournamentsHeadingText = computed(() => {
    const sport = this.sport();
    return sport ? `${sport.name} tournaments` : 'Tournaments';
  });

  protected readonly trainingHeadingText = computed(() => {
    const sport = this.sport();
    return sport ? `${sport.name} training` : 'Training';
  });

  protected readonly campsHeadingText = computed(() => {
    const sport = this.sport();
    return sport ? `${sport.name} camps` : 'Camps';
  });

  protected readonly pagePath = computed(() => {
    const { slug } = this.page();
    const sport = this.sport();
    return sport ? sportViewPath(slug, sport.segment) : organizationPath(slug);
  });
  private readonly shownPages = computed(() => ({
    leagues: this.leaguePaging()?.page ?? 1,
    locations: this.locationPaging()?.page ?? 1,
    tournaments: this.tournamentPaging()?.page ?? 1,
    camps: this.campPaging()?.page ?? 1,
    training: this.trainingPaging()?.page ?? 1,
  }));
  protected readonly leagueQueryFor = computed(() =>
    pageQueryFor('leagues', this.shownPages(), this.sport() !== undefined, this.filters()),
  );
  protected readonly locationQueryFor = computed(() =>
    pageQueryFor('locations', this.shownPages(), this.sport() !== undefined, this.filters()),
  );
  protected readonly tournamentQueryFor = computed(() =>
    pageQueryFor('tournaments', this.shownPages(), this.sport() !== undefined, this.filters()),
  );
  protected readonly campQueryFor = computed(() =>
    pageQueryFor('camps', this.shownPages(), this.sport() !== undefined, this.filters()),
  );
  protected readonly trainingQueryFor = computed(() =>
    pageQueryFor('training', this.shownPages(), this.sport() !== undefined, this.filters()),
  );

  protected readonly manageHref = computed(() => `/app/organizations/${this.page().slug}`);
  protected readonly openHref = computed(() => `${this.pagePath()}#registration-open`);

  protected readonly noOpenText = computed(() => {
    const sport = this.sport()?.name.toLowerCase();
    return `No ${sport ? `${sport} ` : ''}season is open for registration right now. Each league below shows its next season once it is published.`;
  });

  // The seasons are left out where the page speaks of no league, as for filters that match none.
  protected readonly seasonsListed = computed(() => !this.isEmpty() && !this.noMatches());

  private readonly openSeasonCards = computed(() =>
    (this.seasonsListed() ? this.openSeasons() : [])?.map((season) => ({
      kind: 'season' as const,
      key: publicSeasonPath(this.page().slug, season.league.slug, season.slug),
      fragment: 'registration',
      href: publicSeasonPath(this.page().slug, season.league.slug, season.slug),
      names: publicPageNames({ organization: this.page(), league: season.league, season }),
      sportName: season.league.sportName,
      title: season.league.name,
      subtitle: season.name,
      registerFor: `for ${season.league.name}, ${season.name}`,
      deadline: season.registrationDeadline,
      dates: seasonDates(season.startDate, season.endDate),
      teams: season.league.divisionLabel
        ? `${season.league.divisionLabel}, teams of at least ${season.minimumRosterSize}`
        : `Teams of at least ${season.minimumRosterSize}`,
      price: teamPriceLine(season),
      where: season.league.locationNames.join(', '),
      closes: closesText(season.registrationDeadline),
      full: season.isFull === true,
      closesLabel: season.isFull === true ? 'Waitlist open · closes' : 'Closes',
    })),
  );

  private readonly openTournamentCards = computed(() =>
    this.openTournaments()?.map((tournament) => ({
      kind: 'tournament' as const,
      key: publicProgramPath('tournament', this.page().slug, tournament.slug),
      fragment: 'registration',
      href: publicProgramPath('tournament', this.page().slug, tournament.slug),
      names: publicProgramNames('tournament', this.page(), tournament),
      sportName: tournament.sportName,
      title: tournament.name,
      subtitle: 'Tournament',
      registerFor: `for ${tournament.name}`,
      deadline: tournament.registrationDeadline,
      dates: seasonDates(tournament.startDate, tournament.endDate),
      teams: `${tournament.divisionLabel}, teams of at least ${tournament.minimumRosterSize}`,
      price: teamPriceLine(tournament),
      where: tournament.locationNames.join(', '),
      closes: closesText(tournament.registrationDeadline),
      full: tournament.isFull === true,
      closesLabel: tournament.isFull === true ? 'Waitlist open · closes' : 'Closes',
    })),
  );

  private readonly openCampOffers = computed(() => {
    const sessions = this.openCamps();
    return sessions && openCampOffers(sessions);
  });

  private readonly openCampCards = computed(() =>
    this.openCampOffers()?.map(({ sessions, full }) => {
      const [first] = sessions;
      const single = sessions.length === 1;
      const href = publicProgramPath('camp', this.page().slug, first.slug);
      const ages = campAgesLabel(first.minimumAge, first.maximumAge);
      const subtitle = single
        ? first.sessionName
        : `${sessions.length} sessions ${full ? 'with a waitlist' : 'open'}`;
      return {
        kind: 'camp' as const,
        key: href,
        fragment: 'sessions',
        href,
        names: publicProgramNames('camp', this.page(), first),
        sportName: first.sportName,
        title: first.name,
        subtitle,
        registerFor: single ? `for ${first.name}, ${first.sessionName}` : `for ${first.name}`,
        deadline: first.registrationDeadline,
        dates: campOfferDates(sessions),
        teams: single ? `${ages}, ${placesLeftText(first.placesLeft)}` : ages,
        price: campOfferPrice(sessions),
        where: first.locationNames.join(', '),
        closes: closesText(first.registrationDeadline),
        full,
        closesLabel: closesLabel(full, single),
      };
    }),
  );

  // Undefined until all three have answered, so a card does not arrive after the others and move what is below.
  protected readonly openCards = computed(() => {
    const seasons = this.openSeasonCards();
    const tournaments = this.openTournamentCards();
    const camps = this.openCampCards();
    if (!seasons || !tournaments || !camps) return undefined;
    return [...seasons, ...tournaments, ...camps].sort(
      (a, b) =>
        compare(a.deadline, b.deadline) ||
        compare(a.title, b.title) ||
        compare(a.subtitle, b.subtitle),
    );
  });

  // With no season listed, the section holds its place while it loads only for an organization that has shown a card, so a card that arrives late does not push down what is below.
  protected readonly registrationOpenShown = computed(() => {
    if (this.seasonsListed()) return true;
    const cards = this.openCards();
    return cards === undefined
      ? this.openCardsShownBefore() && this.expectedOpenSeasons() > 0
      : cards.length > 0;
  });

  private readonly openKinds = computed(() => (this.openCards() ?? []).map((card) => card.kind));

  protected readonly heroRegisterText = computed(() =>
    registerForText(leadingKind(this.openKinds())),
  );

  protected readonly placeholderText = computed(() => registerForText(this.expectedOpenKind()));

  protected readonly openIntro = computed(() => openIntro(this.openKinds()));

  private readonly upcoming = computed(() =>
    upcomingTournaments(this.tournaments() ?? [], this.now()),
  );

  protected readonly shownTournamentPaging = computed(() =>
    pagingWithoutDropped(
      this.tournamentPaging(),
      this.tournaments()?.length ?? 0,
      this.upcoming().length,
    ),
  );

  protected readonly tournamentsShown = computed(() =>
    sectionShown(this.tournamentRows().length, this.shownTournamentPaging()),
  );

  private readonly upcomingCampRows = computed(() => upcomingCamps(this.camps() ?? [], this.now()));

  protected readonly shownCampPaging = computed(() =>
    pagingWithoutDropped(
      this.campPaging(),
      this.camps()?.length ?? 0,
      this.upcomingCampRows().length,
    ),
  );

  protected readonly campsShown = computed(() =>
    sectionShown(this.campRows().length, this.shownCampPaging()),
  );

  protected readonly campRows = computed(() =>
    this.upcomingCampRows().map((camp, i) => ({
      id: rowId('camp', this.campPaging(), i),
      name: camp.name,
      href: publicProgramPath('camp', this.page().slug, camp.slug),
      names: publicProgramNames('camp', this.page(), camp),
      ages: campAgesLabel(camp.minimumAge, camp.maximumAge),
      coaches: coachesText(camp.coachNames),
      where: [camp.sportName, camp.locationNames.join(', ')].filter(Boolean).join(' · '),
      status: campStatus(
        shownCampSession(camp.sessions, this.now()) ?? camp.sessions[0],
        this.now(),
      ),
    })),
  );

  private readonly upcomingTrainingRows = computed(() =>
    upcomingTrainings(this.training() ?? [], this.now()),
  );

  protected readonly shownTrainingPaging = computed(() =>
    pagingWithoutDropped(
      this.trainingPaging(),
      this.training()?.length ?? 0,
      this.upcomingTrainingRows().length,
    ),
  );

  protected readonly trainingShown = computed(() =>
    sectionShown(this.trainingListRows().length, this.shownTrainingPaging()),
  );

  protected readonly trainingListRows = computed(() =>
    this.upcomingTrainingRows().map((program, i) => {
      const status = trainingStatusLine(program, this.now());
      const ages =
        program.minimumAge === undefined && program.maximumAge === undefined
          ? []
          : [trainingAgesLabel(program.minimumAge, program.maximumAge)];
      return {
        id: rowId('training', this.trainingPaging(), i),
        name: program.name,
        href: publicProgramPath('training', this.page().slug, program.slug),
        names: publicProgramNames('training', this.page(), program),
        pattern: trainingPatternText(program),
        who: [coachesText(program.coachNames), ...ages].join(' · '),
        where: [program.sportName, program.locationNames.join(', ')].filter(Boolean).join(' · '),
        status,
      };
    }),
  );

  protected readonly tournamentRows = computed(() =>
    this.upcoming().map((tournament, i) => ({
      id: rowId('tournament', this.tournamentPaging(), i),
      name: tournament.name,
      href: publicProgramPath('tournament', this.page().slug, tournament.slug),
      names: publicProgramNames('tournament', this.page(), tournament),
      divisionLabel: tournament.divisionLabel,
      where: [tournament.sportName, tournament.locationNames.join(', ')]
        .filter(Boolean)
        .join(' · '),
      status: tournamentStatus(tournament, this.now()),
    })),
  );

  protected readonly leagueRows = computed(() =>
    (this.leagues() ?? []).map((league, i) => {
      const status = leagueSeasonStatus(league.seasons, this.now());
      return {
        id: rowId('league', this.leaguePaging(), i),
        name: league.name,
        href: publicLeaguePath(this.page().slug, league.slug),
        names: publicPageNames({ organization: this.page(), league }),
        divisionLabel: league.divisionLabel,
        where: [league.sportName, league.locationNames.join(', ')].filter(Boolean).join(' · '),
        status,
        register:
          status?.registrationOpen && status.season
            ? {
                href: publicSeasonPath(this.page().slug, league.slug, status.season.slug),
                names: publicPageNames({
                  organization: this.page(),
                  league,
                  season: status.season,
                }),
                seasonName: status.season.name,
              }
            : undefined,
      };
    }),
  );

  protected readonly locationRows = computed(() =>
    (this.locations() ?? []).map((location, i) => ({
      id: rowId('location', this.locationPaging(), i),
      name: location.name,
      address: location.address,
      sports: sportsCommaList(location.sportNames ?? []),
    })),
  );

  constructor() {
    this.focusHeadingAfterPageChange('leagues', this.leagues, this.heading);
    this.focusHeadingAfterPageChange('locations', this.locations, this.locationsHeading);
    this.focusHeadingAfterPageChange('tournaments', this.tournaments, this.tournamentsHeading);
    this.focusHeadingAfterPageChange('camps', this.camps, this.campsHeading);
    this.focusHeadingAfterPageChange('training', this.training, this.trainingHeading);
  }

  // Focus moves only in the browser, and only for a click on a page link: a live update of the shown page leaves it alone.
  private focusHeadingAfterPageChange(
    list: PagedList,
    rows: () => unknown,
    heading: () => ElementRef<HTMLElement> | undefined,
  ): void {
    effect(() => {
      rows();
      untracked(() => {
        if (!this.pageRequested[list]) return;
        this.pageRequested[list] = false;
        afterNextRender(() => heading()?.nativeElement.focus(), { injector: this.injector });
      });
    });
  }
}
