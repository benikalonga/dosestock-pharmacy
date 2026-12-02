import type { Table } from 'dexie';
import type { Batch } from '@dosestock/shared';
import { BASE_STORES, BaseDb, type Pending } from './base';

export interface Facility { id: string; code: string; name: string; minShelfLifeDays: number }
export interface Product { id: string; code: string; genericName: string; form: string; strength: string; unit: string; controlled: boolean; leadTimeDays: number; reviewDays: number; safetyDays: number }
export interface BatchRow extends Batch, Pending { facilityCode: string }
export interface Movement { id: string; facilityCode: string; productCode: string; batchId: string; qty: number; kind: string; ref: string; actor: string; witness: string | null; at: string }
export interface Dispense extends Pending { id: string; facilityCode: string; rxRef: string; productCode: string; qty: number; allocations: Array<{ batchId: string; batchNo: string; qty: number }>; actor: string; at: string }
export interface Recall { id: string; facilityCode: string; productCode: string; batchNo: string; noticeRef: string; quarantinedQty: number; dispensedRefs: string[]; raisedBy: string }

class PharmacyDb extends BaseDb {
  declare facilities: Table<Facility, string>;
  declare products: Table<Product, string>;
  declare batches: Table<BatchRow, string>;
  declare movements: Table<Movement, string>;
  declare dispenses: Table<Dispense, string>;
  declare recalls: Table<Recall, string>;

  constructor() {
    super('dosestock');
    this.version(1).stores({
      ...BASE_STORES,
      facilities: 'id',
      products: 'id',
      batches: 'id, facilityCode, productCode, expiry',
      movements: 'id, productCode, at',
      dispenses: 'id, facilityCode, at',
      recalls: 'id, facilityCode',
    });
  }
}

export const db = new PharmacyDb();

export const ENTITY_TABLES: Record<string, string> = {
  facility: 'facilities',
  product: 'products',
  batch: 'batches',
  movement: 'movements',
  dispense: 'dispenses',
  recall: 'recalls',
};
