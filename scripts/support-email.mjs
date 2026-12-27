// The support contact ships in the public bundle as `__SUPPORT_EMAIL__`. Only a Netlify
// production build shows one, so previews and local builds never point users at an address the
// owner has not set up.

const NOT_IN_A_SINGLE_ADDRESS = /[,;<>()[\]:]/;

/** @param {string} value */
export function isSingleEmailAddress(value) {
  if (NOT_IN_A_SINGLE_ADDRESS.test(value)) return false;
  const parts = value.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  return local !== '' && /^[^.]+(\.[^.]+)+$/.test(domain);
}

/**
 * Never puts the value in an error, because it has not passed the checks.
 * @param {string | undefined} context Netlify's CONTEXT
 * @param {string | undefined} value SUPPORT_EMAIL
 * @returns {{ value: string } | { error: string }}
 */
export function supportEmailForContext(context, value) {
  if (context !== 'production') return { value: '' };
  if (value === undefined || value === '') {
    return { error: 'SUPPORT_EMAIL is not set; a production build needs the support contact' };
  }
  // Compiled in as a JS string literal, as CONVEX_URL is (code-injection guard).
  if (/['"`\\\s]/.test(value)) {
    return { error: 'SUPPORT_EMAIL must not contain quotes, backslashes, or whitespace' };
  }
  if (!isSingleEmailAddress(value)) {
    return { error: 'SUPPORT_EMAIL is not a single email address' };
  }
  return { value };
}
