import { DOCUMENT } from '@angular/common';
import { DestroyRef, InjectionToken, inject } from '@angular/core';
import { Router } from '@angular/router';
import type { FunctionArgs } from 'convex/server';
import { isPaymentRefusal } from '../../../convex/lib/paymentRefusal';
import { api, injectAction } from '../core/data/convex';

export const REPLACE_PAGE = new InjectionToken<(url: string) => void>('REPLACE_PAGE', {
  factory: () => {
    const document = inject(DOCUMENT);
    return (url) => {
      document.location.replace(url);
    };
  },
});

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
