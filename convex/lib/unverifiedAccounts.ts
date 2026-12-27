export const UNVERIFIED_ACCOUNT_LIFETIME_DAYS = 7;

export const UNVERIFIED_ACCOUNT_LIFETIME_MS =
  UNVERIFIED_ACCOUNT_LIFETIME_DAYS * 24 * 60 * 60 * 1000;

export const UNVERIFIED_REMOVAL_NOTICE = `Verify within ${UNVERIFIED_ACCOUNT_LIFETIME_DAYS} days of signing up, or the account is removed and you can sign up again.`;
