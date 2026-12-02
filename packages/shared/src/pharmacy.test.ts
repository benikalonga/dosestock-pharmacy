import { describe, expect, it } from 'vitest';
import { acceptableShelfLife, expiryBand, fefoAllocate, reorderQty, runningBalance, usable, type Batch } from './pharmacy';

const today = '2026-12-02';
const batches: Batch[] = [
  { id: 'b1', productCode: 'AMOX500', batchNo: 'A100', expiry: '2027-06-30', qty: 100, status: 'ACTIVE' },
  { id: 'b2', productCode: 'AMOX500', batchNo: 'A090', expiry: '2027-01-31', qty: 30, status: 'ACTIVE' },
  { id: 'b3', productCode: 'AMOX500', batchNo: 'A080', expiry: '2026-11-30', qty: 50, status: 'ACTIVE' },
  { id: 'b4', productCode: 'AMOX500', batchNo: 'A095', expiry: '2027-02-28', qty: 40, status: 'QUARANTINED' },
  { id: 'b5', productCode: 'PARA500', batchNo: 'P1', expiry: '2028-01-01', qty: 500, status: 'ACTIVE' },
];

describe('FEFO', () => {
  it('skips expired and quarantined batches and takes earliest expiry first', () => {
    expect(fefoAllocate(batches, 'AMOX500', 50, today)).toEqual({ allocations: [{ batchId: 'b2', batchNo: 'A090', qty: 30 }, { batchId: 'b1', batchNo: 'A100', qty: 20 }], shortfall: 0 });
    expect(fefoAllocate(batches, 'AMOX500', 200, today).shortfall).toBe(70);
  });
  it('treats the expiry date as the last usable day', () => {
    expect(usable({ ...batches[0]!, expiry: today }, today)).toBe(true);
    expect(usable(batches[2]!, today)).toBe(false);
  });
});

describe('expiry & receiving', () => {
  it('bands expiry dates', () => {
    expect(expiryBand('2026-11-30', today)).toBe('EXPIRED');
    expect(expiryBand('2026-12-20', today)).toBe('LT_30');
    expect(expiryBand('2027-02-01', today)).toBe('LT_90');
    expect(expiryBand('2027-05-01', today)).toBe('LT_180');
    expect(expiryBand('2028-01-01', today)).toBe('OK');
  });
  it('enforces minimum shelf life on receipt', () => {
    expect(acceptableShelfLife('2027-06-01', today, 180)).toBe(true);
    expect(acceptableShelfLife('2027-03-01', today, 180)).toBe(false);
  });
});

describe('reorder & register', () => {
  it('ignores stock that expires before the horizon', () => {
    // 5/day × (14 + 30 + 7) = 255; usable after the 44-day horizon (2027-01-15): b1 100 + b2 30 → 125
    expect(reorderQty({ leadTimeDays: 14, reviewDays: 30, safetyDays: 7 }, 5, batches, 'AMOX500', today)).toBe(125);
  });
  it('keeps a running controlled-drug balance', () => {
    expect(runningBalance(10, [{ date: today, qty: 20, ref: 'GRN1' }, { date: today, qty: -5, ref: 'RX_1' }]).map((e) => e.balance)).toEqual([30, 25]);
    expect(() => runningBalance(1, [{ date: today, qty: -2, ref: 'RX_2' }])).toThrow(/negative/);
  });
});
