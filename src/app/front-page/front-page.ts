import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCalendarDays,
  lucideChevronRight,
  lucidePlus,
  lucideSearch,
  lucideUsers,
} from '@ng-icons/lucide';
import { SPORT_NAMES, sportSegment, type Sport } from '../../../convex/lib/sports';
import { PublicLayout } from '../public-layout/public-layout';
import { OUTLINE_BUTTON_LARGE, PRIMARY_BUTTON_LARGE } from '../ui/button/button-classes';
import { HlmCard } from '../ui/card';

@Component({
  selector: 'app-front-page',
  imports: [HlmCard, NgIcon, PublicLayout, RouterLink],
  providers: [
    provideIcons({
      lucideCalendarDays,
      lucideChevronRight,
      lucidePlus,
      lucideSearch,
      lucideUsers,
    }),
  ],
  template: `
    <app-public-layout>
      <section class="bg-accent">
        <div class="mx-auto w-full max-w-6xl px-4 py-12 md:px-8 md:py-20">
          <h1 class="max-w-2xl text-4xl font-semibold tracking-tight text-balance md:text-5xl">
            Find your next game
          </h1>
          <p class="mt-4 max-w-xl text-lg text-pretty text-muted-foreground">
            Join recreational beach volleyball, soccer, and softball near you, with your own team or
            on your own.
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <a routerLink="/programs" data-slot="button" [class]="primaryButton"
              ><ng-icon name="lucideSearch" data-icon="inline-start" aria-hidden="true" />Find a
              program</a
            >
          </div>
        </div>
      </section>
      <div class="mx-auto w-full max-w-6xl px-4 py-10 md:px-8 md:py-14">
        <section aria-labelledby="sports-heading">
          <h2 id="sports-heading" class="text-xl font-semibold tracking-tight">Choose a sport</h2>
          <ul role="list" class="mt-4 grid gap-4 sm:grid-cols-3">
            @for (sport of sports; track sport.segment) {
              <li hlmCard size="bare" class="group relative hover:bg-muted">
                <a
                  routerLink="/programs"
                  [queryParams]="{ sport: sport.segment }"
                  class="flex min-h-16 items-center justify-between gap-3 rounded-xl px-4 py-4 font-medium md:px-5"
                  >{{ sport.name
                  }}<ng-icon
                    name="lucideChevronRight"
                    class="shrink-0 text-lg text-muted-foreground"
                    aria-hidden="true"
                /></a>
              </li>
            }
          </ul>
        </section>
        <section aria-labelledby="steps-heading" class="mt-10 md:mt-14">
          <h2 id="steps-heading" class="text-xl font-semibold tracking-tight">How it works</h2>
          <ol role="list" class="mt-4 grid gap-6 md:grid-cols-3">
            @for (step of steps; track step.title) {
              <li class="flex gap-3">
                <span
                  class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground"
                  ><ng-icon [name]="step.icon" class="text-lg" aria-hidden="true"
                /></span>
                <div class="min-w-0">
                  <h3 class="font-medium">{{ step.title }}</h3>
                  <p class="mt-1 text-sm text-pretty text-muted-foreground">{{ step.text }}</p>
                </div>
              </li>
            }
          </ol>
        </section>
        <section
          aria-labelledby="organizers-heading"
          class="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-muted p-5 md:mt-14 md:p-8"
        >
          <div class="min-w-0">
            <h2 id="organizers-heading" class="text-xl font-semibold tracking-tight">
              Run your own league
            </h2>
            <p class="mt-1 max-w-xl text-muted-foreground">
              Publish your seasons, take registrations, and post schedules and scores in one place.
            </p>
          </div>
          <a routerLink="/app/organizations/new" data-slot="button" [class]="outlineButton"
            ><ng-icon name="lucidePlus" data-icon="inline-start" aria-hidden="true" />Create an
            organization</a
          >
        </section>
      </div>
    </app-public-layout>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FrontPage {
  protected readonly primaryButton = PRIMARY_BUTTON_LARGE;
  protected readonly outlineButton = OUTLINE_BUTTON_LARGE;
  protected readonly sports = (Object.keys(SPORT_NAMES) as Sport[]).map((sport) => ({
    name: SPORT_NAMES[sport],
    segment: sportSegment(sport),
  }));
  protected readonly steps = [
    {
      icon: 'lucideSearch',
      title: 'Find a program',
      text: 'Search by sport, level, format, or location, and see which seasons are open.',
    },
    {
      icon: 'lucideUsers',
      title: 'Register',
      text: 'Bring a team and invite your players, or sign up as a free agent.',
    },
    {
      icon: 'lucideCalendarDays',
      title: 'Play',
      text: 'See your schedule, scores, and standings, with reminders before each game.',
    },
  ];
}
