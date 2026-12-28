/** The Payments page of an organization in the app. */
export const paymentsPath = (organizationSlug: string): string =>
  `/app/organizations/${encodeURIComponent(organizationSlug)}/payments`;
