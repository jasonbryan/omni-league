const dayFormat = (timeZone?: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone });

const DAY = dayFormat();

/** In the viewer's time zone, unless one is given. */
export function formatDay(ms: number, timeZone?: string): string {
  return (timeZone === undefined ? DAY : dayFormat(timeZone)).format(ms);
}

const SHORT_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

/** For a day near today, where the year is plain. */
export function formatShortDay(ms: number): string {
  return SHORT_DAY.format(ms);
}

const SHORT_DATE = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

/** For a stored `YYYY-MM-DD` date near today, the same in every time zone. */
export function formatShortDate(date: string): string {
  return SHORT_DATE.format(new Date(`${date}T00:00:00Z`));
}
