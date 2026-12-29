import type { OfflineQuote, OfflineRefusal } from '../mark-offline-text';

export type { OfflineQuote };

export const OFFLINE_QUOTE = 'payments:offlineQuote';
export const MARK_OFFLINE = 'payments:markOffline';

type Viewer = OfflineQuote['viewer'];

export const OWNER: Viewer = { viewsPayments: true, mayConnect: true, mayPay: true };
export const ADMIN: Viewer = { viewsPayments: true, mayConnect: false, mayPay: false };
export const MANAGER: Viewer = { viewsPayments: false, mayConnect: false, mayPay: false };

export const offlineQuote = (more: Partial<OfflineQuote> = {}): OfflineQuote => ({
  name: 'Sand Sharks',
  priceCents: 40_000,
  feeCents: 2_000,
  refusal: null,
  viewer: MANAGER,
  ...more,
});

export const refusedQuote = (name: string, refusal: OfflineRefusal): OfflineQuote =>
  offlineQuote({ name, refusal });
