const NOT_IN_A_SINGLE_ADDRESS = /[,;<>()[\]:]/;

export function isSingleEmailAddress(value) {
  if (NOT_IN_A_SINGLE_ADDRESS.test(value)) return false;
  const parts = value.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  return local !== '' && /^[^.]+(\.[^.]+)+$/.test(domain);
}

export function supportEmailForContext(context, value) {
  if (context !== 'production') return { value: '' };
  if (value === undefined || value === '') {
    return { error: 'SUPPORT_EMAIL is not set; a production build needs the support contact' };
  }
  if (/['"`\\\s]/.test(value)) {
    return { error: 'SUPPORT_EMAIL must not contain quotes, backslashes, or whitespace' };
  }
  if (!isSingleEmailAddress(value)) {
    return { error: 'SUPPORT_EMAIL is not a single email address' };
  }
  return { value };
}
