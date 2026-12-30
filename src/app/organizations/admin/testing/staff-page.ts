import { vi } from 'vitest';
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AdminArea } from '../admin-area';
import { AdminStaff } from '../admin-staff';
import { adminRoutes, COASTAL, GET_ADMIN_CONTEXT, openAdmin, text } from './admin-harness';
import { setBrowserOnline } from './offline-tab';
import { CAMPS, LEAGUES, MEMBERS, PENDING, TOURNAMENTS, TRAINING } from './staff-fixtures';

export const LIST_MEMBERS = 'memberships:listForOrganization';
export const LIST_PENDING = 'invites:listPending';
const STAFF_URL = `/app/organizations/${COASTAL.slug}/staff`;

const LISTS = {
  [LIST_MEMBERS]: MEMBERS as unknown,
  [LIST_PENDING]: PENDING as unknown,
  'leagues:listForAdmin': LEAGUES as unknown,
  'tournaments:listForOrganization': TOURNAMENTS as unknown,
  'camps:listForOrganization': CAMPS as unknown,
  'trainings:listForOrganization': TRAINING as unknown,
};

/** The Staff page with its panels. A list given as `undefined` stays unanswered. */
export async function openStaff({
  as: role = 'owner',
  at = '',
  lists = {},
  fakeTimeouts = false,
} = {}) {
  const routes = adminRoutes(AdminArea, [{ path: 'staff', component: AdminStaff }]);
  const o = await openAdmin(routes, STAFF_URL + at);
  // The harness navigates by itself, so the router has not yet asked for Back and Forward.
  TestBed.inject(Router).setUpLocationChangeListener();
  // The harness flush waits on a real setTimeout, which a faked one never fires.
  const flush = !fakeTimeouts
    ? o.flush
    : async () => {
        await o.harness.fixture.whenStable();
        await vi.advanceTimersByTimeAsync(0);
        await o.harness.fixture.whenStable();
      };
  o.acceptToken();
  o.subscription(GET_ADMIN_CONTEXT)!.emit({ ...COASTAL, role });
  await flush();
  const emit = async (name: string, value: unknown) => {
    o.subscription(name)!.emit(value);
    await flush();
  };
  for (const [name, value] of Object.entries({ ...LISTS, ...lists })) {
    if (value !== undefined) o.subscription(name)!.emit(value);
  }
  for (const sub of o.convex.activeSubscriptions) {
    if (sub.name === 'memberships:staffCount' || sub.name === 'invites:pendingCount') sub.emit(0);
  }
  await flush();

  const location = TestBed.inject(Location);
  const find = <E extends HTMLElement = HTMLElement>(selector: string) =>
    document.querySelector<E>(selector);
  const row = (id: string) => find(`[data-row="${id}"]`)!;
  const button = (name: string, inside: ParentNode = document) =>
    [...inside.querySelectorAll('button')].find((candidate) => text(candidate) === name);
  const call = (n: number) => o.convex.calls[n];
  return {
    ...o,
    flush,
    emit,
    find,
    row,
    button,
    call,
    calls: () => o.convex.calls.map(({ name, args }) => [name, args]),
    path: () => location.path(true).replace(STAFF_URL, ''),
    summary: (id: string) => text(row(id).querySelector('[data-slot="row-summary"]')),
    async press(control: HTMLElement | null | undefined) {
      control!.focus();
      control!.click();
      await flush();
    },
    async openRow(id: string) {
      row(id).focus();
      row(id).click();
      await flush();
    },
    async back() {
      location.back();
      await flush();
      await flush();
    },
    async forward() {
      location.forward();
      await flush();
      await flush();
    },
    async escape() {
      const target = document.activeElement ?? document.body;
      const init = { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true };
      target.dispatchEvent(new KeyboardEvent('keydown', init));
      await flush();
    },
    async resolve(n: number, value: unknown = null) {
      call(n).resolve(value);
      await flush();
    },
    async reject(n: number, failure: unknown) {
      call(n).reject(failure as Error);
      await flush();
    },
    async online(isOnline: boolean) {
      setBrowserOnline(isOnline);
      await flush();
    },
  };
}

export type StaffPage = Awaited<ReturnType<typeof openStaff>>;

/** A panel that a test leaves open would stay in the document, and hide the next page from its reader. */
export function clearOverlays(): void {
  document.querySelector('.cdk-overlay-container')?.replaceChildren();
}
