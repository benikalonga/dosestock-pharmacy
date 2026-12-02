import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { acceptableShelfLife, codeSchema, countSchema, dispenseSchema, fefoAllocate, idSchema, receiveSchema, type Batch } from '@dosestock/shared';
import type { Conn } from '../db/pool';
import { DomainError, NotFoundError, invariant } from '../errors';
import type { RequestContext } from '../http/context';
import type { Change, CommandRegistry } from '../sync/engine';

const DISPENSER = 'DISPENSER';
const PHARMACIST = 'PHARMACIST';
const today = () => new Date().toISOString().slice(0, 10);

function requireRole(ctx: RequestContext, ...roles: string[]): void {
  if (!roles.some((r) => ctx.roles.includes(r))) throw new DomainError(`Requires role ${roles.join(' or ')}`, 'FORBIDDEN');
}
async function lockFacility(conn: Conn, code: string, ctx: RequestContext) {
  if (!ctx.scopes.includes(code)) throw new DomainError(`Device is not scoped to facility ${code}`, 'FORBIDDEN');
  const [f] = await conn.query('SELECT * FROM facilities WHERE code = ? FOR UPDATE', [code]);
  if (!f) throw new NotFoundError(`Facility ${code}`);
  return f;
}
async function product(conn: Conn, code: string) {
  const [p] = await conn.query('SELECT * FROM products WHERE code = ?', [code]);
  if (!p) throw new NotFoundError(`Product ${code}`);
  return p;
}
async function batchChange(conn: Conn, id: string): Promise<Change> {
  const [b] = await conn.query('SELECT * FROM batches WHERE id = ?', [id]);
  return { entity: 'batch', id, scope: b.facility_code, data: { id, facilityCode: b.facility_code, productCode: b.product_code, batchNo: b.batch_no, expiry: b.expiry, qty: Number(b.qty), status: b.status } };
}
async function move(conn: Conn, b: { id: string; facility_code: string; product_code: string }, qty: number, kind: string, ref: string, actor: string, witness: string | null = null): Promise<Change> {
  const id = randomUUID();
  await conn.query('INSERT INTO movements (id, facility_code, product_code, batch_id, qty, kind, ref, actor, witness) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [id, b.facility_code, b.product_code, b.id, qty, kind, ref, actor, witness]);
  return { entity: 'movement', id, scope: b.facility_code, data: { id, facilityCode: b.facility_code, productCode: b.product_code, batchId: b.id, qty, kind, ref, actor, witness, at: new Date().toISOString() } };
}

const writeOffSchema = z.object({ batchId: idSchema, reason: z.enum(['EXPIRED', 'DAMAGED', 'RECALLED']), witness: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional() });
const recallSchema = z.object({ id: idSchema, facilityCode: codeSchema, productCode: codeSchema, batchNo: z.string().min(2).max(24), noticeRef: z.string().min(3).max(40) });

export const pharmacyCommands: CommandRegistry = {
  async 'stock.receive'(conn, raw, ctx) {
    requireRole(ctx, DISPENSER, PHARMACIST);
    const d = receiveSchema.parse(raw);
    const f = await lockFacility(conn, d.facilityCode, ctx);
    const p = await product(conn, d.productCode);
    invariant(acceptableShelfLife(d.expiry, today(), Number(f.min_shelf_life_days)), `Shelf life below the ${f.min_shelf_life_days}-day minimum - refuse the delivery`);
    if (p.controlled) requireRole(ctx, PHARMACIST);
    const [recalled] = await conn.query('SELECT id FROM recalls WHERE product_code = ? AND batch_no = ?', [d.productCode, d.batchNo]);
    invariant(!recalled, `Batch ${d.batchNo} is under recall`);
    const [existing] = await conn.query('SELECT * FROM batches WHERE facility_code = ? AND product_code = ? AND batch_no = ? FOR UPDATE', [d.facilityCode, d.productCode, d.batchNo]);
    let batchId = d.id;
    if (existing) {
      invariant(existing.expiry === d.expiry, `Batch ${d.batchNo} is already recorded with expiry ${existing.expiry}`);
      invariant(existing.status === 'ACTIVE', `Batch ${d.batchNo} is ${existing.status}`);
      batchId = existing.id;
      await conn.query('UPDATE batches SET qty = qty + ? WHERE id = ?', [d.qty, batchId]);
    } else {
      await conn.query('INSERT INTO batches (id, facility_code, product_code, batch_no, expiry, qty) VALUES (?, ?, ?, ?, ?, ?)', [batchId, d.facilityCode, d.productCode, d.batchNo, d.expiry, d.qty]);
    }
    const changes = [await move(conn, { id: batchId, facility_code: d.facilityCode, product_code: d.productCode }, d.qty, 'RECEIPT', d.deliveryRef, ctx.actorId), await batchChange(conn, batchId)];
    if (batchId !== d.id) changes.push({ entity: 'batch', id: d.id, op: 'delete', scope: d.facilityCode, data: {} });
    return changes;
  },

  /** FEFO allocation is redone on the server against the authoritative batches. */
  async 'dispense.record'(conn, raw, ctx) {
    requireRole(ctx, DISPENSER, PHARMACIST);
    const d = dispenseSchema.parse(raw);
    await lockFacility(conn, d.facilityCode, ctx);
    const p = await product(conn, d.productCode);
    if (p.controlled) {
      requireRole(ctx, PHARMACIST);
      invariant(d.witness && d.witness !== ctx.actorId, 'Controlled drugs need a second person as witness');
    }
    const rows = await conn.query('SELECT * FROM batches WHERE facility_code = ? AND product_code = ? FOR UPDATE', [d.facilityCode, d.productCode]);
    const batches: Batch[] = rows.map((b: Record<string, unknown>) => ({ id: String(b.id), productCode: String(b.product_code), batchNo: String(b.batch_no), expiry: String(b.expiry), qty: Number(b.qty), status: b.status as Batch['status'] }));
    const { allocations, shortfall } = fefoAllocate(batches, d.productCode, d.qty, today());
    invariant(shortfall === 0, `Only ${d.qty - shortfall} ${p.unit} of ${d.productCode} in usable stock`);
    const changes: Change[] = [];
    for (const a of allocations) {
      await conn.query('UPDATE batches SET qty = qty - ? WHERE id = ?', [a.qty, a.batchId]);
      changes.push(await move(conn, { id: a.batchId, facility_code: d.facilityCode, product_code: d.productCode }, -a.qty, 'DISPENSE', d.rxRef, ctx.actorId, d.witness ?? null));
      changes.push(await batchChange(conn, a.batchId));
    }
    changes.push({ entity: 'dispense', id: d.id, scope: d.facilityCode, data: { ...d, allocations, actor: ctx.actorId, at: new Date().toISOString() } });
    return changes;
  },

  async 'batch.writeOff'(conn, raw, ctx) {
    requireRole(ctx, PHARMACIST);
    const d = writeOffSchema.parse(raw);
    const [b] = await conn.query('SELECT * FROM batches WHERE id = ?', [d.batchId]);
    if (!b) throw new NotFoundError('Batch');
    await lockFacility(conn, b.facility_code, ctx);
    const [locked] = await conn.query('SELECT * FROM batches WHERE id = ? FOR UPDATE', [d.batchId]);
    invariant(locked.status !== 'WRITTEN_OFF' && Number(locked.qty) > 0, 'Nothing to write off');
    if (d.reason === 'EXPIRED') invariant(locked.expiry < today(), 'Batch has not expired yet');
    const p = await product(conn, b.product_code);
    if (p.controlled) invariant(d.witness && d.witness !== ctx.actorId, 'Destruction of controlled drugs needs a witness');
    const qty = Number(locked.qty);
    await conn.query("UPDATE batches SET qty = 0, status = 'WRITTEN_OFF' WHERE id = ?", [d.batchId]);
    return [await move(conn, locked, -qty, 'WRITE_OFF', d.reason, ctx.actorId, d.witness ?? null), await batchChange(conn, d.batchId)];
  },

  /** Quarantine a recalled batch and report every prescription it was dispensed against. */
  async 'recall.raise'(conn, raw, ctx) {
    requireRole(ctx, PHARMACIST);
    const d = recallSchema.parse(raw);
    await lockFacility(conn, d.facilityCode, ctx);
    const [b] = await conn.query('SELECT * FROM batches WHERE facility_code = ? AND product_code = ? AND batch_no = ? FOR UPDATE', [d.facilityCode, d.productCode, d.batchNo]);
    const changes: Change[] = [];
    let refs: string[] = [];
    let qty = 0;
    if (b) {
      qty = Number(b.qty);
      await conn.query("UPDATE batches SET status = 'QUARANTINED' WHERE id = ?", [b.id]);
      refs = (await conn.query("SELECT DISTINCT ref FROM movements WHERE batch_id = ? AND kind = 'DISPENSE'", [b.id])).map((r: { ref: string }) => r.ref);
      changes.push(await move(conn, b, 0, 'QUARANTINE', d.noticeRef, ctx.actorId), await batchChange(conn, b.id));
    }
    await conn.query('INSERT INTO recalls (id, facility_code, product_code, batch_no, notice_ref, quarantined_qty, dispensed_refs, raised_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [d.id, d.facilityCode, d.productCode, d.batchNo, d.noticeRef, qty, JSON.stringify(refs), ctx.actorId]);
    changes.push({ entity: 'recall', id: d.id, scope: d.facilityCode, data: { ...d, quarantinedQty: qty, dispensedRefs: refs, raisedBy: ctx.actorId } });
    return changes;
  },

  /** Physical count per batch; any variance on a controlled drug needs a pharmacist and an explanation. */
  async 'count.record'(conn, raw, ctx) {
    requireRole(ctx, DISPENSER, PHARMACIST);
    const d = countSchema.parse(raw);
    const [b] = await conn.query('SELECT * FROM batches WHERE id = ?', [d.batchId]);
    if (!b) throw new NotFoundError('Batch');
    await lockFacility(conn, b.facility_code, ctx);
    const [locked] = await conn.query('SELECT * FROM batches WHERE id = ? FOR UPDATE', [d.batchId]);
    const variance = d.counted - Number(locked.qty);
    const p = await product(conn, b.product_code);
    if (variance !== 0) {
      invariant(d.reason.trim().length >= 5, 'Explain the variance');
      if (p.controlled) requireRole(ctx, PHARMACIST);
    }
    const changes: Change[] = [];
    if (variance !== 0) {
      await conn.query('UPDATE batches SET qty = ? WHERE id = ?', [d.counted, d.batchId]);
      changes.push(await move(conn, locked, variance, 'COUNT_ADJ', `COUNT ${d.reason}`.slice(0, 40), ctx.actorId));
    }
    changes.push(await batchChange(conn, d.batchId), { entity: 'count', id: d.id, scope: b.facility_code, data: { ...d, variance, actor: ctx.actorId, at: new Date().toISOString() } });
    return changes;
  },
};
