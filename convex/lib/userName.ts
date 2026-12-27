// Imports nothing, so the app can import it.

export const MAX_USER_NAME_LENGTH = 100;

export type UserNameProblem = 'empty' | 'tooLong';

export function checkUserName(
  name: string,
): { ok: true; name: string } | { ok: false; code: UserNameProblem } {
  const trimmed = name.trim();
  if (trimmed === '') return { ok: false, code: 'empty' };
  if (trimmed.length > MAX_USER_NAME_LENGTH) return { ok: false, code: 'tooLong' };
  return { ok: true, name: trimmed };
}

function isHighSurrogate(unit: number): boolean {
  return unit >= 0xd800 && unit <= 0xdbff;
}

function capped(name: string): string {
  let cut = name.slice(0, MAX_USER_NAME_LENGTH);
  if (cut.length > 0 && isHighSurrogate(cut.charCodeAt(cut.length - 1))) cut = cut.slice(0, -1);
  return cut.trimEnd();
}

/**
 * Google's name can be blank or long, and a refusal would leave its owner with no way to sign up,
 * so the name is made to pass `checkUserName` instead.
 */
export function nameForNewAccount(name: string, email: string): string {
  const trimmed = name.trim();
  const fallback = (email.split('@')[0] ?? '').trim();
  return capped(trimmed === '' ? fallback : trimmed);
}
