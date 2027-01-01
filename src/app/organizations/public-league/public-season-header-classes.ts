import { CRUMB_BOX, LEAGUE_HEADING } from './public-league-header-classes';

export const SEASON_CRUMB_LINK = `${CRUMB_BOX} hover:underline`;

export const SEASON_CRUMB_CURRENT = `${CRUMB_BOX} text-foreground`;

export const SEASON_HEADING = LEAGUE_HEADING;

const REGISTRATION_CARD = 'p-5 md:p-6 lg:sticky lg:top-24 lg:min-h-0';

export const REGISTRATION_CARD_CLASS = {
  open: `min-h-66 sm:min-h-58 ${REGISTRATION_CARD}`,
  full: `min-h-66 sm:min-h-58 ${REGISTRATION_CARD}`,
  closed: `min-h-47 md:min-h-49 ${REGISTRATION_CARD}`,
} as const;

export const SIGNED_OUT_CARD_BEHIND_TEAM = 'invisible **:transition-none';
