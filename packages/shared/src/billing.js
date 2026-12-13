// Billing, exactly as in docs/SPEC.md ("Billing rules"), in integer paise.
import { BILLING, RATE_UNIT } from './constants.js';

/**
 * @typedef {'hour' | 'half_hour'} RateUnit
 *
 * @typedef {object} ServiceRate
 * @property {number} customerRatePaise  Customer price per unit, in paise.
 * @property {number} helperRatePaise    Helper pay per unit, in paise.
 * @property {RateUnit} unit             'hour' (1-hour minimum) or 'half_hour' (30-minute minimum).
 *
 * @typedef {object} BillInput
 * @property {ServiceRate} rate
 * @property {number} durationSeconds    Server-clock time between start and end.
 * @property {boolean} [priority]        Priority booking (+₹49 to Antmigo).
 * @property {number} [oneWayMeters]     One-way distance in whole metres.
 * @property {number} [itemsTotalPaise]  Shop items from uploaded bills, reimbursed to the helper.
 *
 * @typedef {object} Bill
 * @property {number} blocks             Billed 30-minute blocks.
 * @property {number} servicePaise       Time charge to the customer.
 * @property {number} bookingFeePaise
 * @property {number} priorityFeePaise
 * @property {number} extraKm            Started km beyond the free 5 km.
 * @property {number} kmFeePaise
 * @property {number} itemsTotalPaise
 * @property {number} subtotalPaise      Sum of the above, before rounding.
 * @property {number} roundingPaise      Paise added to reach a whole rupee (kept by Antmigo).
 * @property {number} totalPaise         Amount the customer pays, a whole number of rupees.
 * @property {number} helperEarningPaise Helper time pay + km fee + items.
 * @property {number} companySharePaise  totalPaise − helperEarningPaise.
 */

const SECONDS_PER_MINUTE = 60;

function assertNonNegativeInteger(value, name) {
  if (!Number.isInteger(value) || value < 0) {
    throw new TypeError(`${name} must be a non-negative integer, got ${value}`);
  }
}

/**
 * Number of 30-minute blocks to bill.
 * Hourly services: minimum 2 blocks; up to 65 minutes bills 2 blocks, then one block per started 30 minutes.
 * Half-hour services: minimum 1 block; up to 35 minutes bills 1 block, then one block per started 30 minutes.
 *
 * @param {number} durationSeconds
 * @param {RateUnit} unit
 * @returns {number}
 */
export function billedBlocks(durationSeconds, unit) {
  assertNonNegativeInteger(durationSeconds, 'durationSeconds');
  const graceSeconds = BILLING.GRACE_MINUTES * SECONDS_PER_MINUTE;
  const blockSeconds = BILLING.BLOCK_MINUTES * SECONDS_PER_MINUTE;

  let minimumBlocks;
  if (unit === RATE_UNIT.HOUR) minimumBlocks = 2;
  else if (unit === RATE_UNIT.HALF_HOUR) minimumBlocks = 1;
  else throw new TypeError(`Unknown rate unit: ${unit}`);

  const coveredSeconds = minimumBlocks * blockSeconds + graceSeconds;
  if (durationSeconds <= coveredSeconds) return minimumBlocks;
  return minimumBlocks + Math.ceil((durationSeconds - coveredSeconds) / blockSeconds);
}

/**
 * Started kilometres beyond the free one-way distance (6.3 km → 2).
 *
 * @param {number} oneWayMeters
 * @returns {number}
 */
export function extraKilometres(oneWayMeters) {
  assertNonNegativeInteger(oneWayMeters, 'oneWayMeters');
  if (oneWayMeters <= BILLING.FREE_ONE_WAY_METERS) return 0;
  return Math.ceil((oneWayMeters - BILLING.FREE_ONE_WAY_METERS) / 1000);
}

/**
 * Price per 30-minute block, in paise. Hourly rates must be an even number of paise.
 *
 * @param {number} ratePaise
 * @param {RateUnit} unit
 * @returns {number}
 */
function perBlockPaise(ratePaise, unit) {
  assertNonNegativeInteger(ratePaise, 'rate');
  if (unit === RATE_UNIT.HALF_HOUR) return ratePaise;
  if (ratePaise % 2 !== 0) {
    throw new RangeError(`Hourly rate ${ratePaise} paise cannot be split into two equal blocks`);
  }
  return ratePaise / 2;
}

/**
 * Calculate a task's bill.
 *
 * @param {BillInput} input
 * @returns {Bill}
 */
export function calculateBill({ rate, durationSeconds, priority = false, oneWayMeters = 0, itemsTotalPaise = 0 }) {
  assertNonNegativeInteger(itemsTotalPaise, 'itemsTotalPaise');

  const blocks = billedBlocks(durationSeconds, rate.unit);
  const servicePaise = blocks * perBlockPaise(rate.customerRatePaise, rate.unit);
  const helperTimePaise = blocks * perBlockPaise(rate.helperRatePaise, rate.unit);

  const bookingFeePaise = BILLING.BOOKING_FEE_PAISE;
  const priorityFeePaise = priority ? BILLING.PRIORITY_FEE_PAISE : 0;
  const extraKm = extraKilometres(oneWayMeters);
  const kmFeePaise = extraKm * BILLING.PER_EXTRA_KM_PAISE;

  const subtotalPaise = servicePaise + bookingFeePaise + priorityFeePaise + kmFeePaise + itemsTotalPaise;
  const totalPaise = Math.ceil(subtotalPaise / 100) * 100;
  const roundingPaise = totalPaise - subtotalPaise;

  const helperEarningPaise = helperTimePaise + kmFeePaise + itemsTotalPaise;
  const companySharePaise = totalPaise - helperEarningPaise;

  return {
    blocks,
    servicePaise,
    bookingFeePaise,
    priorityFeePaise,
    extraKm,
    kmFeePaise,
    itemsTotalPaise,
    subtotalPaise,
    roundingPaise,
    totalPaise,
    helperEarningPaise,
    companySharePaise,
  };
}
