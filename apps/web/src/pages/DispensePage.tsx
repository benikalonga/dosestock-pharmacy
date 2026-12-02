import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { fefoAllocate } from '@dosestock/shared';
import { Card, Empty, Field, PendingTag } from '../components/ui';
import { db } from '../db/local';
import { today, useStock } from '../hooks/useStock';
import { syncManager } from '../sync/manager';

export function DispensePage() {
  const { code, products, batches, actorId, hasRole } = useStock();
  const [f, setF] = useState({ rxRef: 'RX_', productCode: '', qty: '', witness: '' });
  const [msg, setMsg] = useState('');
  const recent = useLiveQuery(() => db.dispenses.where('facilityCode').equals(code).reverse().sortBy('at'), [code], []);
  const product = products.find((p) => p.code === (f.productCode || products[0]?.code));
  const qty = Number(f.qty) || 0;
  const plan = product && qty > 0 ? fefoAllocate(batches, product.code, qty, today()) : null;
  const controlled = !!product?.controlled;

  const dispense = async () => {
    setMsg('');
    if (!product || !plan) return;
    if (!/^RX_[A-Z0-9]{4,20}$/.test(f.rxRef)) return setMsg('Enter the prescription code (RX_…)');
    if (plan.shortfall) return setMsg(`Short by ${plan.shortfall} ${product.unit}`);
    if (controlled && (!hasRole('PHARMACIST') || !f.witness || f.witness === actorId)) return setMsg('Controlled drug: pharmacist plus a different witness required');
    const id = crypto.randomUUID();
    const payload = { id, facilityCode: code, rxRef: f.rxRef, productCode: product.code, qty, witness: controlled ? f.witness : undefined };
    await db.transaction('rw', db.dispenses, db.batches, db.outbox, async () => {
      await db.dispenses.add({ ...payload, allocations: plan.allocations, actor: actorId, at: new Date().toISOString(), _pending: 1 });
      for (const a of plan.allocations) {
        const b = await db.batches.get(a.batchId);
        if (b) await db.batches.update(a.batchId, { qty: b.qty - a.qty });
      }
      await syncManager.enqueue('dispense', 'record', payload, { table: 'dispenses', id });
    });
    setF({ rxRef: 'RX_', productCode: f.productCode, qty: '', witness: '' });
    setMsg('Dispensed.');
  };

  return (
    <>
      <Card title="Dispense">
        <div className="form">
          <Field label="Prescription code" hint="Opaque RX_ reference from the prescribing system - no patient details"><input value={f.rxRef} onChange={(e) => setF({ ...f, rxRef: e.target.value.toUpperCase() })} autoCapitalize="characters" /></Field>
          <Field label="Product">
            <select value={product?.code ?? ''} onChange={(e) => setF({ ...f, productCode: e.target.value })}>
              {products.map((p) => <option key={p.code} value={p.code}>{p.genericName} {p.strength} {p.form}{p.controlled ? ' ⚠ controlled' : ''}</option>)}
            </select>
          </Field>
          <Field label={`Quantity (${product?.unit ?? ''})`}><input type="number" inputMode="numeric" min={1} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
          {controlled && <Field label="Witness code" hint="Second staff member present"><input value={f.witness} onChange={(e) => setF({ ...f, witness: e.target.value.toUpperCase() })} /></Field>}
        </div>
        {plan && (
          <ul className="list">
            {plan.allocations.map((a) => <li key={a.batchId}><span>Batch {a.batchNo} · exp {batches.find((b) => b.id === a.batchId)?.expiry}</span><strong>{a.qty}</strong></li>)}
            {plan.shortfall > 0 && <li><span className="error">Shortfall</span><strong className="error">{plan.shortfall}</strong></li>}
          </ul>
        )}
        <button className="primary" style={{ width: '100%' }} disabled={!plan || plan.shortfall > 0} onClick={() => void dispense()}>Dispense (FEFO)</button>
        {msg && <p className="muted">{msg}</p>}
      </Card>
      <Card title="Recent">
        {recent.length === 0 && <Empty>Nothing dispensed yet.</Empty>}
        <ul className="list">
          {recent.slice(0, 30).map((d) => <li key={d.id}><span>{d.rxRef} · {d.productCode} <PendingTag pending={d._pending} /></span><span>{d.qty}</span></li>)}
        </ul>
      </Card>
    </>
  );
}
