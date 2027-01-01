declare global {
  const __SUPPORT_EMAIL__: string;
}

export const SUPPORT_EMAIL: string = typeof __SUPPORT_EMAIL__ === 'string' ? __SUPPORT_EMAIL__ : '';
