const ordinals = new Intl.PluralRules('en-US', { type: 'ordinal' });
const SUFFIXES: Record<string, string> = { one: 'st', two: 'nd', few: 'rd', other: 'th' };

export const ordinalText = (place: number) => `${place}${SUFFIXES[ordinals.select(place)]}`;
