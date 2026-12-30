import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Id } from '../../../../convex/_generated/dataModel';
import { CONVEX_CLIENT } from '../../core/data/convex';
import { FakeConvexClient } from '../../core/data/convex/testing/fake-convex-client';
import { AssignmentChoice } from './assignment-choice';
import { text } from './testing/admin-harness';
import { setBrowserOnline } from './testing/offline-view';
import {
  assignmentLoadFailure,
  assignmentPhrases,
  StaffAssignmentPicker,
  type InviteCampChoice,
  type InviteLeagueChoice,
  type InviteTournamentChoice,
  type InviteTrainingChoice,
} from './staff-assignment-picker';

const LEAGUES: InviteLeagueChoice[] = [
  { leagueId: 'lg_1' as Id<'leagues'>, name: 'Coed 7v7 Rec' },
  { leagueId: 'lg_2' as Id<'leagues'>, name: 'Sunday Reverse Coed 4s' },
];
const TOURNAMENTS: InviteTournamentChoice[] = [
  { programId: 'pg_t1' as Id<'programs'>, name: 'Gulf Coast Beach Open' },
];
const CAMPS: InviteCampChoice[] = [{ programId: 'pg_c1' as Id<'programs'>, name: 'Summer Camp' }];
const TRAINING: InviteTrainingChoice[] = [
  { programId: 'pg_r1' as Id<'programs'>, name: 'Serve Clinic' },
];

function choiceFor(lists: {
  leagues?: InviteLeagueChoice[];
  tournaments?: InviteTournamentChoice[];
  camps?: InviteCampChoice[];
  training?: InviteTrainingChoice[];
}): AssignmentChoice {
  return new AssignmentChoice(
    () => (lists.leagues ?? []).map((l) => l.leagueId),
    () => (lists.tournaments ?? []).map((t) => t.programId),
    () => (lists.camps ?? []).map((c) => c.programId),
    () => (lists.training ?? []).map((t) => t.programId),
    () => true,
  );
}

function render(
  lists: Parameters<typeof choiceFor>[0],
  idPrefix?: string,
  choice = choiceFor(lists),
) {
  const fixture = TestBed.createComponent(StaffAssignmentPicker);
  fixture.componentRef.setInput('choice', choice);
  fixture.componentRef.setInput('leagues', lists.leagues ?? []);
  fixture.componentRef.setInput('tournaments', lists.tournaments ?? []);
  fixture.componentRef.setInput('camps', lists.camps ?? []);
  fixture.componentRef.setInput('training', lists.training ?? []);
  if (idPrefix !== undefined) fixture.componentRef.setInput('idPrefix', idPrefix);
  fixture.detectChanges();
  return { fixture, choice, root: fixture.nativeElement as HTMLElement };
}

const idsIn = (root: HTMLElement) =>
  Array.from(root.querySelectorAll('[id]'), (element) => element.id);

describe('the staff assignment picker', () => {
  let convex: FakeConvexClient;

  beforeEach(() => {
    convex = new FakeConvexClient();
    TestBed.configureTestingModule({ providers: [{ provide: CONVEX_CLIENT, useValue: convex }] });
  });

  describe('with no prefix', () => {
    it('draws the same ids the invite has always had', () => {
      const { choice, root, fixture } = render({
        leagues: LEAGUES,
        tournaments: TOURNAMENTS,
        camps: CAMPS,
        training: TRAINING,
      });
      choice.submitted();
      fixture.detectChanges();

      expect(idsIn(root).sort()).toEqual(
        [
          'camp-1',
          'camps',
          'league-1',
          'league-2',
          'leagues',
          'leagues-description',
          'leagues-error',
          'tournament-1',
          'tournaments',
          'training',
          'training-1',
        ].sort(),
      );
    });

    it('lists each group with its legend and a check box per item', () => {
      const { root } = render({ leagues: LEAGUES, camps: CAMPS });

      const legends = Array.from(root.querySelectorAll('legend'), (l) => l.textContent?.trim());
      expect(legends).toEqual(['Leagues', 'Camps']);
      const labels = Array.from(root.querySelectorAll('label'), (l) => l.textContent?.trim());
      expect(labels).toEqual(['Coed 7v7 Rec', 'Sunday Reverse Coed 4s', 'Summer Camp']);
    });

    it('describes the choice once, naming the kinds on offer', () => {
      const { root } = render({ leagues: LEAGUES, camps: CAMPS });
      expect(root.querySelector('#leagues-description')?.textContent?.trim()).toBe(
        'Choose one or more leagues, seasons, or camps.',
      );
    });

    it('says only "Choose one or more." when one kind is on offer', () => {
      const { root } = render({ leagues: LEAGUES });
      expect(root.querySelector('#leagues-description')?.textContent?.trim()).toBe(
        'Choose one or more.',
      );
    });

    it('points each fieldset at the description and, once shown, the error', () => {
      const { choice, fixture, root } = render({ leagues: LEAGUES, camps: CAMPS });
      const fieldsets = Array.from(root.querySelectorAll('fieldset'));
      expect(fieldsets.map((f) => f.getAttribute('aria-describedby'))).toEqual([
        'leagues-description',
        null,
      ]);

      choice.submitted();
      fixture.detectChanges();

      expect(fieldsets.map((f) => f.getAttribute('aria-describedby'))).toEqual([
        'leagues-description leagues-error',
        'leagues-error',
      ]);
      expect(root.querySelector('#leagues-error')?.textContent).toContain(
        'Choose at least one league, season, or camp.',
      );
      expect(root.querySelector('#league-1')?.getAttribute('aria-invalid')).toBe('true');
    });
  });

  describe('Only some seasons', () => {
    const LIST = 'seasons:listForOrganizer';
    const SEASONS = [
      { seasonId: 'se_fall', name: 'Fall 2027' },
      { seasonId: 'se_summer', name: 'Summer 2027' },
    ];

    afterEach(() => vi.restoreAllMocks());

    function open() {
      const { root, choice, fixture } = render({ leagues: LEAGUES });
      const settle = async () => {
        await fixture.whenStable();
        fixture.detectChanges();
      };
      const disclosures = () =>
        [...root.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')].map((button) =>
          Object.assign(button, { panel: button.parentElement! }),
        );
      return { root, choice, settle, disclosures, asked: () => convex.activeSubscriptions };
    }

    async function opened() {
      const page = open();
      page.disclosures()[0].click();
      await page.settle();
      const [disclosure] = page.disclosures();
      return { ...page, disclosure, panel: disclosure.panel };
    }

    const boxesIn = (root: HTMLElement) =>
      [...root.querySelectorAll<HTMLElement>('[role="checkbox"]')].map((box) => [
        text(root.querySelector(`label[for="${box.id}"]`)),
        box.getAttribute('aria-checked'),
      ]);

    it('is on each unchecked league, named for it, and asks nothing until it is opened', async () => {
      const { disclosures, asked, settle } = open();
      expect(disclosures().map((button) => text(button))).toEqual([
        'Only some seasons of Coed 7v7 Rec',
        'Only some seasons of Sunday Reverse Coed 4s',
      ]);
      expect(disclosures()[0].getAttribute('aria-expanded')).toBe('false');
      expect(asked()).toEqual([]);
      disclosures()[1].click();
      await settle();
      expect(asked().map(({ name, args }) => [name, args])).toEqual([[LIST, { leagueId: 'lg_2' }]]);
    });

    it('shows a skeleton, then the seasons in the order given, and checks one', async () => {
      const { panel, choice, settle, disclosure } = await opened();
      expect(disclosure.getAttribute('aria-expanded')).toBe('true');
      expect(text(panel.querySelector('[role="status"]'))).toBe(
        'Loading the seasons of Coed 7v7 Rec.',
      );
      expect(panel.querySelector('[data-slot="skeleton"]')).not.toBeNull();

      convex.activeSubscriptions[0].emit(SEASONS);
      await settle();
      expect(panel.querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(boxesIn(panel)).toEqual([
        ['Fall 2027', 'false'],
        ['Summer 2027', 'false'],
      ]);
      panel.querySelector<HTMLElement>('[role="checkbox"]')!.click();
      await settle();
      expect(choice.ids()).toEqual({ leagueIds: [], seasonIds: ['se_fall'], programIds: [] });

      disclosure.click();
      await settle();
      expect(text(panel.querySelector('[data-slot="chosen-seasons"]'))).toBe('Fall 2027');
    });

    it('says when the league has no seasons', async () => {
      const { panel, settle } = await opened();
      convex.activeSubscriptions[0].emit([]);
      await settle();
      expect(text(panel)).toContain('This league has no seasons yet.');
    });

    it('shows an error with Try again, which asks again and leaves focus on the disclosure', async () => {
      const { panel, settle, disclosure } = await opened();
      convex.activeSubscriptions[0].fail(new Error('network'));
      await settle();
      expect(text(panel.querySelector('[role="alert"]'))).toContain(
        'The seasons could not be loaded.',
      );
      const again = [...panel.querySelectorAll('button')].find((b) => text(b) === 'Try again')!;
      document.body.append(panel);
      again.click();
      await settle();
      expect(document.activeElement).toBe(disclosure);
      expect(panel.querySelector('[role="alert"]')).toBeNull();
      convex.activeSubscriptions[0].emit(SEASONS);
      await settle();
      expect(boxesIn(panel)).toHaveLength(2);
      panel.remove();
    });

    it('says when the seasons show while offline with no answer', async () => {
      const { panel, settle } = await opened();
      setBrowserOnline(false);
      await settle();
      expect(text(panel.querySelector('[data-slot="offline-line"]'))).toBe(
        "The seasons show when you're connected.",
      );
      expect(panel.querySelector('[data-slot="skeleton"]')).toBeNull();
    });

    it('goes, and its seasons are cleared, when the league is checked', async () => {
      const { root, panel, choice, settle, disclosures } = await opened();
      convex.activeSubscriptions[0].emit(SEASONS);
      await settle();
      panel.querySelector<HTMLElement>('[role="checkbox"]')!.click();
      root.querySelector<HTMLElement>('#league-1')!.click();
      await settle();
      expect(choice.ids()).toEqual({ leagueIds: ['lg_1'], seasonIds: [], programIds: [] });
      expect(disclosures().map((button) => text(button))).toEqual([
        'Only some seasons of Sunday Reverse Coed 4s',
      ]);
      expect(convex.activeSubscriptions).toEqual([]);
    });
  });

  describe('with a prefix', () => {
    it('starts every id with the prefix', () => {
      const { choice, fixture, root } = render({ leagues: LEAGUES, camps: CAMPS }, 'organizer-');
      choice.submitted();
      fixture.detectChanges();

      expect(idsIn(root).length).toBeGreaterThan(0);
      for (const id of idsIn(root)) expect(id.startsWith('organizer-')).toBe(true);
      expect(idsIn(root)).toContain('organizer-leagues-error');
    });

    it('points each label and each aria-describedby at an element in the same picker', () => {
      const { choice, fixture, root } = render({ leagues: LEAGUES, camps: CAMPS }, 'organizer-');
      choice.submitted();
      fixture.detectChanges();

      const labels = Array.from(root.querySelectorAll('label'));
      expect(labels.length).toBe(3);
      for (const label of labels) {
        const box = root.querySelector(`#${label.htmlFor}`);
        expect(box?.getAttribute('role')).toBe('checkbox');
      }
      const described = Array.from(root.querySelectorAll('[aria-describedby]'));
      expect(described.length).toBeGreaterThan(0);
      for (const element of described) {
        for (const id of element.getAttribute('aria-describedby')!.split(' ')) {
          expect(root.querySelector(`#${id}`)).not.toBeNull();
        }
      }
    });
  });

  describe('two pickers on one page', () => {
    @Component({
      imports: [StaffAssignmentPicker],
      template: `
        <app-staff-assignment-picker
          [choice]="invite"
          [leagues]="leagues"
          [camps]="camps"
          [tournaments]="[]"
          [training]="[]"
        />
        <app-staff-assignment-picker
          idPrefix="organizer-"
          [choice]="organizer"
          [leagues]="leagues"
          [camps]="camps"
          [tournaments]="[]"
          [training]="[]"
        />
      `,
    })
    class Page {
      readonly leagues = LEAGUES;
      readonly camps = CAMPS;
      readonly invite = choiceFor({ leagues: LEAGUES, camps: CAMPS });
      readonly organizer = choiceFor({ leagues: LEAGUES, camps: CAMPS });
    }

    it('has no duplicate id when both show their error', () => {
      const fixture = TestBed.createComponent(Page);
      fixture.componentInstance.invite.submitted();
      fixture.componentInstance.organizer.submitted();
      fixture.detectChanges();

      const ids = idsIn(fixture.nativeElement as HTMLElement);
      expect(ids).toContain('leagues-error');
      expect(ids).toContain('organizer-leagues-error');
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('keeps each choice to its own picker', () => {
      const fixture = TestBed.createComponent(Page);
      fixture.detectChanges();
      const page = fixture.nativeElement as HTMLElement;

      page.querySelector<HTMLElement>('#organizer-league-2')!.click();
      fixture.detectChanges();

      expect(fixture.componentInstance.organizer.ids().leagueIds).toEqual([LEAGUES[1].leagueId]);
      expect(fixture.componentInstance.invite.ids().leagueIds).toEqual([]);
    });
  });

  describe('the choice', () => {
    it('checks and unchecks the boxes through the choice', () => {
      const { choice, fixture, root } = render({
        leagues: LEAGUES,
        tournaments: TOURNAMENTS,
        camps: CAMPS,
        training: TRAINING,
      });

      for (const id of ['league-2', 'tournament-1', 'camp-1', 'training-1']) {
        root.querySelector<HTMLElement>(`#${id}`)!.click();
      }
      fixture.detectChanges();

      expect(choice.ids()).toEqual({
        leagueIds: [LEAGUES[1].leagueId],
        seasonIds: [],
        programIds: [TOURNAMENTS[0].programId, CAMPS[0].programId, TRAINING[0].programId],
      });
      expect(root.querySelector('#league-2')?.getAttribute('aria-checked')).toBe('true');

      root.querySelector<HTMLElement>('#league-2')!.click();
      fixture.detectChanges();

      expect(root.querySelector('#league-2')?.getAttribute('aria-checked')).toBe('false');
      expect(choice.ids().leagueIds).toEqual([]);
    });

    it('shows the error once focus leaves the groups after a change', () => {
      const { choice, fixture, root } = render({ leagues: LEAGUES });
      const box = root.querySelector<HTMLElement>('#league-1')!;
      box.click();
      box.click();
      box.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
      fixture.detectChanges();

      expect(choice.error()).toBe('Choose at least one league or season.');
      expect(root.querySelector('#leagues-error')).not.toBeNull();
    });

    it('does not show the error while focus moves between the boxes', () => {
      const { fixture, root } = render({ leagues: LEAGUES });
      const first = root.querySelector<HTMLElement>('#league-1')!;
      first.click();
      first.click();
      first.dispatchEvent(
        new FocusEvent('focusout', {
          bubbles: true,
          relatedTarget: root.querySelector('#league-2'),
        }),
      );
      fixture.detectChanges();

      expect(root.querySelector('#leagues-error')).toBeNull();
    });

    it('focuses the first check box', () => {
      const { fixture, root } = render({ leagues: LEAGUES, camps: CAMPS });
      document.body.append(root);
      fixture.componentInstance.focusFirst();
      expect(document.activeElement).toBe(root.querySelector('#league-1'));
      root.remove();
    });
  });
});

describe('assignmentPhrases', () => {
  it('names every kind on offer, with "and" for the role and "or" for the choice', () => {
    expect(
      assignmentPhrases({ leagues: LEAGUES, tournaments: TOURNAMENTS, camps: CAMPS, training: [] }),
    ).toEqual({
      chosenFrom: 'leagues, seasons, tournaments, and camps',
      chosenFromEither: 'leagues, seasons, tournaments, or camps',
    });
  });

  it('calls training programs by that name', () => {
    expect(
      assignmentPhrases({ leagues: [], tournaments: [], camps: [], training: TRAINING }),
    ).toEqual({ chosenFrom: 'training programs', chosenFromEither: 'training programs' });
  });

  it('falls back to leagues for the role text when nothing is on offer', () => {
    expect(assignmentPhrases({ leagues: [], tournaments: [], camps: [], training: [] })).toEqual({
      chosenFrom: 'leagues',
      chosenFromEither: '',
    });
  });
});

describe('assignmentLoadFailure', () => {
  const none = { leagues: false, tournaments: false, camps: false, training: false };

  it('names the first list that failed', () => {
    expect(assignmentLoadFailure({ ...none, leagues: true, camps: true })).toBe(
      'The leagues could not be loaded.',
    );
    expect(assignmentLoadFailure({ ...none, tournaments: true, camps: true })).toBe(
      'The tournaments could not be loaded.',
    );
    expect(assignmentLoadFailure({ ...none, camps: true, training: true })).toBe(
      'The camps could not be loaded.',
    );
    expect(assignmentLoadFailure({ ...none, training: true })).toBe(
      'The training programs could not be loaded.',
    );
  });
});
