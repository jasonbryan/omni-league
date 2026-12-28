import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FindSkeleton } from '../find/find-skeleton';
import { expectBareCard } from '../ui/testing/card';
import { radiusClasses } from '../ui/testing/radius-classes';
import {
  OpenSeasonsSkeleton,
  OrganizationRowsSkeleton,
  OrganizationSkeleton,
} from './organization-skeleton';
import { PublicLeagueSkeleton } from './public-league/public-league-skeleton';
import { PublicProgramSkeleton } from './public-program/public-program-skeleton';
import type { PublicPageNames } from './public-league/public-page-names';
import { REGISTRATION_CARD_CLASS } from './public-league/public-season-header-classes';
import { registrationCard, registrationLines } from './public-season/public-season-registration';
import { PublicSeasonSkeleton } from './public-season/public-season-skeleton';
import { SUMMER_2027 } from './public-season/testing/season-data';

const SEASON_NAMES: PublicPageNames = {
  organization: { slug: 'gulf-coast-sport-social', name: 'Gulf Coast Sport & Social' },
  league: {
    slug: 'sunday-reverse-coed-4s',
    name: 'Sunday Reverse Coed 4s',
    sportName: 'Beach volleyball',
  },
  season: { slug: 'summer-2027', name: 'Summer 2027' },
};

const OPEN_NAMES: PublicPageNames = {
  ...SEASON_NAMES,
  season: {
    slug: 'summer-2027',
    name: 'Summer 2027',
    registration: { deadline: '2027-05-23', startDate: '2027-06-06', isFull: false },
  },
};
const FULL_NAMES: PublicPageNames = {
  ...SEASON_NAMES,
  season: {
    slug: 'summer-2027',
    name: 'Summer 2027',
    registration: { deadline: '2027-05-23', startDate: '2027-06-06', isFull: true },
  },
};
const BEFORE_DEADLINE = Date.parse('2027-05-01T00:00:00Z');
const AFTER_DEADLINE = Date.parse('2027-05-30T00:00:00Z');

const ROWS = '[data-testid="skeleton-breadcrumb-row"]';
const rowCount = (root: Element) => root.querySelectorAll(ROWS).length;

const PROGRAMS = {
  tournament: { skeleton: PublicProgramSkeleton, inputs: { type: 'tournament' } },
  camp: { skeleton: PublicProgramSkeleton, inputs: { type: 'camp' } },
  training: { skeleton: PublicProgramSkeleton, inputs: { type: 'training' } },
};

const create = (skeleton: Type<unknown>, inputs: Record<string, unknown> = {}) => {
  const fixture = TestBed.createComponent(skeleton);
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  return fixture;
};

describe('page skeletons', () => {
  describe('skeleton elements', () => {
    type Tally = Record<string, number>;
    const RADIUS_TALLIES: [string, Type<unknown>, Record<string, unknown>, Tally][] = [
      [
        'organization',
        OrganizationSkeleton,
        {},
        { 'rounded-lg md:rounded-xl': 1, 'rounded-md': 39, 'rounded-full': 7 },
      ],
      ['league rows', OrganizationRowsSkeleton, { kind: 'league' }, { 'rounded-md': 9 }],
      ['location rows', OrganizationRowsSkeleton, { kind: 'location' }, { 'rounded-md': 6 }],
      ['open seasons', OpenSeasonsSkeleton, { count: 3 }, { 'rounded-md': 25, 'rounded-full': 3 }],
      [
        'no open seasons',
        OpenSeasonsSkeleton,
        { count: 0, noOpenText: 'None open' },
        { 'rounded-md': 1 },
      ],
      ['league', PublicLeagueSkeleton, {}, { 'rounded-md': 16, 'rounded-full': 2 }],
      [
        'season',
        PublicSeasonSkeleton,
        {},
        { 'rounded-md': 21, 'rounded-full': 1, 'rounded-lg': 5 },
      ],
      [
        'tournament',
        PROGRAMS.tournament.skeleton,
        PROGRAMS.tournament.inputs,
        { 'rounded-md': 16, 'rounded-lg': 5 },
      ],
      ['camp', PROGRAMS.camp.skeleton, PROGRAMS.camp.inputs, { 'rounded-md': 18, 'rounded-lg': 5 }],
      [
        'training',
        PROGRAMS.training.skeleton,
        PROGRAMS.training.inputs,
        { 'rounded-md': 19, 'rounded-lg': 7 },
      ],
      [
        'season given names',
        PublicSeasonSkeleton,
        { names: SEASON_NAMES },
        { 'rounded-md': 17, 'rounded-full': 1, 'rounded-lg': 5 },
      ],
      [
        'season given an open registration',
        PublicSeasonSkeleton,
        { names: OPEN_NAMES, now: BEFORE_DEADLINE },
        { 'rounded-md': 15, 'rounded-full': 1, 'rounded-lg': 7 },
      ],
      [
        'season given a full registration',
        PublicSeasonSkeleton,
        { names: FULL_NAMES, now: BEFORE_DEADLINE },
        { 'rounded-md': 15, 'rounded-full': 1, 'rounded-lg': 7 },
      ],
      ['find', FindSkeleton, {}, { 'rounded-md': 15, 'rounded-xl': 3, 'rounded-full': 9 }],
    ];

    const render = (skeleton: Type<unknown>, inputs: Record<string, unknown>) => {
      const fixture = TestBed.createComponent(skeleton);
      for (const [name, value] of Object.entries(inputs)) {
        fixture.componentRef.setInput(name, value);
      }
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };

    it.each(RADIUS_TALLIES)(
      'the %s skeleton draws every filled box through the skeleton, each with its own radius',
      (_, skeleton, inputs, tally) => {
        const root = render(skeleton, inputs);
        const boxes = [...root.querySelectorAll('.bg-muted')];
        const counted: Tally = {};
        for (const box of boxes) {
          expect(box.getAttribute('data-slot')).toBe('skeleton');
          const radius = radiusClasses(box).join(' ') || 'none';
          counted[radius] = (counted[radius] ?? 0) + 1;
        }

        expect(counted).toEqual(tally);
        expect(root.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(boxes.length);
      },
    );

    it.each(RADIUS_TALLIES)(
      'the %s skeleton pulses only where motion is allowed',
      (_, skeleton, inputs) => {
        for (const box of render(skeleton, inputs).querySelectorAll('[data-slot="skeleton"]')) {
          const animations = [...box.classList].filter((name) => name.includes('animate-'));

          expect(animations).toEqual(['motion-safe:animate-pulse']);
        }
      },
    );
  });

  it.each<[string, Type<unknown>, Record<string, unknown>]>([
    ['organization', OrganizationSkeleton, {}],
    ['league', PublicLeagueSkeleton, {}],
    ['season', PublicSeasonSkeleton, {}],
    ['tournament', PROGRAMS.tournament.skeleton, PROGRAMS.tournament.inputs],
    ['camp', PROGRAMS.camp.skeleton, PROGRAMS.camp.inputs],
    ['training', PROGRAMS.training.skeleton, PROGRAMS.training.inputs],
  ])(
    'the %s skeleton marks the page as loading, so the layout leaves out its footer',
    (_, skeleton, inputs) => {
      const fixture = create(skeleton, inputs);

      expect((fixture.nativeElement as HTMLElement).hasAttribute('data-page-loading')).toBe(true);
    },
  );

  it('a skeleton for a list inside a loaded page does not mark the page as loading', () => {
    const fixture = TestBed.createComponent(OrganizationRowsSkeleton);
    fixture.componentRef.setInput('kind', 'league');

    expect((fixture.nativeElement as HTMLElement).hasAttribute('data-page-loading')).toBe(false);
  });

  describe('cards', () => {
    const render = (skeleton: Type<unknown>) => {
      const fixture = TestBed.createComponent(skeleton);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };

    it('the league skeleton draws its registration card and its seasons as bare helm cards', () => {
      const cards = render(PublicLeagueSkeleton).querySelectorAll('[data-slot="card"]');
      expect(cards).toHaveLength(2);
      expectBareCard(cards[0], 'mt-5 flex flex-col gap-3 p-5 md:p-6');
      expectBareCard(cards[1], 'mt-5 divide-y divide-border');
    });

    it('the season skeleton draws its registration card as a bare helm card, with its test id kept', () => {
      const cards = render(PublicSeasonSkeleton).querySelectorAll('[data-slot="card"]');
      expect(cards).toHaveLength(1);
      expect(cards[0].getAttribute('data-testid')).toBe('season-skeleton-card');
      expectBareCard(cards[0], 'p-5 md:p-6');
    });
  });

  describe('tournament card', () => {
    it('the tournament skeleton draws its registration card as a bare helm card', () => {
      const fixture = create(PROGRAMS.tournament.skeleton, PROGRAMS.tournament.inputs);
      fixture.detectChanges();
      const cards = (fixture.nativeElement as HTMLElement).querySelectorAll('[data-slot="card"]');
      expect(cards).toHaveLength(1);
      expectBareCard(cards[0], 'p-5 md:p-6');
    });
  });

  describe('breadcrumb rows', () => {
    const rowsOf = (skeleton: Type<unknown>, inputs: Record<string, unknown> = {}) => {
      const fixture = create(skeleton, inputs);
      fixture.detectChanges();
      return [...(fixture.nativeElement as HTMLElement).querySelectorAll(ROWS)];
    };

    it.each<[string, Type<unknown>, Record<string, unknown>, number]>([
      ['league', PublicLeagueSkeleton, {}, 1],
      ['season', PublicSeasonSkeleton, {}, 2],
      ['tournament', PROGRAMS.tournament.skeleton, PROGRAMS.tournament.inputs, 1],
      ['camp', PROGRAMS.camp.skeleton, PROGRAMS.camp.inputs, 1],
      ['training', PROGRAMS.training.skeleton, PROGRAMS.training.inputs, 1],
    ])(
      'the %s skeleton sets each row by the pointer and not by the width, as the breadcrumb link does',
      (_, skeleton, inputs, count) => {
        const rows = rowsOf(skeleton, inputs);

        expect(rows).toHaveLength(count);
        for (const row of rows) {
          expect(row.classList).toContain('h-5');
          expect(row.classList).toContain('pointer-coarse:h-11');
          expect([...row.classList].filter((name) => name.startsWith('md:h-'))).toEqual([]);
        }
      },
    );

    it('the second season row is the one that goes away from 640px, where the breadcrumb fits on one line', () => {
      const [first, second] = rowsOf(PublicSeasonSkeleton);

      expect(first?.classList).not.toContain('sm:hidden');
      expect(second?.classList).toContain('sm:hidden');
    });
  });

  describe('the league skeleton given names', () => {
    const NAMES: PublicPageNames = {
      organization: { slug: 'gulf-coast-sport-social', name: 'Gulf Coast Sport & Social' },
      league: {
        slug: 'sunday-reverse-coed-4s',
        name: 'Sunday Reverse Coed 4s',
        sportName: 'Beach volleyball',
      },
    };
    const skeleton = (names?: PublicPageNames) => {
      const fixture = TestBed.createComponent(PublicLeagueSkeleton);
      fixture.componentRef.setInput('names', names);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };
    const text = (element: Element | null) =>
      (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

    it('shows the organization and the sport as breadcrumb text, and the league name as the heading text, all hidden from assistive technology', () => {
      const root = skeleton(NAMES);
      const crumbs = root.querySelector('[data-testid="skeleton-breadcrumb"]');
      const heading = root.querySelector('[data-testid="skeleton-heading"]');

      expect([...(crumbs?.querySelectorAll('li > span') ?? [])].map(text)).toEqual([
        'Gulf Coast Sport & Social',
        'Beach volleyball',
      ]);
      expect(crumbs?.getAttribute('aria-hidden')).toBe('true');
      expect(text(heading)).toBe('Sunday Reverse Coed 4s');
      expect(heading?.getAttribute('aria-hidden')).toBe('true');
    });

    it('has no link and no heading element, so the page keeps one h1 and no extra tab stop', () => {
      const root = skeleton(NAMES);

      expect(root.querySelectorAll('a, button, h1, h2, h3, [role="heading"]')).toHaveLength(0);
      expect(text(root.querySelector('[role="status"]'))).toBe('Loading the league.');
    });

    it('sets the heading text with the loaded h1’s classes, so a wrapped name takes the height it will have', () => {
      const heading = skeleton(NAMES).querySelector('[data-testid="skeleton-heading"]');

      expect(heading?.className).toContain('text-3xl');
      expect(heading?.className).toContain('md:text-4xl');
    });

    it('shows the bars and no text without names', () => {
      const root = skeleton();

      expect(root.querySelector('[data-testid="skeleton-breadcrumb"]')).toBeNull();
      expect(root.querySelector('[data-testid="skeleton-heading"]')?.className).toContain('h-9');
      expect(rowCount(root)).toBe(1);
      expect(text(root.querySelector('[data-testid="skeleton-heading"]'))).toBe('');
    });
  });

  describe('the season skeleton given names', () => {
    const skeleton = (names?: PublicPageNames) => {
      const fixture = TestBed.createComponent(PublicSeasonSkeleton);
      fixture.componentRef.setInput('names', names);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };
    const text = (element: Element | null) =>
      (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const HEADING = '[data-testid="season-skeleton-heading"]';

    it('shows the organization, league, and season as breadcrumb text and the league and season as the heading text, all hidden from assistive technology', () => {
      const root = skeleton(SEASON_NAMES);
      const crumbs = root.querySelector('[data-testid="skeleton-breadcrumb"]');
      const heading = root.querySelector(HEADING);

      expect([...(crumbs?.querySelectorAll('li > span') ?? [])].map(text)).toEqual([
        'Gulf Coast Sport & Social',
        'Sunday Reverse Coed 4s',
        'Summer 2027',
      ]);
      expect(crumbs?.getAttribute('aria-hidden')).toBe('true');
      expect(text(heading)).toBe('Sunday Reverse Coed 4s · Summer 2027');
      expect(heading?.getAttribute('aria-hidden')).toBe('true');
    });

    it('has no link and no heading element, so the page keeps one h1 and no extra tab stop, and its status still reads Loading the season.', () => {
      const root = skeleton(SEASON_NAMES);

      expect(root.querySelectorAll('a, button, h1, h2, h3, [role="heading"]')).toHaveLength(0);
      expect(text(root.querySelector('[role="status"]'))).toBe('Loading the season.');
    });

    it('sets the heading text with the loaded h1’s classes, so a wrapped name takes the height it will have', () => {
      const heading = skeleton(SEASON_NAMES).querySelector(HEADING);

      expect(heading?.className).toContain('text-3xl');
      expect(heading?.className).toContain('md:text-4xl');
    });

    it('draws no breadcrumb row and no heading bar', () => {
      const root = skeleton(SEASON_NAMES);

      expect(rowCount(root)).toBe(0);
      expect(root.querySelectorAll(`${HEADING}[data-slot="skeleton"]`)).toHaveLength(0);
    });

    it('keeps the badge placeholder, the registration card, and the details as bars', () => {
      const root = skeleton(SEASON_NAMES);

      expect(root.querySelectorAll('[data-testid="season-skeleton-card"]')).toHaveLength(1);
      expect(root.querySelectorAll('[data-testid="season-skeleton-details"]')).toHaveLength(1);
      expect(root.querySelectorAll('span.h-5\\.5')).toHaveLength(1);
    });

    it('shows the bars and no text without names, as the mockup’s Season loading state draws them', () => {
      const root = skeleton();

      expect(root.querySelector('[data-testid="skeleton-breadcrumb"]')).toBeNull();
      expect(root.querySelector(HEADING)?.className).toContain('h-7');
      expect(rowCount(root)).toBe(2);
      expect(text(root.querySelector(HEADING))).toBe('');
    });
  });
  describe('the season skeleton registration card', () => {
    const skeleton = (names?: PublicPageNames, now?: number) => {
      const fixture = TestBed.createComponent(PublicSeasonSkeleton);
      fixture.componentRef.setInput('names', names);
      fixture.componentRef.setInput('now', now);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };
    const text = (element: Element | null | undefined) =>
      (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const card = (root: HTMLElement) => root.querySelector('[data-testid="season-skeleton-card"]')!;
    const bars = (root: HTMLElement) =>
      [...card(root).querySelectorAll('[data-slot="skeleton"]')].map((bar) => ({
        text: text(bar),
        buttonBar: bar.classList.contains('h-11'),
      }));
    const lines = (kind: 'open' | 'full') => {
      const season = kind === 'full' ? { ...SUMMER_2027, isFull: true } : SUMMER_2027;
      const registration = registrationCard(season, BEFORE_DEADLINE);
      if (registration?.kind !== kind) throw new Error(`expected a ${kind} card`);
      return registrationLines(registration);
    };
    const CLOSED_BARS = [
      { text: '', buttonBar: false },
      { text: '', buttonBar: false },
      { text: '', buttonBar: false },
      { text: '', buttonBar: true },
    ];

    it('draws the open card’s title, two button bars, and note, each text as the card’s own words in a bar', () => {
      const root = skeleton(OPEN_NAMES, BEFORE_DEADLINE);
      const { title, note } = lines('open');

      expect(bars(root)).toEqual([
        { text: title, buttonBar: false },
        { text: '', buttonBar: true },
        { text: '', buttonBar: true },
        { text: note, buttonBar: false },
      ]);
      expect(title).toBe('Registration open · closes May 23, 2027');
    });

    it('draws the full card’s title, note, and two button bars', () => {
      const root = skeleton(FULL_NAMES, BEFORE_DEADLINE);
      const { title, note } = lines('full');

      expect(bars(root)).toEqual([
        { text: title, buttonBar: false },
        { text: note, buttonBar: false },
        { text: '', buttonBar: true },
        { text: '', buttonBar: true },
      ]);
    });

    it.each([
      ['open', OPEN_NAMES],
      ['full', FULL_NAMES],
    ] as const)(
      'sets the %s card’s text in the card’s classes, wrapping as it does, with the text kept out of sight',
      (kind, names) => {
        const root = skeleton(names, BEFORE_DEADLINE);
        const [title, note] = [...card(root).querySelectorAll('p')];

        expect(title.className).toBe('text-lg font-semibold tracking-tight');
        expect(note.className).toContain('text-sm');
        for (const bar of card(root).querySelectorAll('p > [data-slot="skeleton"]')) {
          expect(bar.classList).toContain('box-decoration-clone');
          expect(bar.classList).toContain('rounded-md');
          expect(bar.classList).not.toContain('block');
          expect(bar.children).toHaveLength(1);
          expect(bar.children[0].classList).toContain('invisible');
        }
      },
    );

    it.each([
      ['open', OPEN_NAMES],
      ['full', FULL_NAMES],
    ] as const)(
      'gives the %s card the loaded card’s classes, so it takes the loaded card’s height',
      (kind, names) => {
        expectBareCard(card(skeleton(names, BEFORE_DEADLINE)), REGISTRATION_CARD_CLASS[kind]);
      },
    );

    it('hides the card’s words from assistive technology, so only Loading the season. is read', () => {
      for (const names of [OPEN_NAMES, FULL_NAMES]) {
        const root = skeleton(names, BEFORE_DEADLINE);
        const readable = root.cloneNode(true) as HTMLElement;
        readable.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());

        expect(card(root).getAttribute('aria-hidden')).toBe('true');
        expect(text(readable)).toBe('Loading the season.');
        expect(root.querySelectorAll('a, button, h1, h2, h3, [role="heading"]')).toHaveLength(0);
      }
    });

    it('draws the closed bars when the link’s site said open and the deadline has passed', () => {
      const root = skeleton(OPEN_NAMES, AFTER_DEADLINE);

      expect(bars(root)).toEqual(CLOSED_BARS);
      expectBareCard(card(root), 'p-5 md:p-6');
    });

    it('draws the closed bars when the link’s site said full and the deadline has passed', () => {
      expect(bars(skeleton(FULL_NAMES, AFTER_DEADLINE))).toEqual(CLOSED_BARS);
    });

    it('draws the closed bars for names with no registration, and for no names', () => {
      expect(bars(skeleton(SEASON_NAMES, BEFORE_DEADLINE))).toEqual(CLOSED_BARS);
      expect(bars(skeleton(undefined, BEFORE_DEADLINE))).toEqual(CLOSED_BARS);
    });

    it('draws the closed bars when the page gives no clock', () => {
      expect(bars(skeleton(OPEN_NAMES))).toEqual(CLOSED_BARS);
    });
  });

  describe('program skeleton elements', () => {
    type Element5 = [
      tag: string,
      classes: string,
      testId: string,
      ariaHidden: string,
      text: string,
    ];
    const BOX = 'bg-muted motion-safe:animate-pulse block rounded-md';
    const CRUMB = 'inline-flex items-center rounded-md font-medium pointer-coarse:min-h-11';
    const WRAPPER = 'mx-auto w-full max-w-6xl px-4 pt-4 pb-6 md:px-8 md:pt-8 md:pb-10';
    const bar = (classes: string): Element5 => ['span', `${BOX} ${classes}`, '', 'true', ''];
    const plain = (tag: string, classes: string): Element5 => [tag, classes, '', '', ''];
    const FACT: Element5[] = [
      plain('div', 'flex gap-4 py-3'),
      [
        'span',
        'bg-muted motion-safe:animate-pulse block size-10 shrink-0 rounded-lg',
        '',
        'true',
        '',
      ],
      plain('div', 'flex-1 space-y-2'),
      bar('h-4 w-20'),
      bar('h-5 w-40'),
    ];
    const rowOf = (secondLine: Element5[]): Element5[] => [
      plain('div', 'px-4 py-4 md:flex md:items-center md:gap-6 md:px-5'),
      plain('div', 'min-w-0 flex-1'),
      bar('h-6 w-32'),
      bar('mt-0.5 h-5 w-48 max-w-full'),
      ...secondLine,
      plain(
        'div',
        'mt-3 flex min-h-10 items-center gap-3 pointer-coarse:min-h-11 md:mt-0 md:shrink-0 md:justify-end md:w-64',
      ),
      [
        'span',
        'bg-muted motion-safe:animate-pulse ms-auto block h-9 w-20 rounded-lg pointer-coarse:h-11',
        '',
        'true',
        '',
      ],
    ];
    const CAMP_ROW = rowOf([bar('mt-1 h-5 w-64 max-w-full')]);
    const TRAINING_ROW = rowOf([]);
    const SUBTITLE = bar('mt-1 h-6 w-3/5 md:w-1/3');

    const header = (
      type: string,
      loading: string,
      firstLine: string,
      crumb: string,
      named: boolean,
    ): Element5[] => [
      ['host', 'block', `${type}-skeleton`, '', ''],
      ['p', 'sr-only', '', '', loading],
      plain('div', WRAPPER),
      ...(named
        ? [
            [
              'ol',
              'flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground',
              'skeleton-breadcrumb',
              'true',
              '',
            ] as Element5,
            plain('li', ''),
            ['span', CRUMB, '', '', 'Gulf Coast Sport & Social'] as Element5,
            plain('li', ''),
            ['ng-icon', 'translate-y-0.5 text-sm', '', 'true', ''] as Element5,
            plain('svg', ''),
            plain('path', ''),
            plain('li', ''),
            ['span', CRUMB, '', '', crumb] as Element5,
            [
              'p',
              'mt-4 text-3xl font-semibold tracking-tight text-balance md:mt-6 md:text-4xl',
              'skeleton-heading',
              'true',
              'Program Name',
            ] as Element5,
          ]
        : [
            [
              'div',
              'flex h-5 items-center pointer-coarse:h-11',
              'skeleton-breadcrumb-row',
              '',
              '',
            ] as Element5,
            bar('h-4 w-64 md:h-5'),
            [
              'span',
              `${BOX} mt-4 h-9 w-4/5 md:mt-6 md:h-10 md:w-1/2`,
              'skeleton-heading',
              'true',
              '',
            ] as Element5,
          ]),
      bar(`mt-2 h-6 ${firstLine} md:mt-3`),
      SUBTITLE,
    ];
    const TOURNAMENT_BODY: Element5[] = [
      plain('div', 'border-t border-border'),
      plain('div', 'mx-auto grid w-full max-w-6xl gap-x-12 px-4 md:px-8 lg:grid-cols-3'),
      plain('div', 'pt-6 lg:col-start-3 lg:row-start-1 lg:pt-10'),
      plain(
        'div',
        'p-5 md:p-6 bg-card group/card ring-1 ring-foreground/10 rounded-xl shadow-xs text-card-foreground',
      ),
      bar('h-7 w-full'),
      bar('mt-2 h-5 w-2/3'),
      plain('div', 'py-8 md:py-10 lg:col-span-2 lg:row-start-1'),
      plain('div', '-my-3 grid sm:grid-cols-2 sm:gap-x-8'),
      ...FACT,
      ...FACT,
      ...FACT,
      ...FACT,
      ...FACT,
    ];
    const listBody = (row: Element5[], facts: Element5[][]): Element5[] => [
      plain('div', 'border-t border-border'),
      plain('div', 'mx-auto grid w-full max-w-6xl gap-x-12 px-4 md:px-8 lg:grid-cols-3'),
      plain('div', 'py-8 md:py-10 lg:col-span-2 lg:row-start-1'),
      [
        'div',
        'overflow-hidden bg-card group/card ring-1 ring-foreground/10 rounded-xl shadow-xs text-card-foreground',
        '',
        'true',
        '',
      ],
      plain('div', 'flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5'),
      bar('h-5 w-24'),
      plain('div', 'divide-y divide-border'),
      ...row,
      ...row,
      ...row,
      plain('div', 'pb-6 md:pb-10 lg:col-start-3 lg:row-start-1 lg:pt-10'),
      plain('div', 'lg:-my-3'),
      ...facts.flat(),
    ];

    const NAMES = {
      organization: { slug: 'gulf-coast-sport-social', name: 'Gulf Coast Sport & Social' },
      program: { slug: 'program-slug', name: 'Program Name' },
    };
    const own = (element: Element) =>
      [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
    const elementsOf = (host: HTMLElement): Element5[] =>
      [host, ...host.querySelectorAll('*')].map((element, index) => [
        index === 0 ? 'host' : element.tagName.toLowerCase(),
        element.getAttribute('class') ?? '',
        element.getAttribute('data-testid') ?? '',
        element.getAttribute('aria-hidden') ?? '',
        own(element),
      ]);

    it.each<[string, keyof typeof PROGRAMS, boolean, Element5[]]>([
      [
        'tournament',
        'tournament',
        false,
        [
          ...header('tournament', 'Loading the tournament.', 'w-40', 'Tournaments', false),
          ...TOURNAMENT_BODY,
        ],
      ],
      [
        'tournament given names',
        'tournament',
        true,
        [
          ...header('tournament', 'Loading the tournament.', 'w-40', 'Tournaments', true),
          ...TOURNAMENT_BODY,
        ],
      ],
      [
        'camp',
        'camp',
        false,
        [
          ...header('camp', 'Loading the camp.', 'w-32', 'Camps', false),
          ...listBody(CAMP_ROW, [FACT, FACT]),
        ],
      ],
      [
        'camp given names',
        'camp',
        true,
        [
          ...header('camp', 'Loading the camp.', 'w-32', 'Camps', true),
          ...listBody(CAMP_ROW, [FACT, FACT]),
        ],
      ],
      [
        'training',
        'training',
        false,
        [
          ...header('training', 'Loading the training program.', 'w-32', 'Training', false),
          ...listBody(TRAINING_ROW, [FACT, FACT, FACT, FACT]),
        ],
      ],
      [
        'training given names',
        'training',
        true,
        [
          ...header('training', 'Loading the training program.', 'w-32', 'Training', true),
          ...listBody(TRAINING_ROW, [FACT, FACT, FACT, FACT]),
        ],
      ],
    ])('the %s skeleton lists these elements, in this order', (_, program, named, expected) => {
      const { skeleton, inputs } = PROGRAMS[program];
      const names = named
        ? { organization: NAMES.organization, [program]: NAMES.program }
        : undefined;
      const fixture = create(skeleton, { ...inputs, names });
      fixture.detectChanges();

      expect(elementsOf(fixture.nativeElement as HTMLElement)).toEqual(expected);
    });
  });
});
