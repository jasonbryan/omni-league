import { AdminArea } from '../admin-area';
import type { AdminOrganization } from '../admin-context';
import { AdminOverview } from '../admin-overview';
import { AdminPayments } from '../admin-payments';
import {
  adminRoutes,
  COASTAL,
  COASTAL_LOCATIONS,
  GET_ADMIN_CONTEXT,
  LIST_FOR_ADMIN,
  openAdmin,
} from './admin-harness';
import {
  ACTIVE,
  CONFIGURED,
  FEES,
  NEXT_BILL,
  NO_DISPUTES,
  OPEN_DISPUTES,
  PAST_DUE_BILL,
  PAYMENTS,
  PLATFORM_BILLS,
  STATUS,
} from './payments-harness';

export type OverdueBills = AdminOrganization['overdueBills'];

const ROUTES = adminRoutes(AdminArea, [
  { path: '', component: AdminOverview },
  { path: 'payments', component: AdminPayments },
]);
const BASE = `/app/organizations/${COASTAL.slug}`;
const NONE = { total: 0, capped: false };

/** The pages with the banner, and an answer for each query they ask after the first. */
export const OVERDUE_PAGES = [
  {
    name: 'the Overview',
    url: BASE,
    heading: 'Overview',
    answers: {
      [LIST_FOR_ADMIN]: COASTAL_LOCATIONS,
      'leagues:publishedCount': 1,
      'leagues:draftCount': 1,
      'memberships:staffCount': 2,
      'organizations:getAttention': {
        draftSeasons: { items: [], ...NONE },
        leaguesWithoutSeason: {
          items: [{ leagueId: 'lg_0', name: 'Coed 7v7 Rec', slug: 'coed-7v7-rec' }],
          total: 1,
          capped: false,
        },
        pendingInvites: { soonest: [], ...NONE },
        disputedPayments: NONE,
      },
      'seasons:listOpenForOrganization': [],
    },
  },
  {
    name: 'the Payments page',
    url: `${BASE}/payments`,
    heading: 'Payments',
    answers: {
      [CONFIGURED]: PAYMENTS,
      [STATUS]: ACTIVE,
      [OPEN_DISPUTES]: NO_DISPUTES,
      [NEXT_BILL]: FEES,
      [PLATFORM_BILLS]: [PAST_DUE_BILL],
    },
  },
] as const;

/** Opens the page with its other queries unanswered. */
export async function openOverduePage(
  url: string,
  overdueBills: OverdueBills,
  role: AdminOrganization['role'] = 'owner',
) {
  const o = await openAdmin(ROUTES, url);
  const answerContext = async (bills: OverdueBills) => {
    o.subscription(GET_ADMIN_CONTEXT)!.emit({ ...COASTAL, role, overdueBills: bills });
    await o.flush();
  };
  o.acceptToken();
  await answerContext(overdueBills);
  const main = o.page.querySelector('main')!;
  return {
    ...o,
    answerContext,
    banner: () => main.querySelector<HTMLElement>('app-overdue-bills-banner'),
    h1: () => main.querySelector<HTMLElement>('h1')!,
  };
}
