import type { OfflineQuote, OfflineRefusal } from '../mark-offline-text';

export type { OfflineQuote };

export const OFFLINE_QUOTE = 'payments:offlineQuote';
export const MARK_OFFLINE = 'payments:markOffline';

export const offlineQuote = (more: Partial<OfflineQuote> = {}): OfflineQuote => ({
  name: 'Sand Sharks',
  priceCents: 40_000,
  feeCents: 2_000,
  refusal: null,
  viewerIsOrgAdmin: false,
  ...more,
});

export const refusedQuote = (name: string, refusal: OfflineRefusal): OfflineQuote =>
  offlineQuote({ name, refusal });
