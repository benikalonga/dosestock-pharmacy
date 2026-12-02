import { Router } from 'express';
import { z } from 'zod';
import { reorderQty, type Batch } from '@dosestock/shared';
import { pool } from '../db/pool';
import { ah } from '../http/context';

export const domainRouter = Router();

/** Controlled-drug register with running balance per product. */
domainRouter.get(
  '/reports/controlled-register',
  ah(async (req, res) => {
    const { facility, product } = z.object({ facility: z.string(), product: z.string() }).parse(req.query);
    const rows = await pool.query(
      `SELECT m.moved_at, m.kind, m.ref, b.batch_no, m.qty, m.actor, m.witness,
              CAST(SUM(m.qty) OVER (ORDER BY m.moved_at, m.id) AS SIGNED) AS balance
       FROM movements m JOIN batches b ON b.id = m.batch_id JOIN products p ON p.code = m.product_code
       WHERE m.facility_code = ? AND m.product_code = ? AND p.controlled = 1 ORDER BY m.moved_at, m.id`,
      [facility, product],
    );
    res.json({ facility, product, rows });
  }),
);

/** Reorder suggestions from 30-day average consumption. */
domainRouter.get(
  '/reports/reorder',
  ah(async (req, res) => {
    const { facility } = z.object({ facility: z.string() }).parse(req.query);
    const today = new Date().toISOString().slice(0, 10);
    const products = await pool.query('SELECT * FROM products');
    const batches: Batch[] = (await pool.query('SELECT * FROM batches WHERE facility_code = ?', [facility])).map((b: Record<string, unknown>) => ({ id: String(b.id), productCode: String(b.product_code), batchNo: String(b.batch_no), expiry: String(b.expiry), qty: Number(b.qty), status: b.status as Batch['status'] }));
    const use = await pool.query("SELECT product_code, -SUM(qty) / 30 AS avg FROM movements WHERE facility_code = ? AND kind = 'DISPENSE' AND moved_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) GROUP BY product_code", [facility]);
    const rows = products.map((p: Record<string, unknown>) => {
      const avg = Number(use.find((u: { product_code: string }) => u.product_code === p.code)?.avg ?? 0);
      return { product: p.code, avgDailyUse: Math.round(avg * 100) / 100, suggested: reorderQty({ leadTimeDays: Number(p.lead_time_days), reviewDays: Number(p.review_days), safetyDays: Number(p.safety_days) }, avg, batches, String(p.code), today) };
    });
    res.json({ facility, rows: rows.filter((r: { suggested: number }) => r.suggested > 0) });
  }),
);
