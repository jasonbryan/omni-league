import { TestBed } from '@angular/core/testing';
import { StandingsTable } from './standings-table';
import { STANDINGS } from './public-season/testing/season-data';
import { spacedText } from './public-tournament/testing/spaced-text';

function create(hasResult = true) {
  const fixture = TestBed.createComponent(StandingsTable);
  fixture.componentRef.setInput('label', 'Standings');
  fixture.componentRef.setInput('columns', STANDINGS.columns);
  fixture.componentRef.setInput('rows', STANDINGS.rows);
  fixture.componentRef.setInput('note', STANDINGS.note);
  fixture.componentRef.setInput('hasResult', hasResult);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('StandingsTable', () => {
  it('names its caption and its focusable region with the label', () => {
    const host = create();
    const region = host.querySelector('[role="region"]')!;
    expect(region.getAttribute('aria-label')).toBe('Standings');
    expect(region.getAttribute('tabindex')).toBe('0');
    expect(spacedText(region.querySelector('caption'))).toBe('Standings');
  });

  it('shows the short headers with their full labels for screen readers', () => {
    const headers = [...create().querySelectorAll('thead th')];
    expect(headers.map(spacedText)).toEqual([
      'Place #',
      'Team',
      'P Played',
      'W Won',
      'L Lost',
      'Win % Win percentage',
      '+/- Point differential',
    ]);
    expect(headers[2].querySelector('[aria-hidden="true"]')?.textContent).toBe('P');
    expect(headers[2].querySelector('.sr-only')?.textContent).toBe('Played');
  });

  it('lets a team name wrap and keeps the numbers on one line', () => {
    const row = create().querySelector('tbody tr')!;
    expect(row.querySelector('th')!.classList).not.toContain('whitespace-nowrap');
    expect(row.querySelector('td')!.classList).toContain('whitespace-nowrap');
  });

  it('keys the short headers and gives the note under the table', () => {
    const host = create();
    expect(spacedText(host.querySelector('[data-testid="standings-key"]'))).toBe(
      'P played, W won, L lost, Win % win percentage, +/- point differential.',
    );
    expect(spacedText(host)).toContain('Teams still level share a place and are listed by name.');
  });

  it('says when standings appear in place of the table while no game has a result', () => {
    const host = create(false);
    expect(spacedText(host)).toBe('Standings appear after the first result.');
    expect(host.querySelector('table')).toBeNull();
  });
});
