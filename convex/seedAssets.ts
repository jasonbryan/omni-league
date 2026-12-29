import { DEMO_LOGOS } from './seedLogoData';

export const DEMO_LOGO_TYPE = 'image/webp';

export const DEMO_LOGO_SLUGS: readonly string[] = Object.keys(DEMO_LOGOS);

export function demoLogoBytes(slug: string): Uint8Array {
  const logo = DEMO_LOGOS[slug];
  if (!logo) throw new Error(`no demo logo for ${slug}`);
  return Uint8Array.from(atob(logo.webpBase64), (char) => char.charCodeAt(0));
}
