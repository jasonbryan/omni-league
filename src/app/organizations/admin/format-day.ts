const dayFormat = (timeZone?: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone });

const DAY = dayFormat();

export function formatDay(ms: number, timeZone?: string): string {
  return (timeZone === undefined ? DAY : dayFormat(timeZone)).format(ms);
}

const SHORT_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

export function formatShortDay(ms: number): string {
  return SHORT_DAY.format(ms);
}

const SHORT_DATE = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

export function formatShortDate(date: string): string {
  return SHORT_DATE.format(new Date(`${date}T00:00:00Z`));
}
