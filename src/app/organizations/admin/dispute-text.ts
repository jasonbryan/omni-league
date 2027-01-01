import type { FunctionReturnType } from 'convex/server';
import type { api } from '../../core/data/convex';
import { formatDay } from './format-day';

export type OpenDispute = FunctionReturnType<typeof api.payments.openDisputes>['disputes'][number];

export function disputeResponseText(
  { needsResponse, respondBy }: Pick<OpenDispute, 'needsResponse' | 'respondBy'>,
  nowMs: number,
  timeZone?: string,
): string {
  if (!needsResponse) return 'Under review in Stripe';
  if (respondBy === undefined) return 'Respond in Stripe';
  const day = formatDay(respondBy, timeZone);
  return respondBy > nowMs ? `Respond in Stripe by ${day}` : `Response was due ${day}`;
}
