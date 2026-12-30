import type { Lang } from '../i18n/messages.js';

// shortcut: every clinic is on Egypt's time, take the clinic's own when one opens outside it.
const TIME_ZONE = 'Africa/Cairo';
const MINUTE = 60_000;

/** A day without a time, such as 2026-12-30. Days written this way compare as text. */
export type Day = string;

const days = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE });
const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/** The day it is in Egypt at this moment. */
export const dayOf = (date: Date): Day => days.format(date);
export const today = (): Day => dayOf(new Date());

export const addDays = (day: Day, count: number): Day => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
};

/** 0 is Sunday, as in JavaScript. */
export const weekdayOf = (day: Day): number =>
  new Date(`${day}T00:00:00Z`).getUTCDay();

/** Egypt's clock minus UTC, which is one hour more in summer. */
function offsetAt(time: number): number {
  const of = Object.fromEntries(
    parts.formatToParts(time).map(({ type, value }) => [type, value]),
  );
  const clock = `${of.year}-${of.month}-${of.day}T${of.hour}:${of.minute}:00Z`;
  return Date.parse(clock) - Math.floor(time / MINUTE) * MINUTE;
}

/** The moment Egypt's clock shows this day and time, such as 17:30. */
export function momentOf(day: Day, time: string): Date {
  const clock = Date.parse(`${day}T${time.slice(0, 5)}:00Z`);
  // Twice, because the first is only near the moment: the clock may change in between.
  return new Date(clock - offsetAt(clock - offsetAt(clock)));
}

const readable = {
  ar: new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  }),
  en: new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }),
};

/** For a message, in Egypt's time. */
export const readableMoment = (date: Date, lang: Lang): string =>
  readable[lang].format(date);
