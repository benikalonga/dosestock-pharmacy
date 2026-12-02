import { expiryBand, type ExpiryBand } from '@dosestock/shared';
import { Card, Empty } from '../components/ui';
import { today, useStock } from '../hooks/useStock';
import { syncManager } from '../sync/manager';

const LABEL: Record<ExpiryBand, string> = { EXPIRED: 'Expired', LT_30: '< 30 days', LT_90: '< 90 days', LT_180: '< 180 days', OK: 'OK' };

export function Expiry() {
  const { products, batches, hasRole, actorId } = useStock();
  const name = (c: string) => products.find((p) => p.code === c);
  const rows = batches.filter((b) => b.status === 'ACTIVE' && b.qty > 0).map((b) => ({ b, band: expiryBand(b.expiry, today()) })).filter((r) => r.band !== 'OK').sort((a, b) => a.b.expiry.localeCompare(b.b.expiry));
  const writeOff = (batchId: string, controlled: boolean) => {
    const witness = controlled ? prompt('Witness code for destruction of a controlled drug') ?? '' : undefined;
    if (controlled && (!witness || witness === actorId)) return;
    void syncManager.enqueue('batch', 'writeOff', { batchId, reason: 'EXPIRED', witness });
  };
  return (
    <Card title="Expiry watch">
      {rows.length === 0 && <Empty>Nothing expiring within 180 days.</Empty>}
      <ul className="list">
        {rows.map(({ b, band }) => (
          <li key={b.id}>
            <div>
              <strong>{name(b.productCode)?.genericName} {name(b.productCode)?.strength}</strong> <span className={`tag ${band === 'EXPIRED' || band === 'LT_30' ? 'tag-danger' : 'tag-warn'}`}>{LABEL[band]}</span>
              <p className="muted">Batch {b.batchNo} · exp {b.expiry} · {b.qty} {name(b.productCode)?.unit}</p>
            </div>
            {band === 'EXPIRED' && hasRole('PHARMACIST') && <button className="danger" onClick={() => writeOff(b.id, !!name(b.productCode)?.controlled)}>Write off</button>}
          </li>
        ))}
      </ul>
      <p className="muted">FEFO dispensing uses the earliest-expiring usable batch first; expired batches are never dispensed.</p>
    </Card>
  );
}
