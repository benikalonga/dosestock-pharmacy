import { emit } from '../sync/engine';
import { pool, withTx } from './pool';

/** Placeholder facility and an essential-medicines style product list (generic names only). */
const FACILITY = { code: 'FACILITY_001', name: 'FACILITY_NAME', minShelfLifeDays: 180 };
const PRODUCTS = [
  ['AMOX500', 'Amoxicillin', 'capsule', '500 mg', 'cap', false],
  ['PARA500', 'Paracetamol', 'tablet', '500 mg', 'tab', false],
  ['ORS', 'Oral rehydration salts', 'sachet', '20.5 g', 'sachet', false],
  ['ZINC20', 'Zinc sulfate', 'tablet', '20 mg', 'tab', false],
  ['ALU', 'Artemether/lumefantrine', 'tablet', '20/120 mg', 'tab', false],
  ['MORPH10', 'Morphine sulfate', 'injection', '10 mg/ml', 'amp', true],
  ['DIAZ5', 'Diazepam', 'tablet', '5 mg', 'tab', true],
] as const;

async function main(): Promise<void> {
  await withTx(async (conn) => {
    const f = FACILITY;
    await conn.query('INSERT IGNORE INTO facilities (code, name, min_shelf_life_days) VALUES (?, ?, ?)', [f.code, f.name, f.minShelfLifeDays]);
    await emit(conn, [{ entity: 'facility', id: f.code, scope: f.code, data: { id: f.code, ...f } }]);
    for (const [code, genericName, form, strength, unit, controlled] of PRODUCTS) {
      await conn.query('INSERT IGNORE INTO products (code, generic_name, form, strength, unit, controlled) VALUES (?, ?, ?, ?, ?, ?)', [code, genericName, form, strength, unit, controlled ? 1 : 0]);
      await emit(conn, [{ entity: 'product', id: code, data: { id: code, code, genericName, form, strength, unit, controlled, leadTimeDays: 14, reviewDays: 30, safetyDays: 7 } }]);
    }
  });
  console.log('Seed complete.');
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
