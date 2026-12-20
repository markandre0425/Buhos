import { Hono } from 'hono';
import { z } from 'zod';
import type { AuthContext, Env, ProjectRow } from '../env';
import { requireProjectAccess } from '../middleware/auth';
import { computeWeeklyPayroll } from '../../../src/domain/payrollMath';

const workerSchema = z.object({
  name: z.string().min(1).max(100),
  trade: z.string().min(1).max(60),
  dailyRateCentavos: z.number().int().nonnegative(),
});

const attendanceSchema = z.object({
  workerId: z.string().min(1),
  milestoneId: z.string().min(1),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(['full', 'half', 'ot', 'absent']),
  otHours: z.number().min(0).max(16).default(0),
  idempotencyKey: z.string().min(4).max(120).optional(),
});

const valeSchema = z.object({
  workerId: z.string().min(1),
  valeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amountCentavos: z.number().int().positive(),
  note: z.string().max(160).default(''),
  idempotencyKey: z.string().min(4).max(120).optional(),
});

const finalizePayrollSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sundayMultiplierBps: z.number().int().min(10000).max(30000).optional(),
});

export const payrollRoutes = new Hono<{
  Bindings: Env;
  Variables: { auth: AuthContext; project: ProjectRow };
}>();

payrollRoutes.get('/:projectId', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');

  if (auth.role === 'owner' && project.share_payroll_with_owner !== 1) {
    return c.json({ error: 'Payroll & Vale are private in Turnkey mode.' }, 403);
  }

  const [workersRes, attRes, valeRes, runsRes, lastCarryRes] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM workers WHERE project_id = ? AND active = 1 ORDER BY name ASC')
      .bind(project.id)
      .all<any>(),
    c.env.DB.prepare(
      'SELECT * FROM attendance_logs WHERE project_id = ? AND payroll_run_id IS NULL ORDER BY work_date ASC'
    )
      .bind(project.id)
      .all<any>(),
    c.env.DB.prepare(
      'SELECT * FROM vale_entries WHERE project_id = ? AND payroll_run_id IS NULL ORDER BY vale_date ASC'
    )
      .bind(project.id)
      .all<any>(),
    c.env.DB.prepare(
      'SELECT * FROM payroll_runs WHERE project_id = ? ORDER BY end_date DESC LIMIT 12'
    )
      .bind(project.id)
      .all<any>(),
    c.env.DB.prepare(
      `SELECT pri.worker_id, pri.vale_carryover_centavos
       FROM payroll_run_items pri
       JOIN payroll_runs pr ON pr.id = pri.payroll_run_id
       WHERE pr.project_id = ? AND pr.status = 'finalized'
       AND pr.id = (
         SELECT id FROM payroll_runs WHERE project_id = ? AND status = 'finalized'
         ORDER BY finalized_at DESC LIMIT 1
       )`
    )
      .bind(project.id, project.id)
      .all<{ worker_id: string; vale_carryover_centavos: number }>(),
  ]);

  const carryMap = new Map(
    lastCarryRes.results.map((r) => [r.worker_id, r.vale_carryover_centavos])
  );

  // Foreman only sees crew list (no daily rates), open attendance logs, and open vale totals
  if (auth.role === 'foreman') {
    return c.json({
      workers: workersRes.results.map((w) => ({
        id: w.id,
        name: w.name,
        trade: w.trade,
      })),
      openAttendance: attRes.results,
      openVales: valeRes.results,
    });
  }

  const draftPayroll = computeWeeklyPayroll(
    workersRes.results.map((w) => ({
      id: w.id,
      name: w.name,
      trade: w.trade,
      dailyRateCentavos: w.daily_rate_centavos,
      priorValeCarryoverCentavos: carryMap.get(w.id) ?? 0,
    })),
    attRes.results.map((a) => ({
      workerId: a.worker_id,
      milestoneId: a.milestone_id,
      workDate: a.work_date,
      status: a.status,
      otHours: a.ot_hours,
    })),
    valeRes.results.map((v) => ({
      workerId: v.worker_id,
      amountCentavos: v.amount_centavos,
    })),
    project.sunday_multiplier_bps
  );

  return c.json({
    workers: workersRes.results,
    openAttendance: attRes.results,
    openVales: valeRes.results,
    draftPayroll,
    finalizedRuns: runsRes.results,
  });
});

payrollRoutes.post('/:projectId/workers', requireProjectAccess, async (c) => {
  if (c.get('auth').role !== 'manager') return c.json({ error: 'Manager only' }, 403);
  const parsed = workerSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid worker' }, 400);

  const id = crypto.randomUUID();
  const payload = parsed.data;
  await c.env.DB.prepare(
    'INSERT INTO workers (id, project_id, name, trade, daily_rate_centavos) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(id, c.get('project').id, payload.name, payload.trade, payload.dailyRateCentavos)
    .run();

  return c.json({ id }, 201);
});

payrollRoutes.post('/:projectId/attendance', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');
  if (auth.role !== 'manager' && auth.role !== 'foreman') {
    return c.json({ error: 'Forbidden' }, 403);
  }

  const parsed = attendanceSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid attendance payload' }, 400);

  const payload = parsed.data;
  if (payload.idempotencyKey) {
    const existing = await c.env.DB.prepare(
      'SELECT id FROM attendance_logs WHERE idempotency_key = ?'
    )
      .bind(payload.idempotencyKey)
      .first<{ id: string }>();
    if (existing) return c.json({ id: existing.id, deduplicated: true });
  }

  const [workerRow, milestoneRow] = await Promise.all([
    c.env.DB.prepare('SELECT id FROM workers WHERE id = ? AND project_id = ?')
      .bind(payload.workerId, project.id)
      .first(),
    c.env.DB.prepare('SELECT id FROM milestones WHERE id = ? AND project_id = ?')
      .bind(payload.milestoneId, project.id)
      .first(),
  ]);
  if (!workerRow || !milestoneRow) {
    return c.json({ error: 'Worker or milestone does not belong to this project' }, 404);
  }

  // Prevent editing locked/finalized attendance dates
  const locked = await c.env.DB.prepare(
    'SELECT payroll_run_id FROM attendance_logs WHERE worker_id = ? AND work_date = ?'
  )
    .bind(payload.workerId, payload.workDate)
    .first<{ payroll_run_id: string | null }>();

  if (locked?.payroll_run_id) {
    return c.json({ error: 'Attendance for this date is already finalized in a payroll run.' }, 409);
  }

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO attendance_logs (
      id, project_id, worker_id, milestone_id, work_date, status, ot_hours, idempotency_key, logged_by_role
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(worker_id, work_date) DO UPDATE SET
      milestone_id = excluded.milestone_id,
      status = excluded.status,
      ot_hours = excluded.ot_hours,
      logged_by_role = excluded.logged_by_role,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
  )
    .bind(
      id,
      project.id,
      payload.workerId,
      payload.milestoneId,
      payload.workDate,
      payload.status,
      payload.status === 'ot' ? Math.max(payload.otHours, 1) : payload.otHours,
      payload.idempotencyKey ?? null,
      auth.role
    )
    .run();

  return c.json({ ok: true });
});

payrollRoutes.post('/:projectId/vale', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');
  if (auth.role !== 'manager' && auth.role !== 'foreman') {
    return c.json({ error: 'Forbidden' }, 403);
  }

  const parsed = valeSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid vale payload' }, 400);

  const payload = parsed.data;
  if (payload.idempotencyKey) {
    const existing = await c.env.DB.prepare(
      'SELECT id FROM vale_entries WHERE idempotency_key = ?'
    )
      .bind(payload.idempotencyKey)
      .first<{ id: string }>();
    if (existing) return c.json({ id: existing.id, deduplicated: true });
  }

  const workerRow = await c.env.DB.prepare(
    'SELECT id FROM workers WHERE id = ? AND project_id = ?'
  )
    .bind(payload.workerId, project.id)
    .first();
  if (!workerRow) {
    return c.json({ error: 'Worker does not belong to this project' }, 404);
  }

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO vale_entries (id, project_id, worker_id, vale_date, amount_centavos, note, idempotency_key, logged_by_role)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      project.id,
      payload.workerId,
      payload.valeDate,
      payload.amountCentavos,
      payload.note,
      payload.idempotencyKey ?? null,
      auth.role
    )
    .run();

  return c.json({ id }, 201);
});

payrollRoutes.post('/:projectId/finalize', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');
  if (auth.role !== 'manager') return c.json({ error: 'Manager only' }, 403);

  const parsed = finalizePayrollSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid payroll date range' }, 400);

  const { startDate, endDate } = parsed.data;
  const sundayMultiplierBps =
    parsed.data.sundayMultiplierBps ?? project.sunday_multiplier_bps;

  const [workersRes, attRes, valeRes, lastCarryRes] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM workers WHERE project_id = ? AND active = 1')
      .bind(project.id)
      .all<any>(),
    c.env.DB.prepare(
      `SELECT * FROM attendance_logs
       WHERE project_id = ? AND payroll_run_id IS NULL AND work_date >= ? AND work_date <= ?`
    )
      .bind(project.id, startDate, endDate)
      .all<any>(),
    c.env.DB.prepare(
      `SELECT * FROM vale_entries
       WHERE project_id = ? AND payroll_run_id IS NULL AND vale_date <= ?`
    )
      .bind(project.id, endDate)
      .all<any>(),
    c.env.DB.prepare(
      `SELECT pri.worker_id, pri.vale_carryover_centavos
       FROM payroll_run_items pri
       JOIN payroll_runs pr ON pr.id = pri.payroll_run_id
       WHERE pr.project_id = ? AND pr.status = 'finalized'
       AND pr.id = (
         SELECT id FROM payroll_runs WHERE project_id = ? AND status = 'finalized'
         ORDER BY finalized_at DESC LIMIT 1
       )`
    )
      .bind(project.id, project.id)
      .all<{ worker_id: string; vale_carryover_centavos: number }>(),
  ]);

  if (attRes.results.length === 0 && valeRes.results.length === 0) {
    return c.json({ error: 'No open attendance or vale entries in this date range.' }, 400);
  }

  const carryMap = new Map(
    lastCarryRes.results.map((r) => [r.worker_id, r.vale_carryover_centavos])
  );

  const computed = computeWeeklyPayroll(
    workersRes.results.map((w) => ({
      id: w.id,
      name: w.name,
      trade: w.trade,
      dailyRateCentavos: w.daily_rate_centavos,
      priorValeCarryoverCentavos: carryMap.get(w.id) ?? 0,
    })),
    attRes.results.map((a) => ({
      workerId: a.worker_id,
      milestoneId: a.milestone_id,
      workDate: a.work_date,
      status: a.status,
      otHours: a.ot_hours,
    })),
    valeRes.results.map((v) => ({
      workerId: v.worker_id,
      amountCentavos: v.amount_centavos,
    })),
    sundayMultiplierBps
  );

  const runId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO payroll_runs (
        id, project_id, start_date, end_date, sunday_multiplier_bps,
        total_gross_centavos, total_vale_centavos, total_net_centavos,
        atm_breakdown_json, status, finalized_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'finalized', ?)`
    ).bind(
      runId,
      project.id,
      startDate,
      endDate,
      sundayMultiplierBps,
      computed.totalGrossCentavos,
      computed.totalValeDeductedCentavos,
      computed.totalNetCentavos,
      JSON.stringify(computed.atmBreakdown),
      nowIso
    ),
  ];

  for (const item of computed.items) {
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO payroll_run_items (
          id, payroll_run_id, worker_id, days_worked, sunday_days, ot_hours,
          daily_rate_centavos, gross_centavos, vale_deducted_centavos,
          vale_carryover_centavos, net_centavos
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        runId,
        item.workerId,
        item.regularDays,
        item.sundayDays,
        item.otHours,
        item.dailyRateCentavos,
        item.grossCentavos,
        item.valeDeductedCentavos,
        item.valeCarryoverCentavos,
        item.netCentavos
      )
    );
  }

  for (const a of attRes.results) {
    stmts.push(
      c.env.DB.prepare('UPDATE attendance_logs SET payroll_run_id = ? WHERE id = ?').bind(
        runId,
        a.id
      )
    );
  }

  for (const v of valeRes.results) {
    stmts.push(
      c.env.DB.prepare('UPDATE vale_entries SET payroll_run_id = ? WHERE id = ?').bind(
        runId,
        v.id
      )
    );
  }

  for (const [milestoneId, amountCentavos] of Object.entries(
    computed.milestoneTotalsCentavos
  )) {
    if (amountCentavos <= 0) continue;
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO ledger_entries (
          id, project_id, milestone_id, entry_type, source_table, source_id,
          amount_centavos, description, entry_date
        ) VALUES (?, ?, ?, 'labor_actual', 'payroll_runs', ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        project.id,
        milestoneId,
        runId,
        amountCentavos,
        `Weekly Payroll (${startDate} to ${endDate})`,
        endDate
      )
    );
  }

  await c.env.DB.batch(stmts);
  return c.json({ id: runId, payroll: computed }, 201);
});
