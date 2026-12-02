import { useState } from 'react';
import { acceptableShelfLife } from '@dosestock/shared';
import { Card, Field } from '../components/ui';
import { db } from '../db/local';
import { today, useStock } from '../hooks/useStock';
import { syncManager } from '../sync/manager';

export function Receive() {
  const { code, facility, products, hasRole } = useStock();
  const [f, setF] = useState({ productCode: '', batchNo: '', expiry: '', qty: '', deliveryRef: '' });
  const [msg, setMsg] = useState('');
  const product = products.find((p) => p.code === (f.productCode || products[0]?.code));
  const min = facility?.minShelfLifeDays ?? 180;

  const receive = async () => {
    setMsg('');
    if (!product) return;
    if (!acceptableShelfLife(f.expiry, today(), min)) return setMsg(`Less than ${min} days of shelf life - refuse the delivery.`);
    if (product.controlled && !hasRole('PHARMACIST')) return setMsg('Controlled drugs are received by a pharmacist.');
    const id = crypto.randomUUID();
    const payload = { id, facilityCode: code, productCode: product.code, batchNo: f.batchNo, expiry: f.expiry, qty: Number(f.qty), deliveryRef: f.deliveryRef };
    await db.transaction('rw', db.batches, db.outbox, async () => {
      await db.batches.add({ id, facilityCode: code, productCode: product.code, batchNo: f.batchNo, expiry: f.expiry, qty: Number(f.qty), status: 'ACTIVE', _pending: 1 });
      await syncManager.enqueue('stock', 'receive', payload, { table: 'batches', id });
    });
    setF({ ...f, batchNo: '', expiry: '', qty: '' });
    setMsg('Received.');
  };

  return (
    <Card title="Receive delivery">
      <div className="form">
        <Field label="Product"><select value={product?.code ?? ''} onChange={(e) => setF({ ...f, productCode: e.target.value })}>{products.map((p) => <option key={p.code} value={p.code}>{p.genericName} {p.strength}</option>)}</select></Field>
        <Field label="Batch / lot number"><input value={f.batchNo} onChange={(e) => setF({ ...f, batchNo: e.target.value.toUpperCase() })} /></Field>
        <Field label="Expiry date" hint={`Minimum ${min} days of shelf life`}><input type="date" value={f.expiry} onChange={(e) => setF({ ...f, expiry: e.target.value })} /></Field>
        <Field label={`Quantity (${product?.unit ?? ''})`}><input type="number" inputMode="numeric" min={1} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
        <Field label="Delivery note"><input value={f.deliveryRef} onChange={(e) => setF({ ...f, deliveryRef: e.target.value.toUpperCase() })} /></Field>
        <button className="primary" disabled={!f.batchNo || !f.expiry || !f.qty || f.deliveryRef.length < 2} onClick={() => void receive()}>Receive</button>
        {msg && <p className="muted">{msg}</p>}
      </div>
    </Card>
  );
}
