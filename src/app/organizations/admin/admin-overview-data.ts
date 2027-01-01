import { Injectable, inject } from '@angular/core';
import { api, injectQuery, skipToken } from '../../core/data/convex';
import { AdminContext } from './admin-context';

@Injectable()
export class AdminOverviewData {
  private readonly context = inject(AdminContext);

  readonly attention = injectQuery(api.organizations.getAttention, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  readonly openSeasons = injectQuery(api.seasons.listOpenForOrganization, () => ({
    orgSlug: this.context.slug(),
  }));
}
