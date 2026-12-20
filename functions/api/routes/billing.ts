import { Hono } from 'hono';
import { z } from 'zod';
import type { AuthContext, Env, ProjectRow } from '../env';
import { requireProjectAccess } from '../middleware/auth';
import {
  computeOverallAccomplishedBps,
  computeProgressBilling,
} from '../../../src/domain/billingMath';

const paymentProofSchema = z.object({
  method: z.enum(['bank_transfer', 'gcash', 'check', 'cash']),
  referenceNo: z.string().max(80).default(''),
  amountCentavos: z.number().int().positive(),
  photoR2Key: z.string().nullable().optional(),
});

export const billingRoutes = new Hono<{
  Bindings: Env;
  Variables: { auth: AuthContext; project: ProjectRow };
}>();

billingRoutes.get('/:projectId', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');
  if (auth.role === 'foreman') return c.json({ error: 'Forbidden' }, 403);

  const [milestonesRes, billingsRes, unbilledCosRes, proofsRes] = await Promise.all([
    c.env.DB.prepare('SELECT weight_bps, accomplished_bps FROM milestones WHERE project_id = ?')
      .bind(project.id)
      .all<{ weight_bps: number; accomplished_bps: number }>(),
    c.env.DB.prepare(
      'SELECT * FROM progress_billings WHERE project_id = ? ORDER BY billing_number DESC'
    )
      .bind(project.id)
      .all<any>(),
    c.env.DB.prepare(
      `SELECT * FROM change_orders
       WHERE project_id = ? AND status = 'approved' AND billed_in_progress_billing_id IS NULL`
    )
      .bind(project.id)
      .all<any>(),
    c.env.DB.prepare(
      `SELECT pp.* FROM payment_proofs pp
       JOIN progress_billings pb ON pb.id = pp.progress_billing_id
       WHERE pb.project_id = ? ORDER BY pp.created_at DESC`
    )
      .bind(project.id)
      .all<any>(),
  ]);

  const overallAccomplishedBps = computeOverallAccomplishedBps(
    milestonesRes.results.map((m) => ({
      weightBps: m.weight_bps,
      accomplishedBps: m.accomplished_bps,
    }))
  );

  const prevBaseBillings = billingsRes.results
    .filter((b) => b.status !== 'draft')
    .reduce(
      (sum, b) => sum + (b.net_collectible_centavos - b.change_orders_centavos),
      0
    );

  const unbilledCosTotal = unbilledCosRes.results.reduce(
    (sum, co) => sum + co.total_centavos,
    0
  );

  const preview = computeProgressBilling({
    contractAmountCentavos: project.contract_amount_centavos,
    downpaymentPctBps: project.downpayment_pct_bps,
    downpaymentPaidCentavos: project.downpayment_paid_centavos,
    retentionPctBps: project.retention_pct_bps,
    overallAccomplishedBps,
    previousBaseBillingsCentavos: prevBaseBillings,
    unbilledApprovedChangeOrdersCentavos: unbilledCosTotal,
  });

  const totalApprovedCos = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(total_centavos), 0) as total FROM change_orders
     WHERE project_id = ? AND status = 'approved'`
  )
    .bind(project.id)
    .first<{ total: number }>();

  const totalPaidBillings = billingsRes.results
    .filter((b) => b.status === 'paid')
    .reduce((sum, b) => sum + b.net_collectible_centavos, 0);

  return c.json({
    preview,
    billings: billingsRes.results,
    paymentProofs: proofsRes.results,
    unbilledChangeOrders: unbilledCosRes.results,
    contractSummary: {
      baseContractCentavos: project.contract_amount_centavos,
      approvedChangeOrdersCentavos: totalApprovedCos?.total ?? 0,
      downpaymentPaidCentavos: project.downpayment_paid_centavos,
      totalReleasedCentavos: project.downpayment_paid_centavos + totalPaidBillings,
      cumulativeRetentionHeldCentavos: preview.cumulativeRetentionCentavos,
      remainingBalanceCentavos: Math.max(
        0,
        project.contract_amount_centavos +
          (totalApprovedCos?.total ?? 0) -
          (project.downpayment_paid_centavos + totalPaidBillings)
      ),
    },
  });
});

billingRoutes.post('/:projectId/issue', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');
  if (auth.role !== 'manager') return c.json({ error: 'Manager only' }, 403);

  const [milestonesRes, billingsRes, unbilledCosRes] = await Promise.all([
    c.env.DB.prepare('SELECT weight_bps, accomplished_bps FROM milestones WHERE project_id = ?')
      .bind(project.id)
      .all<{ weight_bps: number; accomplished_bps: number }>(),
    c.env.DB.prepare('SELECT * FROM progress_billings WHERE project_id = ?')
      .bind(project.id)
      .all<any>(),
    c.env.DB.prepare(
      `SELECT * FROM change_orders
       WHERE project_id = ? AND status = 'approved' AND billed_in_progress_billing_id IS NULL`
    )
      .bind(project.id)
      .all<any>(),
  ]);

  const overallAccomplishedBps = computeOverallAccomplishedBps(
    milestonesRes.results.map((m) => ({
      weightBps: m.weight_bps,
      accomplishedBps: m.accomplished_bps,
    }))
  );

  const prevBaseBillings = billingsRes.results
    .filter((b) => b.status !== 'draft')
    .reduce(
      (sum, b) => sum + (b.net_collectible_centavos - b.change_orders_centavos),
      0
    );

  const unbilledCosTotal = unbilledCosRes.results.reduce(
    (sum, co) => sum + co.total_centavos,
    0
  );

  const snap = computeProgressBilling({
    contractAmountCentavos: project.contract_amount_centavos,
    downpaymentPctBps: project.downpayment_pct_bps,
    downpaymentPaidCentavos: project.downpayment_paid_centavos,
    retentionPctBps: project.retention_pct_bps,
    overallAccomplishedBps,
    previousBaseBillingsCentavos: prevBaseBillings,
    unbilledApprovedChangeOrdersCentavos: unbilledCosTotal,
  });

  if (snap.netCollectibleCentavos <= 0) {
    return c.json({ error: 'Nothing new collectible at current accomplishment %.' }, 400);
  }

  const nextNo =
    billingsRes.results.reduce((m, b) => Math.max(m, b.billing_number), 0) + 1;
  const billingId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO progress_billings (
        id, project_id, billing_number, accomplished_bps_snapshot,
        gross_accomplished_centavos, dp_recoupment_centavos, retention_centavos,
        prev_billings_centavos, change_orders_centavos, net_collectible_centavos,
        status, issued_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?)`
    ).bind(
      billingId,
      project.id,
      nextNo,
      snap.overallAccomplishedBps,
      snap.grossAccomplishedCentavos,
      snap.cumulativeDpRecoupmentCentavos,
      snap.cumulativeRetentionCentavos,
      prevBaseBillings,
      snap.changeOrdersCentavos,
      snap.netCollectibleCentavos,
      nowIso
    ),
  ];

  for (const co of unbilledCosRes.results) {
    stmts.push(
      c.env.DB.prepare(
        'UPDATE change_orders SET billed_in_progress_billing_id = ? WHERE id = ?'
      ).bind(billingId, co.id)
    );
  }

  await c.env.DB.batch(stmts);
  return c.json({ id: billingId, billingNumber: nextNo, snapshot: snap }, 201);
});

billingRoutes.post('/:projectId/:billingId/approve', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  if (auth.role !== 'owner' && auth.role !== 'manager') {
    return c.json({ error: 'Forbidden' }, 403);
  }
  const billingId = c.req.param('billingId');
  await c.env.DB.prepare(
    `UPDATE progress_billings SET status = 'approved', approved_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ? AND project_id = ? AND status = 'issued'`
  )
    .bind(billingId, c.get('project').id)
    .run();

  return c.json({ ok: true });
});

billingRoutes.post('/:projectId/:billingId/payment-proof', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');
  if (auth.role !== 'owner' && auth.role !== 'manager') {
    return c.json({ error: 'Forbidden' }, 403);
  }

  const parsed = paymentProofSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid payment proof' }, 400);

  const billingId = c.req.param('billingId');
  const billing = await c.env.DB.prepare(
    'SELECT * FROM progress_billings WHERE id = ? AND project_id = ?'
  )
    .bind(billingId, project.id)
    .first<any>();
  if (!billing) return c.json({ error: 'Billing not found' }, 404);

  const payload = parsed.data;
  const proofId = crypto.randomUUID();
  const isManager = auth.role === 'manager';
  const today = new Date().toISOString().slice(0, 10);

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO payment_proofs (
        id, progress_billing_id, method, reference_no, amount_centavos,
        photo_r2_key, uploaded_by_role, verified_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      proofId,
      billingId,
      payload.method,
      payload.referenceNo,
      payload.amountCentavos,
      payload.photoR2Key ?? null,
      auth.role,
      isManager ? new Date().toISOString() : null
    ),
  ];

  // If manager logs payment directly, mark paid & post to ledger immediately
  if (isManager) {
    stmts.push(
      c.env.DB.prepare(`UPDATE progress_billings SET status = 'paid' WHERE id = ?`).bind(
        billingId
      ),
      c.env.DB.prepare(
        `INSERT INTO ledger_entries (
          id, project_id, milestone_id, entry_type, source_table, source_id,
          amount_centavos, description, entry_date
        ) VALUES (?, ?, NULL, 'owner_payment', 'payment_proofs', ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        project.id,
        proofId,
        payload.amountCentavos,
        `Billing #${billing.billing_number} Payment (${payload.method} ${payload.referenceNo})`,
        today
      )
    );
  }

  await c.env.DB.batch(stmts);
  return c.json({ id: proofId }, 201);
});

billingRoutes.post('/:projectId/:billingId/verify-payment/:proofId', requireProjectAccess, async (c) => {
  if (c.get('auth').role !== 'manager') return c.json({ error: 'Manager only' }, 403);
  const project = c.get('project');
  const billingId = c.req.param('billingId');
  const proofId = c.req.param('proofId');

  const proof = await c.env.DB.prepare(
    'SELECT * FROM payment_proofs WHERE id = ? AND progress_billing_id = ?'
  )
    .bind(proofId, billingId)
    .first<any>();
  if (!proof) return c.json({ error: 'Payment proof not found' }, 404);

  const billing = await c.env.DB.prepare(
    'SELECT * FROM progress_billings WHERE id = ? AND project_id = ?'
  )
    .bind(billingId, project.id)
    .first<any>();
  if (!billing) return c.json({ error: 'Billing not found' }, 404);

  const today = new Date().toISOString().slice(0, 10);
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE payment_proofs SET verified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`
    ).bind(proofId),
    c.env.DB.prepare(`UPDATE progress_billings SET status = 'paid' WHERE id = ?`).bind(
      billingId
    ),
    c.env.DB.prepare(
      `INSERT INTO ledger_entries (
        id, project_id, milestone_id, entry_type, source_table, source_id,
        amount_centavos, description, entry_date
      ) VALUES (?, ?, NULL, 'owner_payment', 'payment_proofs', ?, ?, ?, ?)`
    ).bind(
      crypto.randomUUID(),
      project.id,
      proofId,
      proof.amount_centavos,
      `Billing #${billing.billing_number} Verified (${proof.method} ${proof.reference_no})`,
      today
    ),
  ]);

  return c.json({ ok: true });
});
