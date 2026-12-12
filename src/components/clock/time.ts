const EASTERN_TIME_ZONE = 'America/New_York';

const timeFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: EASTERN_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: EASTERN_TIME_ZONE,
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});

const zoneFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: EASTERN_TIME_ZONE,
  timeZoneName: 'short',
});

export type ClockParts = ReturnType<typeof getClockParts>;

export function getClockParts(date: Date) {
  const parts = timeFormatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';

  return {
    hours: get('hour'),
    minutes: get('minute'),
    seconds: get('second'),
    dayPeriod: get('dayPeriod'),
    date: dateFormatter.format(date),
    zone:
      zoneFormatter.formatToParts(date).find((part) => part.type === 'timeZoneName')?.value ?? 'ET',
  };
}
