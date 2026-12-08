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
  lockedResetDescription: 'There have been too many incorrect attempts.',
  forgotPassword: 'Forgot password?',
  resetLink: 'Reset your password',
  lockedResetTail: 'to unlock it.',
  throttledResetTail: 'to sign in now.',
  rateLimitedTitle: ipLimitTitle,
  rateLimitedDescription: 'Several sign-ins came from this network in a short time.',
  unexpectedTitle: 'Sign-in could not be completed.',
  unexpectedDescription: 'Check your connection and try again.',
  offlineDescription: "Your details are still here. Try again when you're connected.",
  googleHint: 'If you signed up with Google, use Continue with Google.',
  googleNoAccountTitle: 'No account uses this Google address.',
  googleNoAccountLink: 'Create one first',
  googlePasswordAccountTitle: 'This email already has a password account.',
  googlePasswordAccountDescription: 'Sign in with your password.',
  googleEmailNotVerifiedTitle: 'Google has not verified this email address.',
  googleEmailNotVerifiedLead: 'Use another Google account, or',
  googleEmailNotVerifiedLink: 'create an account with a password',
  googleFailedTitle: "Google sign-in didn't work.",
  googleFailedDescription: 'Try again.',
  unverifiedTitle: 'Verify your email to sign in',
  unverifiedDescription: (email: string) =>
    `We sent a link to ${email} when you signed up. It can take a minute; check spam. Links work for 1 hour. Choose Resend email for a new one. ${UNVERIFIED_REMOVAL_NOTICE}`,
} as const;

export interface AlertText {
  title: string;
  description: string;
}

/** A reset clears the address's throttle, so these alerts offer one while reset email can be sent. */
export interface ResettableAlert extends AlertText {
  reset: { description: string; tail: string };
}

export function resetAlert(result: Exclude<SignInResult, { ok: true }>): ResettableAlert | null {
  const alert = throttleAlert(result);
  if (alert === null) return null;
  if (result.error === 'locked') {
    return {
      ...alert,
      reset: { description: MESSAGES.lockedResetDescription, tail: MESSAGES.lockedResetTail },
    };
  }
  if (result.error === 'throttled') {
    return {
      ...alert,
      reset: { description: alert.description, tail: MESSAGES.throttledResetTail },
    };
  }
  return null;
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
