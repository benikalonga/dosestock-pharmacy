import { z } from 'zod';
import { codeSchema, idSchema, isoDateSchema } from './sync';

/** Pharmacy stock rules: batches, expiry, FEFO dispensing, controlled drugs and reordering. Quantities are whole base units (tablets, vials, ml). */
export interface Batch {
  id: string;
  productCode: string;
  batchNo: string;
  expiry: string;
  qty: number;
  status: 'ACTIVE' | 'QUARANTINED' | 'WRITTEN_OFF';
}

export function addDays(d: string, n: number): string {
  return new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
}

/** A batch can be dispensed when active, in stock and not expired (expiry date itself is the last usable day). */
export function usable(b: Batch, today: string): boolean {
  return b.status === 'ACTIVE' && b.qty > 0 && b.expiry >= today;
}

/** First-expiry-first-out allocation; ties broken by batch number for determinism. */
export function fefoAllocate(batches: Batch[], productCode: string, qty: number, today: string): { allocations: Array<{ batchId: string; batchNo: string; qty: number }>; shortfall: number } {
  let left = qty;
  const allocations: Array<{ batchId: string; batchNo: string; qty: number }> = [];
  const ordered = batches.filter((b) => b.productCode === productCode && usable(b, today)).sort((a, b) => a.expiry.localeCompare(b.expiry) || a.batchNo.localeCompare(b.batchNo));
  for (const b of ordered) {
    if (left <= 0) break;
    const take = Math.min(left, b.qty);
    allocations.push({ batchId: b.id, batchNo: b.batchNo, qty: take });
    left -= take;
  }
  return { allocations, shortfall: left };
}

export type ExpiryBand = 'EXPIRED' | 'LT_30' | 'LT_90' | 'LT_180' | 'OK';
export function expiryBand(expiry: string, today: string): ExpiryBand {
  if (expiry < today) return 'EXPIRED';
  if (expiry < addDays(today, 30)) return 'LT_30';
  if (expiry < addDays(today, 90)) return 'LT_90';
  if (expiry < addDays(today, 180)) return 'LT_180';
  return 'OK';
}

/** A new delivery must have at least `minShelfLifeDays` of shelf life left. */
export function acceptableShelfLife(expiry: string, today: string, minShelfLifeDays: number): boolean {
  return expiry >= addDays(today, minShelfLifeDays);
}

/**
 * Reorder suggestion: cover lead time + review period at the average daily consumption,
 * plus safety stock, minus usable stock that will not expire within that horizon.
 */
export function reorderQty(p: { leadTimeDays: number; reviewDays: number; safetyDays: number }, avgDailyUse: number, batches: Batch[], productCode: string, today: string): number {
  const horizon = p.leadTimeDays + p.reviewDays;
  const target = Math.ceil(avgDailyUse * (horizon + p.safetyDays));
  const usableBeyond = batches.filter((b) => b.productCode === productCode && usable(b, today) && b.expiry >= addDays(today, horizon)).reduce((a, b) => a + b.qty, 0);
  return Math.max(0, target - usableBeyond);
}

export interface RegisterEntry { date: string; qty: number; ref: string }

/** Controlled-drug register: running balance after each entry; it must never go negative. */
export function runningBalance(opening: number, entries: RegisterEntry[]): Array<RegisterEntry & { balance: number }> {
  let bal = opening;
  return entries.map((e) => {
    bal += e.qty;
    if (bal < 0) throw new RangeError(`Register balance would go negative at ${e.ref}`);
    return { ...e, balance: bal };
  });
}

export const receiveSchema = z.object({
  id: idSchema,
  facilityCode: codeSchema,
  productCode: codeSchema,
  batchNo: z.string().regex(/^[A-Z0-9][A-Z0-9-]{1,23}$/),
  expiry: isoDateSchema,
  qty: z.number().int().positive(),
  deliveryRef: z.string().min(2).max(40),
});
export const dispenseSchema = z.object({
  id: idSchema,
  facilityCode: codeSchema,
  rxRef: z.string().regex(/^RX_[A-Z0-9]{4,20}$/, 'Prescriptions are referenced by opaque RX_ codes'),
  productCode: codeSchema,
  qty: z.number().int().positive().max(10_000),
  witness: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
});
export const countSchema = z.object({
  id: idSchema,
  batchId: idSchema,
  counted: z.number().int().min(0),
  reason: z.string().max(200).default(''),
});
