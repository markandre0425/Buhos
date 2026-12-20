import { Hono } from 'hono';
import { z } from 'zod';
import type { AuthContext, Env, ProjectRow } from '../env';
import { requireProjectAccess } from '../middleware/auth';
import { computeChangeOrderTotal } from '../../../src/domain/billingMath';

const updateMilestoneSchema = z.object({
  accomplishedBps: z.number().int().min(0).max(10000).optional(),
  status: z.enum(['upcoming', 'active', 'completed']).optional(),
  materialBudgetCentavos: z.number().int().nonnegative().optional(),
  laborBudgetCentavos: z.number().int().nonnegative().optional(),
});

const sitePhotoSchema = z.object({
  milestoneId: z.string().min(1),
  caption: z.string().max(200).default(''),
  r2Key: z.string().min(1),
  idempotencyKey: z.string().min(4).max(120).optional(),
});

const createCoSchema = z.object({
  milestoneId: z.string().nullable().optional(),
  title: z.string().min(2).max(140),
  description: z.string().max(500).default(''),
  baseCostCentavos: z.number().int().nonnegative(),
  markupBps: z.number().int().min(0).max(10000).default(1500),
});

export const milestonesRoutes = new Hono<{
  Bindings: Env;
  Variables: { auth: AuthContext; project: ProjectRow };
}>();

milestonesRoutes.get('/:projectId', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');

  const [milestonesRes, photosRes, cosRes, ledgerRes] = await Promise.all([
    c.env.DB.prepare(
      'SELECT * FROM milestones WHERE project_id = ? ORDER BY sort_order ASC'
    )
      .bind(project.id)
      .all<any>(),
    c.env.DB.prepare(
      'SELECT * FROM site_photos WHERE project_id = ? ORDER BY taken_at DESC LIMIT 60'
    )
      .bind(project.id)
      .all<any>(),
    auth.role === 'foreman'
      ? Promise.resolve({ results: [] })
      : c.env.DB.prepare(
          'SELECT * FROM change_orders WHERE project_id = ? ORDER BY co_number DESC'
        )
          .bind(project.id)
          .all<any>(),
    c.env.DB.prepare(
      `SELECT milestone_id, entry_type, COALESCE(SUM(amount_centavos), 0) as total
       FROM ledger_entries WHERE project_id = ? AND milestone_id IS NOT NULL
       GROUP BY milestone_id, entry_type`
    )
      .bind(project.id)
      .all<{ milestone_id: string; entry_type: string; total: number }>(),
  ]);

  const canSeeMaterials =
    auth.role === 'manager' ||
    (auth.role === 'owner' && project.share_materials_with_owner === 1);
  const canSeePayroll =
    auth.role === 'manager' ||
    (auth.role === 'owner' && project.share_payroll_with_owner === 1);

  const spendByMilestone = new Map<string, { material: number; labor: number }>();
  for (const row of ledgerRes.results) {
    const cur = spendByMilestone.get(row.milestone_id) ?? { material: 0, labor: 0 };
    if (row.entry_type === 'material_actual') cur.material = row.total;
    if (row.entry_type === 'labor_actual') cur.labor = row.total;
    spendByMilestone.set(row.milestone_id, cur);
  }

  const milestones = milestonesRes.results.map((m) => {
    const spend = spendByMilestone.get(m.id) ?? { material: 0, labor: 0 };
    return {
      ...m,
      material_actual_centavos: canSeeMaterials ? spend.material : null,
      labor_actual_centavos: canSeePayroll ? spend.labor : null,
      material_budget_centavos: canSeeMaterials ? m.material_budget_centavos : null,
      labor_budget_centavos: canSeePayroll ? m.labor_budget_centavos : null,
    };
  });

  return c.json({
    milestones,
    sitePhotos: photosRes.results,
    changeOrders: cosRes.results,
  });
});

milestonesRoutes.patch('/:projectId/:milestoneId', requireProjectAccess, async (c) => {
  if (c.get('auth').role !== 'manager') return c.json({ error: 'Manager only' }, 403);
  const parsed = updateMilestoneSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid milestone update' }, 400);

  const milestoneId = c.req.param('milestoneId');
  const existing = await c.env.DB.prepare(
    'SELECT * FROM milestones WHERE id = ? AND project_id = ?'
  )
    .bind(milestoneId, c.get('project').id)
    .first<any>();
  if (!existing) return c.json({ error: 'Milestone not found' }, 404);

  const payload = parsed.data;
  const accomplished = payload.accomplishedBps ?? existing.accomplished_bps;
  const status =
    payload.status ??
    (accomplished >= 10000 ? 'completed' : accomplished > 0 ? 'active' : existing.status);

  await c.env.DB.prepare(
    `UPDATE milestones SET
      accomplished_bps = ?,
      status = ?,
      material_budget_centavos = ?,
      labor_budget_centavos = ?
     WHERE id = ?`
  )
    .bind(
      accomplished,
      status,
      payload.materialBudgetCentavos ?? existing.material_budget_centavos,
      payload.laborBudgetCentavos ?? existing.labor_budget_centavos,
      milestoneId
    )
    .run();

  return c.json({ ok: true });
});

milestonesRoutes.post('/:projectId/photos', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  if (auth.role !== 'manager' && auth.role !== 'foreman') {
    return c.json({ error: 'Forbidden' }, 403);
  }
  const parsed = sitePhotoSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid photo payload' }, 400);

  const payload = parsed.data;
  if (payload.idempotencyKey) {
    const existing = await c.env.DB.prepare(
      'SELECT id FROM site_photos WHERE idempotency_key = ?'
    )
      .bind(payload.idempotencyKey)
      .first<{ id: string }>();
    if (existing) return c.json({ id: existing.id, deduplicated: true });
  }

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO site_photos (id, project_id, milestone_id, caption, r2_key, uploaded_by_role, idempotency_key)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      c.get('project').id,
      payload.milestoneId,
      payload.caption,
      payload.r2Key,
      auth.role,
      payload.idempotencyKey ?? null
    )
    .run();

  return c.json({ id }, 201);
});

milestonesRoutes.post('/:projectId/change-orders', requireProjectAccess, async (c) => {
  if (c.get('auth').role !== 'manager') return c.json({ error: 'Manager only' }, 403);
  const parsed = createCoSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid change order' }, 400);

  const projectId = c.get('project').id;
  const maxRow = await c.env.DB.prepare(
    'SELECT COALESCE(MAX(co_number), 0) as maxNo FROM change_orders WHERE project_id = ?'
  )
    .bind(projectId)
    .first<{ maxNo: number }>();

  const payload = parsed.data;
  const totalCentavos = computeChangeOrderTotal(payload.baseCostCentavos, payload.markupBps);
  const id = crypto.randomUUID();

  await c.env.DB.prepare(
    `INSERT INTO change_orders (
      id, project_id, milestone_id, co_number, title, description,
      base_cost_centavos, markup_bps, total_centavos, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
  )
    .bind(
      id,
      projectId,
      payload.milestoneId ?? null,
      (maxRow?.maxNo ?? 0) + 1,
      payload.title,
      payload.description,
      payload.baseCostCentavos,
      payload.markupBps,
      totalCentavos
    )
    .run();

  return c.json({ id, totalCentavos }, 201);
});

milestonesRoutes.post('/:projectId/change-orders/:coId/approve', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  if (auth.role !== 'manager' && auth.role !== 'owner') {
    return c.json({ error: 'Forbidden' }, 403);
  }
  const coId = c.req.param('coId');
  await c.env.DB.prepare(
    `UPDATE change_orders SET status = 'approved', approved_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ? AND project_id = ? AND status = 'pending'`
  )
    .bind(coId, c.get('project').id)
    .run();

  return c.json({ ok: true });
});
