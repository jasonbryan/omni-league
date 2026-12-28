import { DOCUMENT } from '@angular/common';
import { DestroyRef, InjectionToken, inject } from '@angular/core';
import { Router } from '@angular/router';
import type { FunctionArgs } from 'convex/server';
import { isPaymentRefusal } from '../../../convex/lib/paymentRefusal';
import { api, injectAction } from '../core/data/convex';

/** A token so unit tests can observe it. */
export const REPLACE_PAGE = new InjectionToken<(url: string) => void>('REPLACE_PAGE', {
  factory: () => {
    const document = inject(DOCUMENT);
    return (url) => {
      document.location.replace(url);
    };
  },
});

/**
 * Opens Checkout as the last step of a form whose change is already saved. The finished form is replaced in history,
 * so Back returns to the page before it. When Checkout does not open, the payer goes to `payLaterUrl`, where the payment
 * is still due, or to the same page without the query when nothing is. A payer who has left the form stays where they
 * are. Resolves to whether the page is leaving for Checkout.
 */
export function injectCheckoutAfterForm(): (
  target: FunctionArgs<typeof api.payments.start>,
  payLaterUrl: string,
) => Promise<boolean> {
  const startPayment = injectAction(api.payments.start);
  const replacePage = inject(REPLACE_PAGE);
  const router = inject(Router);
  const form = inject(DestroyRef);
  return async (target, payLaterUrl) => {
    if (form.destroyed) return false;
    let checkout: { url: string };
    try {
      checkout = await startPayment.run(target);
    } catch (error) {
      if (form.destroyed) return false;
      const [finishedUrl] = payLaterUrl.split('?');
      const nothingDue = isPaymentRefusal(error, 'already_paid');
      await router.navigateByUrl(nothingDue ? finishedUrl : payLaterUrl, { replaceUrl: true });
      return false;
    }
    if (form.destroyed) return false;
    replacePage(checkout.url);
    return true;
  };
}
