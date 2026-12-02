import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Card, Empty, Field } from '../components/ui';
import { db } from '../db/local';
import { useStock } from '../hooks/useStock';
import { syncManager } from '../sync/manager';

export function Recalls() {
  const { code, products, hasRole } = useStock();
  const recalls = useLiveQuery(() => db.recalls.where('facilityCode').equals(code).toArray(), [code], []);
  const [f, setF] = useState({ productCode: '', batchNo: '', noticeRef: '' });
  return (
    <>
      {hasRole('PHARMACIST') && (
        <Card title="Raise a recall">
          <div className="form">
            <Field label="Product"><select value={f.productCode} onChange={(e) => setF({ ...f, productCode: e.target.value })}><option value="">Select…</option>{products.map((p) => <option key={p.code} value={p.code}>{p.genericName} {p.strength}</option>)}</select></Field>
            <Field label="Batch number"><input value={f.batchNo} onChange={(e) => setF({ ...f, batchNo: e.target.value.toUpperCase() })} /></Field>
            <Field label="Regulator / manufacturer notice ref"><input value={f.noticeRef} onChange={(e) => setF({ ...f, noticeRef: e.target.value.toUpperCase() })} /></Field>
            <button className="danger" disabled={!f.productCode || !f.batchNo || f.noticeRef.length < 3} onClick={() => void syncManager.enqueue('recall', 'raise', { id: crypto.randomUUID(), facilityCode: code, ...f })}>Quarantine batch</button>
          </div>
        </Card>
      )}
      <Card title="Recalls">
        {recalls.length === 0 && <Empty>No recalls.</Empty>}
        <ul className="list">
          {recalls.map((r) => (
            <li key={r.id}>
              <div>
                <strong>{r.productCode} · batch {r.batchNo}</strong> <span className="tag tag-danger">{r.noticeRef}</span>
                <p className="muted">{r.quarantinedQty} quarantined · dispensed against {r.dispensedRefs.length} prescription(s): {r.dispensedRefs.join(', ') || 'none'}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="muted">Prescription codes let the prescribing system trace and contact affected patients; no patient data is held here.</p>
      </Card>
    </>
  );
}
