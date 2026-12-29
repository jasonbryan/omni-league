import { text } from './testing/admin-harness';
import {
  ACTIVE,
  DETAILS_DUE,
  DISCONNECTED,
  NOT_CONNECTED,
  openPayments,
  PAID_BILL,
  PAST_DUE_BILL,
  RESTRICTED,
} from './testing/payments-harness';

const START = 'stripeConnect:startOnboarding';
const ASK_TO_CONNECT = 'Ask an owner to connect Stripe.';
const ASK_TO_FINISH = 'Ask an owner to finish the setup.';
const ASK_TO_PAY = 'Ask an owner to pay it.';
const BILL_WITHOUT_LINK = { ...PAST_DUE_BILL, hostedInvoiceUrl: null };

describe('AdminPayments: what only an owner does', () => {
  let o: Awaited<ReturnType<typeof openPayments>>;
  const main = () => o.page.querySelector<HTMLElement>('main')!;
  const buttons = () => [...main().querySelectorAll('button')].map((button) => text(button));
  const starts = () => o.convex.calls.filter(({ name }) => name === START);

  it.each([
    { state: 'no account', account: NOT_CONNECTED, control: 'Connect Stripe', ask: ASK_TO_CONNECT },
    {
      state: 'a disconnected account',
      account: DISCONNECTED,
      control: 'Connect Stripe',
      ask: ASK_TO_CONNECT,
    },
    { state: 'setup begun', account: DETAILS_DUE, control: 'Continue setup', ask: ASK_TO_FINISH },
    {
      state: 'a restricted account',
      account: RESTRICTED,
      control: 'Continue setup',
      ask: ASK_TO_FINISH,
    },
  ])(
    '$state: an owner gets "$control", an admin reads "$ask"',
    async ({ account, control, ask }) => {
      o = await openPayments(account);
      expect(buttons()).toContain(control);
      expect(text(main())).not.toContain('Ask an owner');
      await o.answerContextAs('admin');
      expect(buttons()).toEqual([]);
      expect(text(main())).toContain(ask);
    },
  );

  it('asks an admin for nothing while the account takes payments', async () => {
    o = await openPayments(ACTIVE, { role: 'admin' });
    expect(text(main())).toContain('Ready to take payments');
    expect(text(main())).not.toContain('Ask an owner');
  });

  it('?stripe=refresh starts no onboarding for an admin', async () => {
    o = await openPayments(DETAILS_DUE, { query: '?stripe=refresh', role: 'admin' });
    expect(starts()).toEqual([]);
    expect(main().querySelector('[role="alert"]')).toBeNull();
  });

  it('shows an admin the amount and the due date of a bill, and whom to ask to pay it', async () => {
    o = await openPayments(ACTIVE, {
      role: 'admin',
      platformBills: [BILL_WITHOUT_LINK, PAID_BILL],
    });
    const [pastDue, paid] = main().querySelectorAll(
      '[aria-labelledby="platform-bills-heading"] li',
    );
    expect(text(pastDue)).toBe(
      `November 2026 Past due · Was due Dec 15, 2026 $12.00 ${ASK_TO_PAY}`,
    );
    expect(text(paid)).not.toContain('Ask an owner');
    expect(pastDue.querySelector('a, button')).toBeNull();
  });

  it('never tells an owner to ask an owner, even over a bill with no link to pay on', async () => {
    o = await openPayments(ACTIVE, {
      platformBills: [BILL_WITHOUT_LINK],
      overdueBills: { count: 1, amountCents: 1_200 },
    });
    expect(text(main())).toContain('Past due');
    expect(text(main())).not.toContain('Ask an owner');
  });
});
