import type { StripeAccountStatus } from '../stripe/gateway';

export interface DemoConnectedAccount {
  organizationSlug: string;
  account: StripeAccountStatus;
}

/** Marker ids that Stripe never returns. */
export const DEMO_CONNECTED_ACCOUNTS: readonly DemoConnectedAccount[] = [
  {
    organizationSlug: 'gulf-coast-sport-social',
    account: { id: 'acct_demo_gulf_coast', cardPaymentsActive: true, requirementsDue: [] },
  },
  {
    organizationSlug: 'saguaro-valley-softball',
    account: { id: 'acct_demo_saguaro', cardPaymentsActive: true, requirementsDue: [] },
  },
  {
    organizationSlug: 'rockport-sand-volleyball',
    account: {
      id: 'acct_demo_rockport',
      cardPaymentsActive: false,
      requirementsDue: ['identity.business_details.id_numbers', 'defaults.profile.business_url'],
    },
  },
];
