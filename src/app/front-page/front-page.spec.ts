import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FrontPage } from './front-page';

describe('FrontPage', () => {
  let main: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(FrontPage);
    await fixture.whenStable();
    main = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('main#main')!;
  });

  const links = (within: ParentNode) =>
    [...within.querySelectorAll('a')].map((link) => [
      link.textContent.replace(/\s+/g, ' ').trim(),
      link.getAttribute('href'),
    ]);
  const section = (heading: string) =>
    main.querySelector<HTMLElement>(`section[aria-labelledby="${heading}"]`)!;

  it('says what the site is for under one h1, with a link to Find a program', () => {
    expect([...main.querySelectorAll('h1')].map((h1) => h1.textContent.trim())).toEqual([
      'Find your next game',
    ]);
    expect(links(main)[0]).toEqual(['Find a program', '/programs']);
  });

  it('links each sport to its programs', () => {
    expect(links(section('sports-heading'))).toEqual([
      ['Beach volleyball', '/programs?sport=beach-volleyball'],
      ['Soccer', '/programs?sport=soccer'],
      ['Softball', '/programs?sport=softball'],
    ]);
  });

  it('explains how a player joins in three steps', () => {
    expect(
      [...section('steps-heading').querySelectorAll('li h3')].map((h3) => h3.textContent.trim()),
    ).toEqual(['Find a program', 'Register', 'Play']);
  });

  it('sends an organizer to create an organization', () => {
    expect(links(section('organizers-heading'))).toEqual([
      ['Create an organization', '/app/organizations/new'],
    ]);
  });
});
