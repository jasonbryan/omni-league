import { ChangeDetectionStrategy, Component, viewChild } from '@angular/core';
import { Elsewhere, openAdmin } from '../../organizations/admin/testing/admin-harness';
import { MarkOfflineDialog, type MarkOfflineOutcome } from '../mark-offline-dialog';
import type { MarkOfflineTarget } from '../mark-offline-text';
import { OFFLINE_QUOTE, type OfflineQuote } from './offline-quote';

@Component({
  selector: 'app-mark-offline-host',
  imports: [MarkOfflineDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-mark-offline-dialog
    organizationSlug="gulf-coast-sport-social"
    program="season"
    (dismissed)="outcomes.push($event)"
  />`,
})
class Host {
  readonly dialog = viewChild.required(MarkOfflineDialog);
  readonly outcomes: MarkOfflineOutcome[] = [];
}

/** Opens the dialog on a page of its own, with the fee unanswered unless a quote is given. */
export async function openMarkOffline(target: MarkOfflineTarget, quote?: OfflineQuote) {
  const o = await openAdmin(
    [
      { path: 'host', component: Host },
      { path: '**', component: Elsewhere },
    ],
    '/host',
  );
  o.acceptToken();
  await o.flush();
  const host = o.harness.routeDebugElement!.componentInstance as Host;
  host.dialog().open(target);
  await o.flush();
  const answer = async (next: OfflineQuote) => {
    o.subscription(OFFLINE_QUOTE)!.emit(next);
    await o.flush();
  };
  if (quote) await answer(quote);
  return { ...o, answer, outcomes: host.outcomes };
}
