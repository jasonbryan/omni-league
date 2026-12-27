import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Id } from '../../../../convex/_generated/dataModel';
import { AssignmentChoice } from './assignment-choice';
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
        'Choose one or more leagues or camps.',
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
        'Choose at least one league or camp.',
      );
      expect(root.querySelector('#league-1')?.getAttribute('aria-invalid')).toBe('true');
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

      expect(choice.error()).toBe('Choose at least one league.');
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
      chosenFrom: 'leagues, tournaments, and camps',
      chosenFromEither: 'leagues, tournaments, or camps',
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
