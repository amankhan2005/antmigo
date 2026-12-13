// Server clock. Everything time-based takes a clock so tests can move time; the phone's clock is never trusted.

/** @typedef {{ now: () => Date }} Clock */

/** @type {Clock} */
export const systemClock = { now: () => new Date() };

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000; // India has no daylight saving.
const DAY_MS = 24 * 60 * 60 * 1000;

/** Day number in India time; changes at midnight IST. */
export function istDayNumber(date) {
  return Math.floor((date.getTime() + IST_OFFSET_MS) / DAY_MS);
}

/** Seconds until the next midnight in India time. */
export function secondsUntilIstMidnight(date) {
  const msIntoDay = (date.getTime() + IST_OFFSET_MS) % DAY_MS;
  return Math.ceil((DAY_MS - msIntoDay) / 1000);
}

export const addSeconds = (date, seconds) => new Date(date.getTime() + seconds * 1000);
