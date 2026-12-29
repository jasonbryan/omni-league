import { text } from '../organizations/admin/testing/admin-harness';
import { openLoadingTeamPayment, SHARKS, TEAM_URL } from './testing/team-payment-harness';

const reason = (kind: string, words: string) => ({ kind, text: words });
const NEEDS_TWO = reason('players', 'Needs 2 more players');
const DUE = reason('team_price_due', 'Team price due');

const withConfirmation = (confirmed: boolean, reasons: object[]) => ({
  ...SHARKS,
  confirmation: { confirmed, reasons },
});

describe('TeamConfirmationStatus on the team page', () => {
  const open = (team: object) => openLoadingTeamPayment('', team);
  type Opened = Awaited<ReturnType<typeof open>>;

  const block = ({ page }: Opened) =>
    page.querySelector<HTMLElement>('[data-testid="team-confirmation"]');
  const reasons = (o: Opened) => [...block(o)!.querySelectorAll('li')].map((li) => text(li));

  it('reads Confirmed alone for a confirmed team', async () => {
    const o = await open(withConfirmation(true, []));
    expect(text(block(o))).toBe('Confirmed');
    expect(block(o)!.querySelector('ul, a')).toBeNull();
  });

  it('gives each reason in order, before the team payment', async () => {
    const o = await open(withConfirmation(false, [NEEDS_TWO, DUE]));
    expect(text(block(o)!.querySelector('[data-slot="badge"]'))).toBe('Not confirmed');
    expect(reasons(o)).toEqual(['Needs 2 more players', 'Team price due']);
    const payment = o.page.querySelector('[data-testid="team-payment"]')!;
    expect(
      block(o)!.compareDocumentPosition(payment) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('links only the missing players, to the invite form of this page', async () => {
    const o = await open(withConfirmation(false, [NEEDS_TWO, DUE]));
    const links = [...block(o)!.querySelectorAll('a')];
    expect(links.map((a) => [text(a), a.getAttribute('href')])).toEqual([
      ['Needs 2 more players', `${TEAM_URL}#invite`],
    ]);
  });

  it('opens the invite panel from the missing players, and Close returns focus to them', async () => {
    const o = await open(withConfirmation(false, [NEEDS_TWO]));
    const link = block(o)!.querySelector('a')!;
    link.click();
    await o.flush();
    const panel = document.querySelector('#invite-form')!;
    expect(panel.querySelector('#email')).not.toBeNull();
    panel
      .closest('hlm-sheet-content')!
      .querySelector<HTMLButtonElement>('button[aria-label="Close"]')!
      .click();
    await o.flush();
    expect(document.querySelector('#invite-form')).toBeNull();
    expect(document.activeElement).toBe(link);
  });

  it('closed after a teammate joined and the link went, moves focus to Invite players', async () => {
    const o = await open(withConfirmation(false, [NEEDS_TWO]));
    block(o)!.querySelector('a')!.click();
    await o.flush();
    o.subscription('teams:getForMember')!.emit(withConfirmation(true, []));
    await o.flush();
    document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    await o.flush();
    expect(document.querySelector('#invite-form')).toBeNull();
    expect(text(document.activeElement)).toBe('Invite players');
  });

  it('shows the words of a reason this version does not know', async () => {
    const o = await open(withConfirmation(false, [reason('later_kind', 'Waiver missing')]));
    expect(reasons(o)).toEqual(['Waiver missing']);
  });

  it('changes inside one live region, so the change is announced', async () => {
    const o = await open(withConfirmation(false, [reason('players', 'Needs 1 more player')]));
    const region = block(o)!;
    expect(region.getAttribute('role')).toBe('status');

    o.subscription('teams:getForMember')!.emit(withConfirmation(true, []));
    await o.flush();

    expect(block(o)).toBe(region);
    expect(text(region)).toBe('Confirmed');
  });

  it('gives a tournament team its reasons', async () => {
    const o = await open({
      ...withConfirmation(false, [NEEDS_TWO, DUE]),
      league: undefined,
      season: undefined,
      tournament: { name: 'Beach Open', slug: 'beach-open' },
    });
    expect(text(block(o)!.querySelector('[data-slot="badge"]'))).toBe('Not confirmed');
    expect(reasons(o)).toEqual(['Needs 2 more players', 'Team price due']);
  });

  it('is absent when the answer has no confirmation, as for a teammate', async () => {
    const o = await open({
      ...SHARKS,
      viewerIsCaptain: false,
      viewerCanManage: false,
      hasTeamPayment: undefined,
    });
    expect(text(o.page.querySelector('h1'))).toBe('Sand Sharks');
    expect(block(o)).toBeNull();
  });
});
