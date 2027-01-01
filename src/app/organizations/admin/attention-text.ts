export interface AttentionTotal {
  total: number;
  capped: boolean;
}

interface AttentionTotals {
  draftSeasons: AttentionTotal;
  leaguesWithoutSeason: AttentionTotal;
  pendingInvites: AttentionTotal;
  disputedPayments?: AttentionTotal;
}

export function attentionCount(
  attention: AttentionTotals,
): { shown: string; spoken: string } | null {
  const disputes = attention.disputedPayments?.total ?? 0;
  const total =
    attention.draftSeasons.total +
    attention.leaguesWithoutSeason.total +
    (attention.pendingInvites.total > 0 ? 1 : 0) +
    (disputes > 0 ? 1 : 0);
  if (total === 0) return null;
  if (attention.draftSeasons.capped) {
    return { shown: `${total}+`, spoken: `more than ${total} items` };
  }
  if (attention.leaguesWithoutSeason.capped) {
    return { shown: `${total}+`, spoken: `${total} or more items` };
  }
  return { shown: String(total), spoken: `${total} ${total === 1 ? 'item' : 'items'}` };
}

export const CHECKED_LEAGUES_TEXT = 'Only the first 100 published leagues are checked.';

export function moreItemsText({ total, capped }: AttentionTotal, shown: number): string | null {
  const more = total - shown;
  return more > 0 ? `and ${more}${capped ? '+' : ''} more` : null;
}

export function invitesPendingText({ total, capped }: AttentionTotal): string {
  if (total === 1 && !capped) return '1 staff invite is pending';
  return `${total}${capped ? '+' : ''} staff invites are pending`;
}

export function disputedPaymentsText({ total, capped }: AttentionTotal): string {
  if (total === 1 && !capped) return '1 payment is disputed';
  return `${total}${capped ? '+' : ''} payments are disputed`;
}

export function inviteExpiryText(expiresAt: number, nowMs: number, timeZone?: string): string {
  const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone }).format(
    expiresAt,
  );
  return `${expiresAt <= nowMs ? 'expired' : 'expires'} ${day}`;
}
