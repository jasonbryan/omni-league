import { disputeResponseText } from './dispute-text';

describe('disputeResponseText', () => {
  const DUE = Date.parse('2026-12-21T04:59:59Z');
  const BEFORE = DUE - 1;
  const dispute = { needsResponse: true, respondBy: DUE };

  it('says by when to respond, and from that moment on that the response was due', () => {
    expect(disputeResponseText(dispute, BEFORE, 'America/Chicago')).toBe(
      'Respond in Stripe by Dec 20, 2026',
    );
    expect(disputeResponseText(dispute, DUE, 'America/Chicago')).toBe(
      'Response was due Dec 20, 2026',
    );
  });

  it('gives the date in the time zone of the viewer', () => {
    expect(disputeResponseText(dispute, BEFORE, 'Europe/London')).toBe(
      'Respond in Stripe by Dec 21, 2026',
    );
    const here = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(DUE);
    expect(disputeResponseText(dispute, BEFORE)).toBe(`Respond in Stripe by ${here}`);
  });

  it('gives no date where the bank of the payer gave none', () => {
    expect(disputeResponseText({ needsResponse: true }, BEFORE)).toBe('Respond in Stripe');
  });

  it('asks for nothing while the dispute is under review, whatever its date', () => {
    expect(disputeResponseText({ ...dispute, needsResponse: false }, BEFORE)).toBe(
      'Under review in Stripe',
    );
    expect(disputeResponseText({ needsResponse: false }, BEFORE)).toBe('Under review in Stripe');
  });
});
