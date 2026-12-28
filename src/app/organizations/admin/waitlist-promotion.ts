import { ElementRef, Injector, afterNextRender, inject, signal, type Signal } from '@angular/core';
import { ConvexError } from 'convex/values';
import { isPaymentRefusal } from '../../../../convex/lib/paymentRefusal';
import { ConvexOfflineError, injectOnline } from '../../core/data/convex';
import type { AdminAlert } from './admin-alert';
import type { AdminOfflineAlert } from './admin-offline-alert';
import type { AlertText } from './alert-text';
import { feeLimitIn, feeLimitText } from './billed-fee-limit-text';
import { billingPauseText } from './platform-bill-text';

export type PromotionResult =
  | { kind: 'promoted'; text: AlertText }
  | { kind: 'refused'; text: AlertText; supportSettles: boolean }
  | { kind: 'offline'; description: string };

interface Promotion<EntryId> {
  entryId: EntryId;
  name: string;
  /** Why this row cannot be promoted now, which is shown without asking the server. */
  blocked?: string | undefined;
  /** Read once the place is given, so it names the program as it is then. */
  promotedDescription: () => string;
}

export interface WaitlistPromotion<EntryId> {
  readonly online: Signal<boolean>;
  readonly promoting: Signal<EntryId | null>;
  readonly result: Signal<PromotionResult | null>;
  promote(promotion: Promotion<EntryId>): Promise<void>;
}

interface Refusal {
  description: string;
  supportSettles: boolean;
}

/** Only the message of a refusal worded for the organizer is shown: any other failure's message is server detail. */
function refusalOf(error: unknown, name: string, codes: readonly string[]): Refusal | null {
  if (!(error instanceof ConvexError)) return null;
  const data: unknown = error.data;
  if (typeof data !== 'object' || data === null) return null;
  const { code, message, organizationName, unconfirmed } = data as Record<string, unknown>;
  if (isPaymentRefusal(error, 'payments_unavailable') && typeof organizationName === 'string') {
    return {
      description: `${organizationName} isn't taking payments right now, so ${name} can't be given a place.`,
      supportSettles: false,
    };
  }
  return codes.includes(code as string) && typeof message === 'string'
    ? { description: message, supportSettles: unconfirmed === true }
    : null;
}

/** Promote acts at once, with no confirmation: it only gives the person the place they waited for, and the result says what happened. */
export function injectWaitlistPromotion<EntryId extends string>(options: {
  send: (entryId: EntryId) => Promise<unknown>;
  refusalCodes: readonly string[];
  resultAlert: () => AdminAlert | AdminOfflineAlert | undefined;
  /** Takes focus when there is no result alert to take it. */
  headingSelector: string;
  /** The Payments page; `null` for a viewer who is not an org admin. */
  payBillHref: () => string | null;
}): WaitlistPromotion<EntryId> {
  const injector = inject(Injector);
  const host = inject<ElementRef<HTMLElement>>(ElementRef);
  const online = injectOnline();
  const promoting = signal<EntryId | null>(null);
  const result = signal<PromotionResult | null>(null);

  /** The result takes focus: after a promotion the row and its button are gone. */
  function show(shown: PromotionResult): void {
    result.set(shown);
    afterNextRender(
      () => {
        const alert = options.resultAlert();
        if (alert) alert.focus();
        else host.nativeElement.querySelector<HTMLElement>(options.headingSelector)?.focus();
      },
      { injector },
    );
  }

  function showOffline(name: string): void {
    show({
      kind: 'offline',
      description: `${name} is still waiting. Try again when you’re connected.`,
    });
  }

  function showRefused(
    name: string,
    reason: Omit<AlertText, 'title'>,
    supportSettles = false,
  ): void {
    const text = { title: `${name} could not be given a place.`, ...reason };
    show({ kind: 'refused', text, supportSettles });
  }

  async function promote({
    entryId,
    name,
    blocked,
    promotedDescription,
  }: Promotion<EntryId>): Promise<void> {
    if (promoting() !== null) return;
    if (!online()) {
      showOffline(name);
      return;
    }
    if (blocked !== undefined) {
      showRefused(name, { description: blocked });
      return;
    }
    result.set(null);
    promoting.set(entryId);
    try {
      await options.send(entryId);
      show({
        kind: 'promoted',
        text: { title: `${name} has a place.`, description: promotedDescription() },
      });
    } catch (error) {
      const paused = billingPauseText(error, options.payBillHref());
      if (error instanceof ConvexOfflineError) showOffline(name);
      else if (paused !== null) showRefused(name, paused);
      else if (isPaymentRefusal(error, 'billed_fee_cap')) {
        showRefused(name, feeLimitText(feeLimitIn(error), options.payBillHref()));
      } else {
        const refusal = refusalOf(error, name, options.refusalCodes);
        const description = refusal?.description ?? 'Check your connection and try again.';
        showRefused(name, { description }, refusal?.supportSettles);
      }
    } finally {
      promoting.set(null);
    }
  }

  return { online, promoting, result, promote };
}
