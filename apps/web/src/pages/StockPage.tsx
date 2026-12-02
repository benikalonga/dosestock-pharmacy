import { usable } from '@dosestock/shared';
import { Card, PendingTag } from '../components/ui';
import { today, useStock } from '../hooks/useStock';
import { syncManager } from '../sync/manager';

export function StockPage() {
  const { products, batches } = useStock();
  const count = (batchId: string, current: number) => {
    const v = prompt(`Physical count (system: ${current})`, String(current));
    if (v === null) return;
    const counted = Number(v);
    const reason = counted !== current ? prompt('Reason for the variance') ?? '' : '';
    void syncManager.enqueue('count', 'record', { id: crypto.randomUUID(), batchId, counted, reason });
  };
  return (
    <>
      {products.map((p) => {
        const list = batches.filter((b) => b.productCode === p.code && b.status !== 'WRITTEN_OFF').sort((a, b) => a.expiry.localeCompare(b.expiry));
        const ok = list.filter((b) => usable(b, today())).reduce((a, b) => a + b.qty, 0);
        return (
          <Card key={p.code} title={`${p.genericName} ${p.strength}`} actions={<span className={`tag ${ok ? 'tag-ok' : 'tag-danger'}`}>{ok} {p.unit}{p.controlled ? ' · controlled' : ''}</span>}>
            <ul className="list">
              {list.map((b) => (
                <li key={b.id}>
                  <span>{b.batchNo} · exp {b.expiry} {b.status !== 'ACTIVE' && <span className="tag tag-danger">{b.status}</span>}{b.expiry < today() && <span className="tag tag-danger">expired</span>} <PendingTag pending={b._pending} /></span>
                  <span className="row"><strong>{b.qty}</strong><button onClick={() => count(b.id, b.qty)}>Count</button></span>
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </>
  );
}
