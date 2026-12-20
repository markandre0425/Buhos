import { Hono } from 'hono';
import { z } from 'zod';
import type { AuthContext, Env, ProjectRow } from '../env';
import { hashSecret, randomToken, sha256Hex } from '../lib/crypto';
import { requireManager, requireProjectAccess } from '../middleware/auth';

const DEFAULT_PH_STAGES = [
  { sortOrder: 1, name: 'Excavation & Site Prep', weightBps: 1000 },
  { sortOrder: 2, name: 'Footings & Tie Beams', weightBps: 2000 },
  { sortOrder: 3, name: 'Columns & Slabs', weightBps: 2500 },
  { sortOrder: 4, name: 'Masonry & Roofing', weightBps: 2000 },
  { sortOrder: 5, name: 'Rough-ins (Electrical & Plumbing)', weightBps: 1000 },
  { sortOrder: 6, name: 'Finishing & Punchlist', weightBps: 1500 },
];

const createProjectSchema = z.object({
  name: z.string().min(2).max(120),
  location: z.string().max(120).default(''),
  buildMode: z.enum(['turnkey', 'self_managed']).default('turnkey'),
  contractAmountCentavos: z.number().int().nonnegative().default(0),
  downpaymentPctBps: z.number().int().min(0).max(10000).default(2000),
  downpaymentPaidCentavos: z.number().int().nonnegative().default(0),
  retentionPctBps: z.number().int().min(0).max(10000).default(1000),
  defaultCutoffMode: z.enum(['mon_sat', 'mon_sun']).default('mon_sat'),
  sundayMultiplierBps: z.number().int().min(10000).max(30000).default(10000),
  foremanPin: z.string().regex(/^\d{4}$/).optional().or(z.literal('')),
  ownerPin: z.string().regex(/^\d{4}$/).optional().or(z.literal('')),
});

const updateSettingsSchema = z.object({
  buildMode: z.enum(['turnkey', 'self_managed']).optional(),
  shareMaterialsWithOwner: z.boolean().optional(),
  sharePayrollWithOwner: z.boolean().optional(),
  defaultCutoffMode: z.enum(['mon_sat', 'mon_sun']).optional(),
  sundayMultiplierBps: z.number().int().min(10000).max(30000).optional(),
  contractAmountCentavos: z.number().int().nonnegative().optional(),
  downpaymentPaidCentavos: z.number().int().nonnegative().optional(),
  foremanPin: z.string().regex(/^\d{4}$/).nullable().optional(),
  ownerPin: z.string().regex(/^\d{4}$/).nullable().optional(),
});

export const projectsRoutes = new Hono<{
  Bindings: Env;
  Variables: { auth: AuthContext; project: ProjectRow };
}>();

projectsRoutes.get('/', requireManager, async (c) => {
  const auth = c.get('auth');
  const { results } = await c.env.DB.prepare(
    `SELECT id, name, location, build_mode, share_materials_with_owner, share_payroll_with_owner,
            contract_amount_centavos, downpayment_pct_bps, downpayment_paid_centavos, retention_pct_bps,
            default_cutoff_mode, sunday_multiplier_bps, status, created_at
     FROM projects WHERE manager_id = ? ORDER BY created_at DESC`
  )
    .bind(auth.userId)
    .all();

  return c.json({ projects: results });
});

projectsRoutes.post('/', requireManager, async (c) => {
  const auth = c.get('auth');
  const parsed = createProjectSchema.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json({ error: 'Invalid project payload', details: parsed.error.flatten() }, 400);
  }

  const countRow = await c.env.DB.prepare(
    `SELECT COUNT(*) as cnt FROM projects WHERE manager_id = ? AND status = 'active'`
  )
    .bind(auth.userId)
    .first<{ cnt: number }>();

  if ((countRow?.cnt ?? 0) >= 5) {
    return c.json({ error: 'v1 pilot supports up to 5 active projects per workspace.' }, 400);
  }

  const payload = parsed.data;
  const projectId = crypto.randomUUID();
  const foremanToken = randomToken(18);
  const ownerToken = randomToken(18);
  const foremanTokenHash = await sha256Hex(foremanToken);
  const ownerTokenHash = await sha256Hex(ownerToken);
  const foremanPinHash = payload.foremanPin ? await hashSecret(payload.foremanPin) : null;
  const ownerPinHash = payload.ownerPin ? await hashSecret(payload.ownerPin) : null;
  const isSelf = payload.buildMode === 'self_managed' ? 1 : 0;

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO projects (
        id, manager_id, name, location, build_mode, share_materials_with_owner, share_payroll_with_owner,
        contract_amount_centavos, downpayment_pct_bps, downpayment_paid_centavos, retention_pct_bps,
        default_cutoff_mode, sunday_multiplier_bps, foreman_token_hash, foreman_pin_hash,
        owner_token_hash, owner_pin_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      projectId,
      auth.userId,
      payload.name,
      payload.location,
      payload.buildMode,
      isSelf,
      isSelf,
      payload.contractAmountCentavos,
      payload.downpaymentPctBps,
      payload.downpaymentPaidCentavos,
      payload.retentionPctBps,
      payload.defaultCutoffMode,
      payload.sundayMultiplierBps,
      foremanTokenHash,
      foremanPinHash,
      ownerTokenHash,
      ownerPinHash
    ),
  ];

  for (const stage of DEFAULT_PH_STAGES) {
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO milestones (id, project_id, sort_order, name, weight_bps, status)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        projectId,
        stage.sortOrder,
        stage.name,
        stage.weightBps,
        stage.sortOrder === 1 ? 'active' : 'upcoming'
      )
    );
  }

  await c.env.DB.batch(stmts);

  return c.json(
    {
      projectId,
      foremanToken,
      ownerToken,
    },
    201
  );
});

projectsRoutes.get('/:projectId/summary', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');

  const milestones = await c.env.DB.prepare(
    'SELECT * FROM milestones WHERE project_id = ? ORDER BY sort_order ASC'
  )
    .bind(project.id)
    .all();

  const ledgerAgg = await c.env.DB.prepare(
    `SELECT entry_type, COALESCE(SUM(amount_centavos), 0) as total
     FROM ledger_entries WHERE project_id = ? GROUP BY entry_type`
  )
    .bind(project.id)
    .all<{ entry_type: string; total: number }>();

  const totals: Record<string, number> = {};
  for (const row of ledgerAgg.results) {
    totals[row.entry_type] = row.total;
  }

  const canSeeMaterials =
    auth.role === 'manager' ||
    (auth.role === 'owner' && project.share_materials_with_owner === 1);
  const canSeePayroll =
    auth.role === 'manager' ||
    (auth.role === 'owner' && project.share_payroll_with_owner === 1);

  return c.json({
    role: auth.role,
    project: {
      id: project.id,
      name: project.name,
      location: project.location,
      buildMode: project.build_mode,
      shareMaterialsWithOwner: project.share_materials_with_owner === 1,
      sharePayrollWithOwner: project.share_payroll_with_owner === 1,
      contractAmountCentavos: auth.role === 'foreman' ? null : project.contract_amount_centavos,
      downpaymentPctBps: auth.role === 'foreman' ? null : project.downpayment_pct_bps,
      downpaymentPaidCentavos: auth.role === 'foreman' ? null : project.downpayment_paid_centavos,
      retentionPctBps: auth.role === 'foreman' ? null : project.retention_pct_bps,
      defaultCutoffMode: project.default_cutoff_mode,
      sundayMultiplierBps: project.sunday_multiplier_bps,
      hasForemanPin: Boolean(project.foreman_pin_hash),
      hasOwnerPin: Boolean(project.owner_pin_hash),
    },
    milestones: milestones.results,
    ledgerTotals: {
      materialActualCentavos: canSeeMaterials ? (totals.material_actual ?? 0) : null,
      laborActualCentavos: canSeePayroll ? (totals.labor_actual ?? 0) : null,
      ownerPaymentCentavos: auth.role === 'foreman' ? null : (totals.owner_payment ?? 0),
    },
  });
});

projectsRoutes.patch('/:projectId/settings', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');
  if (auth.role !== 'manager') return c.json({ error: 'Manager only' }, 403);

  const parsed = updateSettingsSchema.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json({ error: 'Invalid settings', details: parsed.error.flatten() }, 400);
  }
  const payload = parsed.data;

  const nextBuildMode = payload.buildMode ?? project.build_mode;
  const shareMat =
    payload.shareMaterialsWithOwner !== undefined
      ? payload.shareMaterialsWithOwner ? 1 : 0
      : payload.buildMode !== undefined
        ? payload.buildMode === 'self_managed' ? 1 : 0
        : project.share_materials_with_owner;
  const sharePay =
    payload.sharePayrollWithOwner !== undefined
      ? payload.sharePayrollWithOwner ? 1 : 0
      : payload.buildMode !== undefined
        ? payload.buildMode === 'self_managed' ? 1 : 0
        : project.share_payroll_with_owner;

  const foremanPinHash =
    payload.foremanPin === undefined
      ? project.foreman_pin_hash
      : payload.foremanPin === null
        ? null
        : await hashSecret(payload.foremanPin);
  const ownerPinHash =
    payload.ownerPin === undefined
      ? project.owner_pin_hash
      : payload.ownerPin === null
        ? null
        : await hashSecret(payload.ownerPin);

  await c.env.DB.prepare(
    `UPDATE projects SET
      build_mode = ?,
      share_materials_with_owner = ?,
      share_payroll_with_owner = ?,
      default_cutoff_mode = ?,
      sunday_multiplier_bps = ?,
      contract_amount_centavos = ?,
      downpayment_paid_centavos = ?,
      foreman_pin_hash = ?,
      owner_pin_hash = ?
     WHERE id = ?`
  )
    .bind(
      nextBuildMode,
      shareMat,
      sharePay,
      payload.defaultCutoffMode ?? project.default_cutoff_mode,
      payload.sundayMultiplierBps ?? project.sunday_multiplier_bps,
      payload.contractAmountCentavos ?? project.contract_amount_centavos,
      payload.downpaymentPaidCentavos ?? project.downpayment_paid_centavos,
      foremanPinHash,
      ownerPinHash,
      project.id
    )
    .run();

  return c.json({ ok: true });
});

projectsRoutes.post('/:projectId/rotate-link', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');
  if (auth.role !== 'manager') return c.json({ error: 'Manager only' }, 403);

  const body = (await c.req.json()) as { role?: 'foreman' | 'owner' };
  if (body.role !== 'foreman' && body.role !== 'owner') {
    return c.json({ error: 'Specify role: foreman or owner' }, 400);
  }

  const newToken = randomToken(18);
  const newHash = await sha256Hex(newToken);
  const col = body.role === 'foreman' ? 'foreman_token_hash' : 'owner_token_hash';

  await c.env.DB.prepare(`UPDATE projects SET ${col} = ? WHERE id = ?`)
    .bind(newHash, project.id)
    .run();

  return c.json({ role: body.role, token: newToken });
});
