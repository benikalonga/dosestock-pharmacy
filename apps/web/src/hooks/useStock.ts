import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/local';
import { useScope } from './useScope';

export const today = () => new Date().toISOString().slice(0, 10);

export function useStock() {
  const scope = useScope();
  const data = useLiveQuery(async () => ({
    facility: await db.facilities.get(scope.code),
    products: await db.products.toArray(),
    batches: await db.batches.where('facilityCode').equals(scope.code).toArray(),
  }), [scope.code]);
  return { ...scope, facility: data?.facility, products: data?.products ?? [], batches: data?.batches ?? [] };
}
