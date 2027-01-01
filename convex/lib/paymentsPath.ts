export const paymentsPath = (organizationSlug: string): string =>
  `/app/organizations/${encodeURIComponent(organizationSlug)}/payments`;
