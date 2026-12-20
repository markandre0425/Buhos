import { Hono } from 'hono';
import { z } from 'zod';
import type { AuthContext, Env, ProjectRow } from '../env';
import { requireProjectAccess } from '../middleware/auth';
import { compareHardwareCanvass } from '../../../src/domain/canvassMath';

const supplierSchema = z.object({
  name: z.string().min(1).max(120),
  phone: z.string().max(40).default(''),
  deliveryFeeCentavos: z.number().int().nonnegative().default(0),
  freeDeliveryThresholdCentavos: z.number().int().nonnegative().nullable().default(null),
});

const bomItemSchema = z.object({
  milestoneId: z.string().min(1),
  name: z.string().min(1).max(160),
  unit: z.string().min(1).max(30),
  quantity: z.number().positive(),
  estimatedUnitCentavos: z.number().int().nonnegative().default(0),
});

const quoteSchema = z.object({
  bomItemId: z.string().min(1),
  supplierId: z.string().min(1),
  unitPriceCentavos: z.number().int().nonnegative(),
});

const approvePoSchema = z.object({
  bomItemId: z.string().min(1),
  supplierId: z.string().min(1),
});

const receiveDrSchema = z.object({
  bomItemId: z.string().min(1),
  supplierId: z.string().min(1).optional(),
  drNumber: z.string().max(60).default(''),
  qtyReceived: z.number().positive(),
  photoR2Key: z.string().nullable().optional(),
  idempotencyKey: z.string().min(4).max(120).optional(),
});

export const canvassRoutes = new Hono<{
  Bindings: Env;
  Variables: { auth: AuthContext; project: ProjectRow };
}>();

canvassRoutes.get('/:projectId', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');

  // Enforce Turnkey privacy for Homeowner
  if (auth.role === 'owner' && project.share_materials_with_owner !== 1) {
    return c.json({ error: 'Materials & Canvass are private in Turnkey mode.' }, 403);
  }

  const [suppliersRes, itemsRes, quotesRes, drsRes] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM suppliers WHERE project_id = ?').bind(project.id).all<any>(),
    c.env.DB.prepare('SELECT * FROM bom_items WHERE project_id = ?').bind(project.id).all<any>(),
    c.env.DB.prepare(
      `SELECT sq.* FROM supplier_quotes sq
       JOIN bom_items b ON b.id = sq.bom_item_id
       WHERE b.project_id = ?`
    )
      .bind(project.id)
      .all<any>(),
    c.env.DB.prepare(
      'SELECT * FROM delivery_receipts WHERE project_id = ? ORDER BY received_at DESC'
    )
      .bind(project.id)
      .all<any>(),
  ]);

  // Foreman only sees pending PO items to receive (no unit prices or supplier quotes)
  if (auth.role === 'foreman') {
    const supplierMap = new Map(suppliersRes.results.map((s) => [s.id, s.name]));
    const selectedQuoteByItem = new Map(
      quotesRes.results
        .filter((q) => q.is_selected === 1)
        .map((q) => [q.bom_item_id, q.supplier_id])
    );
    const pendingDeliveries = itemsRes.results
      .filter((i) => i.status === 'po_approved' || i.status === 'partially_received')
      .map((i) => {
        const sid = selectedQuoteByItem.get(i.id) ?? null;
        return {
          id: i.id,
          milestoneId: i.milestone_id,
          name: i.name,
          unit: i.unit,
          quantity: i.quantity,
          status: i.status,
          supplierId: sid,
          supplierName: sid ? supplierMap.get(sid) ?? 'Approved Supplier' : 'Assigned Hardware',
        };
      });
    return c.json({ pendingDeliveries });
  }

  const comparison = compareHardwareCanvass(
    itemsRes.results.map((i) => ({
      id: i.id,
      name: i.name,
      unit: i.unit,
      quantity: i.quantity,
      estimatedUnitCentavos: i.estimated_unit_centavos,
    })),
    suppliersRes.results.map((s) => ({
      id: s.id,
      name: s.name,
      deliveryFeeCentavos: s.delivery_fee_centavos,
      freeDeliveryThresholdCentavos: s.free_delivery_threshold_centavos,
    })),
    quotesRes.results.map((q) => ({
      bomItemId: q.bom_item_id,
      supplierId: q.supplier_id,
      unitPriceCentavos: q.unit_price_centavos,
    }))
  );

  return c.json({
    suppliers: suppliersRes.results,
    bomItems: itemsRes.results,
    quotes: quotesRes.results,
    deliveryReceipts: drsRes.results,
    comparison,
  });
});

canvassRoutes.post('/:projectId/suppliers', requireProjectAccess, async (c) => {
  if (c.get('auth').role !== 'manager') return c.json({ error: 'Manager only' }, 403);
  const parsed = supplierSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid supplier' }, 400);

  const id = crypto.randomUUID();
  const payload = parsed.data;
  await c.env.DB.prepare(
    `INSERT INTO suppliers (id, project_id, name, phone, delivery_fee_centavos, free_delivery_threshold_centavos)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(id, c.get('project').id, payload.name, payload.phone, payload.deliveryFeeCentavos, payload.freeDeliveryThresholdCentavos)
    .run();

  return c.json({ id }, 201);
});

canvassRoutes.post('/:projectId/items', requireProjectAccess, async (c) => {
  if (c.get('auth').role !== 'manager') return c.json({ error: 'Manager only' }, 403);
  const parsed = bomItemSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid BOM item' }, 400);

  const id = crypto.randomUUID();
  const payload = parsed.data;
  await c.env.DB.prepare(
    `INSERT INTO bom_items (id, project_id, milestone_id, name, unit, quantity, estimated_unit_centavos)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, c.get('project').id, payload.milestoneId, payload.name, payload.unit, payload.quantity, payload.estimatedUnitCentavos)
    .run();

  return c.json({ id }, 201);
});

canvassRoutes.post('/:projectId/quotes', requireProjectAccess, async (c) => {
  if (c.get('auth').role !== 'manager') return c.json({ error: 'Manager only' }, 403);
  const parsed = quoteSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid quote' }, 400);

  const projectId = c.get('project').id;
  const payload = parsed.data;
  const [item, supplier] = await Promise.all([
    c.env.DB.prepare('SELECT id FROM bom_items WHERE id = ? AND project_id = ?')
      .bind(payload.bomItemId, projectId)
      .first(),
    c.env.DB.prepare('SELECT id FROM suppliers WHERE id = ? AND project_id = ?')
      .bind(payload.supplierId, projectId)
      .first(),
  ]);
  if (!item || !supplier) {
    return c.json({ error: 'BOM item or supplier does not belong to this project' }, 404);
  }

  await c.env.DB.prepare(
    `INSERT INTO supplier_quotes (id, bom_item_id, supplier_id, unit_price_centavos)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(bom_item_id, supplier_id) DO UPDATE SET
       unit_price_centavos = excluded.unit_price_centavos,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
  )
    .bind(crypto.randomUUID(), payload.bomItemId, payload.supplierId, payload.unitPriceCentavos)
    .run();

  return c.json({ ok: true });
});

canvassRoutes.post('/:projectId/approve-po', requireProjectAccess, async (c) => {
  if (c.get('auth').role !== 'manager') return c.json({ error: 'Manager only' }, 403);
  const parsed = approvePoSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid PO approval' }, 400);

  const projectId = c.get('project').id;
  const { bomItemId, supplierId } = parsed.data;
  const [item, supplier] = await Promise.all([
    c.env.DB.prepare('SELECT id FROM bom_items WHERE id = ? AND project_id = ?')
      .bind(bomItemId, projectId)
      .first(),
    c.env.DB.prepare('SELECT id FROM suppliers WHERE id = ? AND project_id = ?')
      .bind(supplierId, projectId)
      .first(),
  ]);
  if (!item || !supplier) {
    return c.json({ error: 'BOM item or supplier does not belong to this project' }, 404);
  }

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE supplier_quotes SET is_selected = 0 WHERE bom_item_id = ?').bind(bomItemId),
    c.env.DB.prepare('UPDATE supplier_quotes SET is_selected = 1 WHERE bom_item_id = ? AND supplier_id = ?').bind(
      bomItemId,
      supplierId
    ),
    c.env.DB.prepare(`UPDATE bom_items SET status = 'po_approved' WHERE id = ? AND project_id = ?`).bind(
      bomItemId,
      projectId
    ),
  ]);

  return c.json({ ok: true });
});

canvassRoutes.post('/:projectId/receive-dr', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');
  if (auth.role !== 'manager' && auth.role !== 'foreman') {
    return c.json({ error: 'Forbidden' }, 403);
  }

  const parsed = receiveDrSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid delivery receipt' }, 400);

  const payload = parsed.data;
  if (payload.idempotencyKey) {
    const existing = await c.env.DB.prepare(
      'SELECT id FROM delivery_receipts WHERE idempotency_key = ?'
    )
      .bind(payload.idempotencyKey)
      .first<{ id: string }>();
    if (existing) {
      return c.json({ id: existing.id, deduplicated: true });
    }
  }

  const item = await c.env.DB.prepare(
    'SELECT * FROM bom_items WHERE id = ? AND project_id = ?'
  )
    .bind(payload.bomItemId, project.id)
    .first<any>();
  if (!item) return c.json({ error: 'BOM item not found' }, 404);

  const selectedQuote = await c.env.DB.prepare(
    `SELECT * FROM supplier_quotes WHERE bom_item_id = ? ${
      payload.supplierId ? 'AND supplier_id = ?' : 'ORDER BY is_selected DESC, unit_price_centavos ASC'
    } LIMIT 1`
  )
    .bind(...(payload.supplierId ? [payload.bomItemId, payload.supplierId] : [payload.bomItemId]))
    .first<any>();

  const supplierId = selectedQuote?.supplier_id ?? payload.supplierId;
  if (!supplierId) {
    return c.json({ error: 'No supplier quote found for this BOM item' }, 400);
  }

  const unitPriceCentavos =
    selectedQuote?.unit_price_centavos ?? item.estimated_unit_centavos;
  const totalCentavos = Math.round(payload.qtyReceived * unitPriceCentavos);

  const priorRecv = await c.env.DB.prepare(
    'SELECT COALESCE(SUM(qty_received), 0) as qty FROM delivery_receipts WHERE bom_item_id = ?'
  )
    .bind(payload.bomItemId)
    .first<{ qty: number }>();

  const newStatus =
    (priorRecv?.qty ?? 0) + payload.qtyReceived >= item.quantity
      ? 'received'
      : 'partially_received';

  const drId = crypto.randomUUID();
  const ledgerId = crypto.randomUUID();
  const today = new Date().toISOString().slice(0, 10);

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO delivery_receipts (
        id, project_id, bom_item_id, supplier_id, milestone_id, dr_number,
        qty_received, unit_price_centavos, total_centavos, photo_r2_key,
        received_by_role, idempotency_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      drId,
      project.id,
      item.id,
      supplierId,
      item.milestone_id,
      payload.drNumber,
      payload.qtyReceived,
      unitPriceCentavos,
      totalCentavos,
      payload.photoR2Key ?? null,
      auth.role,
      payload.idempotencyKey ?? null
    ),
    c.env.DB.prepare('UPDATE bom_items SET status = ? WHERE id = ?').bind(
      newStatus,
      item.id
    ),
    c.env.DB.prepare(
      `INSERT INTO ledger_entries (
        id, project_id, milestone_id, entry_type, source_table, source_id,
        amount_centavos, description, entry_date
      ) VALUES (?, ?, ?, 'material_actual', 'delivery_receipts', ?, ?, ?, ?)`
    ).bind(
      ledgerId,
      project.id,
      item.milestone_id,
      drId,
      totalCentavos,
      `DR ${payload.drNumber || drId.slice(0, 6)}: ${payload.qtyReceived} ${item.unit} ${item.name}`,
      today
    ),
  ]);

  return c.json(
    {
      id: drId,
      status: newStatus,
      // Do not leak peso total to Foreman
      totalCentavos: auth.role === 'foreman' ? null : totalCentavos,
    },
    201
  );
});
