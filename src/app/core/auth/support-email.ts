declare global {
  const __SUPPORT_EMAIL__: string;
}

/** The support contact, set only in a Netlify production build (`scripts/support-email.mjs`); empty means hide it. */
export const SUPPORT_EMAIL: string = typeof __SUPPORT_EMAIL__ === 'string' ? __SUPPORT_EMAIL__ : '';
