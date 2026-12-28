import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { CONVEX_CLIENT } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../core/testing/browser/screen';
import { FindPage } from './find-page';
import { COED_RESULTS, SOCCER_FACETS } from './testing/find-data';
import { organizationsPage } from './testing/organizations-data';

let client: FakeConvexClient;

async function open(url: string, query: string, result: unknown): Promise<HTMLElement> {
  const harness = await RouterTestingHarness.create(url);
  client.activeSubscriptions.find(({ name }) => name === query)!.emit(result);
  await harness.fixture.whenStable();
  await settleLayout();
  return (harness.fixture.nativeElement as HTMLElement).querySelector('main')!;
}

const openSearch = () =>
  open('/programs?q=coed', 'search:programs', {
    ...COED_RESULTS,
    facets: SOCCER_FACETS.slice(0, 3),
  });

const openStart = () => open('/programs', 'search:organizations', organizationsPage(1));

const box = (element: Element | null) => element!.getBoundingClientRect();

const rules = (main: HTMLElement) =>
  [...main.querySelectorAll<HTMLElement>('div')].filter((element) => {
    const { borderTopWidth, borderBottomWidth } = getComputedStyle(element);
    return (
      element.closest('[data-slot="card"], section') === null &&
      parseFloat(borderTopWidth) + parseFloat(borderBottomWidth) > 0
    );
  });

describe('the Find a program page’s layout in a browser', () => {
  beforeEach(() => {
    client = new FakeConvexClient();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'programs', component: FindPage }]),
        { provide: CONVEX_CLIENT, useValue: client },
      ],
    });
  });

  it('puts the search, the chips, and the filters in one block with one rule under it', async () => {
    await setScreen(DESKTOP);
    const main = await openSearch();
    expect(rules(main)).toHaveLength(1);
    const [bar] = rules(main);
    expect(parseFloat(getComputedStyle(bar).borderBottomWidth)).toBeGreaterThan(0);
    expect(box(main.querySelector('nav[aria-label="Sport"]')).bottom).toBeLessThanOrEqual(
      box(bar).top,
    );
  });

  it('lists the results in one card the width of the page, with each status on the right', async () => {
    await setScreen(DESKTOP);
    const main = await openSearch();
    const card = main.querySelector('section [data-slot="card"]')!;
    expect(card.querySelectorAll('ul > li')).toHaveLength(3);
    expect(box(card).left).toBe(box(main.querySelector('h1')).left);
    expect(box(card).width).toBeGreaterThan(1000);
    const row = card.querySelector('li')!;
    expect(box(row.querySelector('[data-row-status]')).left).toBeGreaterThan(
      box(row).left + box(row).width / 2,
    );
  });

  it('puts the status under the name on a phone', async () => {
    await setScreen(PHONE);
    const main = await openSearch();
    const row = main.querySelector('section li')!;
    expect(box(row.querySelector('[data-row-status]')).top).toBeGreaterThanOrEqual(
      box(row.querySelector('h3')).bottom,
    );
    expect(document.documentElement.scrollWidth).toBe(PHONE.width);
  });

  it('gives each organization its own card, two to a line on a desktop', async () => {
    await setScreen(DESKTOP);
    const main = await openStart();
    const cards = [...main.querySelectorAll('section li[data-slot="card"]')];
    expect(cards.length).toBeGreaterThan(1);
    expect(box(cards[1]).top).toBe(box(cards[0]).top);
    expect(box(cards[1]).left).toBeGreaterThan(box(cards[0]).right);
    expect(rules(main)).toHaveLength(1);
  });
});
