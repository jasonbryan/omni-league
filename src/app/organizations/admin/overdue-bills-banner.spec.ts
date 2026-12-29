import { text } from './testing/admin-harness';
import { setBrowserOnline } from './testing/offline-view';
import { openOverduePage, OVERDUE_PAGES, type OverdueBills } from './testing/overdue-bills-harness';
import { ONE_OVERDUE } from './testing/payments-harness';

describe.each(OVERDUE_PAGES)('the overdue bills banner on $name', ({ url, heading, answers }) => {
  let o: Awaited<ReturnType<typeof openOverduePage>>;

  async function open(overdueBills: OverdueBills, role?: 'admin') {
    o = await openOverduePage(url, overdueBills, role);
  }
  const banner = () => o.banner();
  const h1 = () => o.h1();
  const answer = (overdueBills: OverdueBills) => o.answerContext(overdueBills);

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('is absent with no overdue bill', async () => {
    await open(undefined);
    expect(text(h1())).toBe(heading);
    expect(banner()).toBeNull();
    expect(text(o.page)).not.toContain('past due');
  });

  it('names one bill and its amount above the page’s heading, before any other answer', async () => {
    await open(ONE_OVERDUE);
    const status = banner()!.querySelector('[role="status"]')!;
    const link = status.querySelector('a')!;
    expect(text(link)).toBe('View and pay (new tab)');
    expect(link.href).toBe(ONE_OVERDUE.hostedInvoiceUrl);
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(text(document.getElementById(link.getAttribute('aria-describedby')!))).toBe(
      'Your platform bill of $12.00 is past due.',
    );
    expect(text(status)).toContain(
      'Pay it to publish seasons and tournaments, and to add people where joining is free.',
    );
    expect(status.compareDocumentPosition(h1())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(document.activeElement).toBe(document.body);
  });

  it('counts two, and has no link when the oldest has none', async () => {
    await open({ count: 2, amountCents: 3_000 });
    expect([...banner()!.querySelectorAll('p')].map((line) => text(line))).toEqual([
      '2 platform bills are past due, $30.00 in all.',
      'Pay them to publish seasons and tournaments, and to add people where joining is free.',
    ]);
    expect(banner()!.querySelector('a')).toBeNull();
  });

  it('asks an admin to find an owner to pay, with no link', async () => {
    await open({ count: 1, amountCents: 1_200 }, 'admin');
    expect([...banner()!.querySelectorAll('p')].map((line) => text(line))).toEqual([
      'Your platform bill of $12.00 is past due.',
      'Ask an owner to pay it. Until then, nobody can publish seasons and tournaments, or add people where joining is free.',
    ]);
    expect(banner()!.querySelector('a, button')).toBeNull();
  });

  it('never tells an owner to ask an owner, even with no link to pay on', async () => {
    await open({ count: 1, amountCents: 1_200 });
    expect(text(banner())).not.toContain('Ask an owner');
  });

  it('opens the new link once it has changed, and keeps focus on it', async () => {
    await open(ONE_OVERDUE);
    const link = banner()!.querySelector('a')!;
    link.focus();
    await answer({ ...ONE_OVERDUE, hostedInvoiceUrl: 'https://invoice.example.test/renewed' });
    expect(banner()!.querySelector('a')!.href).toBe('https://invoice.example.test/renewed');
    expect(document.activeElement).toBe(link);
  });

  it.each([
    { what: 'the bill is paid', after: undefined },
    { what: 'the next bill has no link', after: { count: 1, amountCents: 1_800 } },
  ])('moves focus from the link to the heading when $what', async ({ after }) => {
    await open(ONE_OVERDUE);
    banner()!.querySelector('a')!.focus();
    await answer(after);
    expect(banner()?.querySelector('a') ?? null).toBeNull();
    expect(document.activeElement).toBe(h1());
  });

  it('leaves focus alone when the bill is paid while the user is elsewhere', async () => {
    await open(ONE_OVERDUE);
    const menu = o.page.querySelector<HTMLElement>('nav a, button')!;
    menu.focus();
    await answer(undefined);
    expect(banner()).toBeNull();
    expect(document.activeElement).toBe(menu);
  });

  it('keeps its last answer offline', async () => {
    await open(ONE_OVERDUE);
    for (const [name, value] of Object.entries(answers)) o.convex.answerEvery(name, value);
    await o.flush();
    setBrowserOnline(false);
    await o.flush();
    expect(text(h1())).toBe(heading);
    expect(text(banner())).toContain('Your platform bill of $12.00 is past due.');
  });
});
