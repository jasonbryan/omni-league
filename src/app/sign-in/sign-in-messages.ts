import { ipLimitTitle } from '../../../convex/lib/ipRateLimit';
import { tooManyAttemptsMessage } from '../../../convex/lib/signInThrottle';
import { UNVERIFIED_REMOVAL_NOTICE } from '../../../convex/lib/unverifiedAccounts';
import type { SignInResult } from '../core/auth/password-auth';

export const MESSAGES = {
  emailEmpty: 'Enter your email address.',
  emailMalformed: 'Enter an email address like name@example.com.',
  passwordEmpty: 'Enter your password.',
  incorrectTitle: 'Email or password is incorrect.',
  incorrectDescription: 'Check both and try again.',
  throttledDescription:
    'Sign-in for this email address is paused after several incorrect passwords.',
  lockedTitle: 'Password sign-in is locked for this email address.',
  lockedDescription:
    'There have been too many incorrect attempts. Contact the Omni League team to unlock it.',
  rateLimitedTitle: ipLimitTitle,
  rateLimitedDescription: 'Several sign-ins came from this network in a short time.',
  unexpectedTitle: 'Sign-in could not be completed.',
  unexpectedDescription: 'Check your connection and try again.',
  offlineDescription: "Your details are still here. Try again when you're connected.",
  unverifiedTitle: 'Verify your email to sign in',
  unverifiedDescription: (email: string) =>
    `We sent a link to ${email} when you signed up. It can take a minute; check spam. Links work for 1 hour. Choose Resend email for a new one. ${UNVERIFIED_REMOVAL_NOTICE}`,
} as const;

export interface AlertText {
  title: string;
  description: string;
}

/** The per-address throttle, its hard limit, and the per-IP limit, as sign-in and the verification page show them; `null` for any other refusal. */
export function throttleAlert(result: Exclude<SignInResult, { ok: true }>): AlertText | null {
  if (result.error === 'throttled') {
    return {
      title: tooManyAttemptsMessage(result.retryAfterSeconds),
      description: MESSAGES.throttledDescription,
    };
  }
  if (result.error === 'locked') {
    return { title: MESSAGES.lockedTitle, description: MESSAGES.lockedDescription };
  }
  if (result.error === 'rate-limited') {
    return { title: MESSAGES.rateLimitedTitle, description: MESSAGES.rateLimitedDescription };
  }
  return null;
}
