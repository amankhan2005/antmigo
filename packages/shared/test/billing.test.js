import { describe, expect, it } from 'vitest';
import { billedBlocks, calculateBill, extraKilometres } from '../src/billing.js';

const QUICK_ERRANDS = { customerRatePaise: 129_00, helperRatePaise: 110_00, unit: 'hour' };
const CARE = { customerRatePaise: 199_00, helperRatePaise: 150_00, unit: 'hour' };
const PET_WALK = { customerRatePaise: 99_00, helperRatePaise: 80_00, unit: 'half_hour' };

const min = (m, s = 0) => m * 60 + s;

describe('worked examples from docs/SPEC.md (quick errands, no add-ons)', () => {
  it.each([
    // label, seconds, blocks, subtotal, total, helper, company
    ['25 min', min(25), 2, 158_00, 158_00, 110_00, 48_00],
    ['1 hr 4 min', min(64), 2, 158_00, 158_00, 110_00, 48_00],
    ['1 hr 10 min', min(70), 3, 222_50, 223_00, 165_00, 58_00],
    ['1 hr 50 min', min(110), 4, 287_00, 287_00, 220_00, 67_00],
  ])('%s', (_label, seconds, blocks, subtotal, total, helper, company) => {
    const bill = calculateBill({ rate: QUICK_ERRANDS, durationSeconds: seconds });
    expect(bill.blocks).toBe(blocks);
    expect(bill.subtotalPaise).toBe(subtotal);
    expect(bill.totalPaise).toBe(total);
    expect(bill.roundingPaise).toBe(total - subtotal);
    expect(bill.helperEarningPaise).toBe(helper);
    expect(bill.companySharePaise).toBe(company);
  });
});

describe('billedBlocks', () => {
  it('bills the 1-hour minimum for hourly services, including zero time', () => {
    expect(billedBlocks(0, 'hour')).toBe(2);
  });

  it('applies the 5-minute grace at each boundary, to the second', () => {
    expect(billedBlocks(min(65), 'hour')).toBe(2);
    expect(billedBlocks(min(65, 1), 'hour')).toBe(3);
    expect(billedBlocks(min(95), 'hour')).toBe(3);
    expect(billedBlocks(min(95, 1), 'hour')).toBe(4);
  });

  it('uses a 30-minute minimum for half-hour services', () => {
    expect(billedBlocks(min(20), 'half_hour')).toBe(1);
    expect(billedBlocks(min(35), 'half_hour')).toBe(1);
    expect(billedBlocks(min(35, 1), 'half_hour')).toBe(2);
    expect(billedBlocks(min(65, 1), 'half_hour')).toBe(3);
  });

  it('rejects bad input', () => {
    expect(() => billedBlocks(-1, 'hour')).toThrow(TypeError);
    expect(() => billedBlocks(60.5, 'hour')).toThrow(TypeError);
    expect(() => billedBlocks(60, 'day')).toThrow(TypeError);
  });
});

describe('extraKilometres (every started km counts)', () => {
  it.each([
    [0, 0],
    [5_000, 0],
    [5_001, 1],
    [6_000, 1],
    [6_300, 2],
    [12_000, 7],
  ])('%i m one way → %i extra km', (meters, km) => {
    expect(extraKilometres(meters)).toBe(km);
  });
});

describe('calculateBill add-ons', () => {
  it('pet walk: ₹99 per 30 minutes, 30-minute minimum', () => {
    const short = calculateBill({ rate: PET_WALK, durationSeconds: min(20) });
    expect(short).toMatchObject({ blocks: 1, totalPaise: 128_00, helperEarningPaise: 80_00, companySharePaise: 48_00 });

    const long = calculateBill({ rate: PET_WALK, durationSeconds: min(40) });
    expect(long).toMatchObject({ blocks: 2, totalPaise: 227_00, helperEarningPaise: 160_00, companySharePaise: 67_00 });
  });

  it('priority fee goes entirely to Antmigo', () => {
    const bill = calculateBill({ rate: QUICK_ERRANDS, durationSeconds: min(30), priority: true });
    expect(bill).toMatchObject({ priorityFeePaise: 49_00, totalPaise: 207_00, helperEarningPaise: 110_00, companySharePaise: 97_00 });
  });

  it('distance fee goes entirely to the helper (6.3 km → 2 km → ₹20)', () => {
    const bill = calculateBill({ rate: QUICK_ERRANDS, durationSeconds: min(30), oneWayMeters: 6_300 });
    expect(bill).toMatchObject({ extraKm: 2, kmFeePaise: 20_00, totalPaise: 178_00, helperEarningPaise: 130_00, companySharePaise: 48_00 });
  });

  it('shop items are reimbursed to the helper; rounding paise go to Antmigo', () => {
    const bill = calculateBill({ rate: QUICK_ERRANDS, durationSeconds: min(30), itemsTotalPaise: 345_50 });
    expect(bill).toMatchObject({
      subtotalPaise: 503_50,
      totalPaise: 504_00,
      roundingPaise: 50,
      helperEarningPaise: 455_50,
      companySharePaise: 48_50,
    });
  });

  it('half-rupee blocks on a ₹199/hour service round up to a whole rupee', () => {
    const bill = calculateBill({ rate: CARE, durationSeconds: min(80) });
    expect(bill).toMatchObject({ blocks: 3, servicePaise: 298_50, subtotalPaise: 327_50, totalPaise: 328_00, helperEarningPaise: 225_00 });
  });

  it('helper earning plus company share always equals the total, in whole paise', () => {
    for (const rate of [QUICK_ERRANDS, CARE, PET_WALK]) {
      for (let seconds = 0; seconds <= min(300); seconds += 97) {
        const bill = calculateBill({ rate, durationSeconds: seconds, priority: seconds % 2 === 0, oneWayMeters: seconds * 7, itemsTotalPaise: seconds });
        expect(bill.helperEarningPaise + bill.companySharePaise).toBe(bill.totalPaise);
        expect(bill.totalPaise % 100).toBe(0);
        expect(bill.roundingPaise).toBeGreaterThanOrEqual(0);
        expect(bill.roundingPaise).toBeLessThan(100);
        expect(Number.isInteger(bill.companySharePaise)).toBe(true);
      }
    }
  });

  it('rejects an hourly rate that cannot be split into two whole-paise blocks', () => {
    expect(() => calculateBill({ rate: { ...QUICK_ERRANDS, customerRatePaise: 129_01 }, durationSeconds: 60 })).toThrow(RangeError);
  });

  it('rejects fractional money', () => {
    expect(() => calculateBill({ rate: QUICK_ERRANDS, durationSeconds: 60, itemsTotalPaise: 10.5 })).toThrow(TypeError);
  });
});
