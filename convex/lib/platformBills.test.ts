import { expect, test } from 'vitest';
import type { Doc } from '../_generated/dataModel';
import { platformBillView } from './platformBills';

test.each(['open', 'past_due'] as const)(
  'platformBillView holds the invoice link of a bill that is %s only for someone who may pay',
  (status) => {
    const hostedInvoiceUrl = 'https://invoice.example.test/in_1';
    const bill = { period: '2030-04', amountCents: 1_200, status, hostedInvoiceUrl, dueAt: 1 };
    const viewFor = (mayPay: boolean) => platformBillView(bill as Doc<'platformBills'>, mayPay);
    expect(viewFor(true)).toMatchObject({ status: 'open', dueAt: 1, hostedInvoiceUrl });
    expect(viewFor(false)).toMatchObject({ status: 'open', dueAt: 1, hostedInvoiceUrl: null });
  },
);
