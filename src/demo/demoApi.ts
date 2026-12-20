import { compareHardwareCanvass } from '@/domain/canvassMath';
import { computeWeeklyPayroll } from '@/domain/payrollMath';
import {
  computeChangeOrderTotal,
  computeOverallAccomplishedBps,
  computeProgressBilling,
} from '@/domain/billingMath';
import { ApiError } from '@/lib/api';
import {
  createInitialDemoStore,
  DEMO_PROJECT_ID,
  type DemoStore,
} from './seedData';

export type DemoRole = 'contractor' | 'foreman' | 'homeowner';

const DEMO_STORAGE_KEY = 'buhos_demo_role';
let demoStore: DemoStore = createInitialDemoStore();
const demoListeners = new Set<() => void>();

function notifyDemoChange() {
  for (const listener of demoListeners) {
    listener();
  }
}

export function subscribeDemoChanges(listener: () => void): () => void {
  demoListeners.add(listener);
  return () => {
    demoListeners.delete(listener);
  };
}

export function isDemoEnabled(): boolean {
  return (
    import.meta.env.DEV ||
    import.meta.env.MODE === 'test' ||
    import.meta.env.VITE_ENABLE_DEMO === 'true'
  );
}

export function getDemoRoleFromUrl(): DemoRole | null {
  if (!isDemoEnabled() || typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const paramRole = params.get('demo');
  if (
    paramRole === 'contractor' ||
    paramRole === 'foreman' ||
    paramRole === 'homeowner'
  ) {
    return paramRole;
  }
  return null;
}

export function getActiveDemoRole(): DemoRole | null {
  if (!isDemoEnabled() || typeof window === 'undefined') return null;
  const urlRole = getDemoRoleFromUrl();
  if (urlRole) {
    sessionStorage.setItem(DEMO_STORAGE_KEY, urlRole);
    return urlRole;
  }
  const stored = sessionStorage.getItem(DEMO_STORAGE_KEY);
  if (
    stored === 'contractor' ||
    stored === 'foreman' ||
    stored === 'homeowner'
  ) {
    return stored;
  }
  return null;
}

export function isDemoMode(): boolean {
  return getActiveDemoRole() !== null;
}

export function setDemoRole(role: DemoRole | null): void {
  if (typeof window === 'undefined') return;
  if (role === null) {
    sessionStorage.removeItem(DEMO_STORAGE_KEY);
  } else {
    sessionStorage.setItem(DEMO_STORAGE_KEY, role);
  }
  notifyDemoChange();
}

export function getDemoBuildMode(): 'turnkey' | 'self_managed' {
  return demoStore.project.build_mode;
}

export function toggleDemoBuildMode(): 'turnkey' | 'self_managed' {
  const nextMode =
    demoStore.project.build_mode === 'turnkey' ? 'self_managed' : 'turnkey';
  demoStore.project.build_mode = nextMode;
  const shareFlag = nextMode === 'self_managed' ? 1 : 0;
  demoStore.project.share_materials_with_owner = shareFlag;
  demoStore.project.share_payroll_with_owner = shareFlag;
  notifyDemoChange();
  return nextMode;
}

export function resetDemoStore(): void {
  demoStore = createInitialDemoStore();
  notifyDemoChange();
}

function getEffectiveAuthRole(): 'manager' | 'foreman' | 'owner' {
  const path = typeof window !== 'undefined' ? window.location.pathname : '/';
  if (path.startsWith('/f/')) return 'foreman';
  if (path.startsWith('/o/')) return 'owner';
  const activeRole = getActiveDemoRole();
  if (activeRole === 'foreman') return 'foreman';
  if (activeRole === 'homeowner') return 'owner';
  return 'manager';
}

function parseBody(options: RequestInit): any {
  if (!options.body) return {};
  if (typeof options.body === 'string') {
    try {
      return JSON.parse(options.body);
    } catch {
      return {};
    }
  }
  return {};
}

function computeSummaryForRole(role: 'manager' | 'foreman' | 'owner') {
  const proj = demoStore.project;
  const totals: Record<string, number> = {};
  for (const entry of demoStore.ledgerEntries) {
    totals[entry.entry_type] =
      (totals[entry.entry_type] ?? 0) + entry.amount_centavos;
  }

  const canSeeMaterials =
    role === 'manager' ||
    (role === 'owner' && proj.share_materials_with_owner === 1);
  const canSeePayroll =
    role === 'manager' ||
    (role === 'owner' && proj.share_payroll_with_owner === 1);

  return {
    role,
    project: {
      id: proj.id,
      name: proj.name,
      location: proj.location,
      buildMode: proj.build_mode,
      shareMaterialsWithOwner: proj.share_materials_with_owner === 1,
      sharePayrollWithOwner: proj.share_payroll_with_owner === 1,
      contractAmountCentavos:
        role === 'foreman' ? null : proj.contract_amount_centavos,
      downpaymentPctBps: role === 'foreman' ? null : proj.downpayment_pct_bps,
      downpaymentPaidCentavos:
        role === 'foreman' ? null : proj.downpayment_paid_centavos,
      retentionPctBps: role === 'foreman' ? null : proj.retention_pct_bps,
      defaultCutoffMode: proj.default_cutoff_mode,
      sundayMultiplierBps: proj.sunday_multiplier_bps,
      hasForemanPin: Boolean(proj.foreman_pin_hash),
      hasOwnerPin: Boolean(proj.owner_pin_hash),
    },
    milestones: demoStore.milestones,
    ledgerTotals: {
      materialActualCentavos: canSeeMaterials
        ? (totals.material_actual ?? 0)
        : null,
      laborActualCentavos: canSeePayroll ? (totals.labor_actual ?? 0) : null,
      ownerPaymentCentavos:
        role === 'foreman' ? null : (totals.owner_payment ?? 0),
    },
  };
}

export async function handleDemoApiFetch<T = any>(
  rawPath: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const path = rawPath.split('?')[0];
  const body = parseBody(options);
  const role = getEffectiveAuthRole();
  const proj = demoStore.project;

  // Auth routes
  if (path === '/api/auth/me' && method === 'GET') {
    return {
      authenticated: true,
      role: 'manager',
      user: {
        id: 'demo-manager',
        email: 'engr.mark@buhos.ph',
        name: 'Engr. Mark (Demo)',
      },
    } as T;
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    setDemoRole(null);
    return { ok: true } as T;
  }

  if (path === '/api/auth/token' && method === 'POST') {
    return {
      projectId: DEMO_PROJECT_ID,
      role: body.role === 'owner' ? 'owner' : 'foreman',
      projectName: proj.name,
    } as T;
  }

  // Projects routes
  if (path === '/api/projects' && method === 'GET') {
    return { projects: [proj] } as T;
  }

  if (path === '/api/projects' && method === 'POST') {
    return {
      projectId: DEMO_PROJECT_ID,
      foremanToken: 'demo-foreman',
      ownerToken: 'demo-owner',
    } as T;
  }

  if (path.endsWith('/summary') && method === 'GET') {
    return computeSummaryForRole(role) as T;
  }

  if (path.endsWith('/settings') && method === 'PATCH') {
    if (body.buildMode) {
      proj.build_mode = body.buildMode;
      const shareFlag = body.buildMode === 'self_managed' ? 1 : 0;
      proj.share_materials_with_owner = shareFlag;
      proj.share_payroll_with_owner = shareFlag;
    }
    if (body.shareMaterialsWithOwner !== undefined) {
      proj.share_materials_with_owner = body.shareMaterialsWithOwner ? 1 : 0;
    }
    if (body.sharePayrollWithOwner !== undefined) {
      proj.share_payroll_with_owner = body.sharePayrollWithOwner ? 1 : 0;
    }
    if (body.defaultCutoffMode) {
      proj.default_cutoff_mode = body.defaultCutoffMode;
    }
    if (body.sundayMultiplierBps) {
      proj.sunday_multiplier_bps = body.sundayMultiplierBps;
    }
    notifyDemoChange();
    return { ok: true } as T;
  }

  if (path.endsWith('/rotate-link') && method === 'POST') {
    return {
      role: body.role,
      token: body.role === 'foreman' ? 'demo-foreman' : 'demo-owner',
    } as T;
  }

  // Canvass routes
  if (path === `/api/canvass/${DEMO_PROJECT_ID}` && method === 'GET') {
    if (role === 'owner' && proj.share_materials_with_owner !== 1) {
      throw new ApiError('Materials & Canvass are private in Turnkey mode.', 403);
    }

    if (role === 'foreman') {
      const pendingDeliveries = demoStore.bomItems
        .filter((item) => item.status === 'po_approved')
        .map((item) => {
          const supplier = demoStore.suppliers.find(
            (sup) => sup.id === item.awarded_supplier_id
          );
          return {
            id: item.id,
            name: item.name,
            unit: item.unit,
            quantity: item.quantity,
            supplierName: supplier?.name ?? 'Hardware Store',
          };
        });
      return { pendingDeliveries } as T;
    }

    const comparison = compareHardwareCanvass(
      demoStore.bomItems.map((item) => ({
        id: item.id,
        name: item.name,
        unit: item.unit,
        quantity: item.quantity,
        estimatedUnitCentavos: item.estimated_unit_centavos,
      })),
      demoStore.suppliers.map((sup) => ({
        id: sup.id,
        name: sup.name,
        deliveryFeeCentavos: sup.delivery_fee_centavos,
        freeDeliveryThresholdCentavos: sup.free_delivery_threshold_centavos,
      })),
      demoStore.quotes.map((quote) => ({
        bomItemId: quote.bom_item_id,
        supplierId: quote.supplier_id,
        unitPriceCentavos: quote.unit_price_centavos,
      }))
    );

    return {
      suppliers: demoStore.suppliers,
      bomItems: demoStore.bomItems,
      quotes: demoStore.quotes,
      deliveryReceipts: demoStore.deliveryReceipts,
      comparison,
    } as T;
  }

  if (path === `/api/canvass/${DEMO_PROJECT_ID}/suppliers` && method === 'POST') {
    const newId = `sup-${Date.now()}`;
    demoStore.suppliers.push({
      id: newId,
      project_id: DEMO_PROJECT_ID,
      name: body.name,
      phone: body.phone || '',
      delivery_fee_centavos: body.deliveryFeeCentavos ?? 0,
      free_delivery_threshold_centavos: body.freeDeliveryThresholdCentavos ?? null,
    });
    return { id: newId } as T;
  }

  if (path === `/api/canvass/${DEMO_PROJECT_ID}/items` && method === 'POST') {
    const newId = `bom-${Date.now()}`;
    demoStore.bomItems.push({
      id: newId,
      project_id: DEMO_PROJECT_ID,
      milestone_id: body.milestoneId || 'ms-3',
      name: body.name,
      unit: body.unit,
      quantity: body.quantity,
      estimated_unit_centavos: body.estimatedUnitCentavos ?? 0,
      status: 'canvassing',
      awarded_supplier_id: null,
      awarded_unit_centavos: null,
    });
    return { id: newId } as T;
  }

  if (path === `/api/canvass/${DEMO_PROJECT_ID}/quotes` && method === 'POST') {
    const existing = demoStore.quotes.find(
      (quote) =>
        quote.bom_item_id === body.bomItemId &&
        quote.supplier_id === body.supplierId
    );
    if (existing) {
      existing.unit_price_centavos = body.unitPriceCentavos;
    } else {
      demoStore.quotes.push({
        id: `q-${Date.now()}`,
        bom_item_id: body.bomItemId,
        supplier_id: body.supplierId,
        unit_price_centavos: body.unitPriceCentavos,
      });
    }
    return { ok: true } as T;
  }

  if (path === `/api/canvass/${DEMO_PROJECT_ID}/approve-po` && method === 'POST') {
    const targetItem = demoStore.bomItems.find((item) => item.id === body.bomItemId);
    if (targetItem) {
      targetItem.status = 'po_approved';
      targetItem.awarded_supplier_id = body.supplierId;
      targetItem.awarded_unit_centavos = body.unitPriceCentavos;
    }
    return { ok: true } as T;
  }

  if (path === `/api/canvass/${DEMO_PROJECT_ID}/receive-dr` && method === 'POST') {
    const targetItem = demoStore.bomItems.find((item) => item.id === body.bomItemId);
    if (targetItem) {
      targetItem.status = 'received';
      const totalCentavos = Math.round(
        (body.qtyReceived ?? targetItem.quantity) *
          (targetItem.awarded_unit_centavos ?? targetItem.estimated_unit_centavos)
      );
      demoStore.deliveryReceipts.unshift({
        id: `dr-${Date.now()}`,
        project_id: DEMO_PROJECT_ID,
        bom_item_id: targetItem.id,
        supplier_id: targetItem.awarded_supplier_id,
        dr_number: body.drNumber || 'DR-DEMO',
        qty_received: body.qtyReceived ?? targetItem.quantity,
        unit_price_centavos:
          targetItem.awarded_unit_centavos ?? targetItem.estimated_unit_centavos,
        total_centavos: totalCentavos,
        received_at: new Date().toISOString(),
      });
      demoStore.ledgerEntries.push({
        milestone_id: targetItem.milestone_id,
        entry_type: 'material_actual',
        amount_centavos: totalCentavos,
      });
    }
    return { ok: true } as T;
  }

  // Payroll routes
  if (path === `/api/payroll/${DEMO_PROJECT_ID}` && method === 'GET') {
    if (role === 'owner' && proj.share_payroll_with_owner !== 1) {
      throw new ApiError('Payroll & Vale are private in Turnkey mode.', 403);
    }

    if (role === 'foreman') {
      return {
        workers: demoStore.workers.map((worker) => ({
          id: worker.id,
          name: worker.name,
          trade: worker.trade,
        })),
        openAttendance: demoStore.openAttendance,
        openVales: demoStore.openVales,
      } as T;
    }

    const draftPayroll = computeWeeklyPayroll(
      demoStore.workers.map((worker) => ({
        id: worker.id,
        name: worker.name,
        trade: worker.trade,
        dailyRateCentavos: worker.daily_rate_centavos,
        priorValeCarryoverCentavos: 0,
      })),
      demoStore.openAttendance.map((log) => ({
        workerId: log.worker_id,
        milestoneId: log.milestone_id,
        workDate: log.work_date,
        status: log.status,
        otHours: log.ot_hours,
      })),
      demoStore.openVales.map((vale) => ({
        workerId: vale.worker_id,
        amountCentavos: vale.amount_centavos,
      })),
      proj.sunday_multiplier_bps
    );

    return {
      workers: demoStore.workers,
      openAttendance: demoStore.openAttendance,
      openVales: demoStore.openVales,
      draftPayroll,
      finalizedRuns: demoStore.finalizedRuns,
    } as T;
  }

  if (path === `/api/payroll/${DEMO_PROJECT_ID}/workers` && method === 'POST') {
    const newId = `wrk-${Date.now()}`;
    demoStore.workers.push({
      id: newId,
      project_id: DEMO_PROJECT_ID,
      name: body.name,
      trade: body.trade,
      daily_rate_centavos: body.dailyRateCentavos,
      active: 1,
    });
    return { id: newId } as T;
  }

  if (path === `/api/payroll/${DEMO_PROJECT_ID}/attendance` && method === 'POST') {
    const existing = demoStore.openAttendance.find(
      (log) =>
        log.worker_id === body.workerId && log.work_date === body.workDate
    );
    if (existing) {
      existing.status = body.status;
      existing.ot_hours = body.otHours ?? 0;
      existing.milestone_id = body.milestoneId || existing.milestone_id;
    } else {
      demoStore.openAttendance.push({
        id: `att-${Date.now()}`,
        project_id: DEMO_PROJECT_ID,
        worker_id: body.workerId,
        milestone_id: body.milestoneId || 'ms-3',
        work_date: body.workDate,
        status: body.status,
        ot_hours: body.otHours ?? 0,
        payroll_run_id: null,
      });
    }
    return { ok: true } as T;
  }

  if (path === `/api/payroll/${DEMO_PROJECT_ID}/vale` && method === 'POST') {
    const newId = `vale-${Date.now()}`;
    demoStore.openVales.push({
      id: newId,
      project_id: DEMO_PROJECT_ID,
      worker_id: body.workerId,
      amount_centavos: body.amountCentavos,
      note: body.note || '',
      vale_date: body.valeDate || new Date().toISOString().slice(0, 10),
      payroll_run_id: null,
    });
    return { id: newId } as T;
  }

  if (path === `/api/payroll/${DEMO_PROJECT_ID}/finalize` && method === 'POST') {
    const computed = computeWeeklyPayroll(
      demoStore.workers.map((worker) => ({
        id: worker.id,
        name: worker.name,
        trade: worker.trade,
        dailyRateCentavos: worker.daily_rate_centavos,
        priorValeCarryoverCentavos: 0,
      })),
      demoStore.openAttendance.map((log) => ({
        workerId: log.worker_id,
        milestoneId: log.milestone_id,
        workDate: log.work_date,
        status: log.status,
        otHours: log.ot_hours,
      })),
      demoStore.openVales.map((vale) => ({
        workerId: vale.worker_id,
        amountCentavos: vale.amount_centavos,
      })),
      proj.sunday_multiplier_bps
    );

    const runId = `run-${Date.now()}`;
    demoStore.finalizedRuns.unshift({
      id: runId,
      project_id: DEMO_PROJECT_ID,
      start_date: body.startDate || '2026-12-14',
      end_date: body.endDate || '2026-12-19',
      cutoff_mode: body.cutoffMode || proj.default_cutoff_mode,
      total_gross_centavos: computed.totalGrossCentavos,
      total_vale_centavos: computed.totalValeDeductedCentavos,
      total_net_centavos: computed.totalNetCentavos,
      finalized_at: new Date().toISOString(),
    });
    demoStore.ledgerEntries.push({
      milestone_id: 'ms-3',
      entry_type: 'labor_actual',
      amount_centavos: computed.totalGrossCentavos,
    });
    demoStore.openAttendance = [];
    demoStore.openVales = [];
    return { id: runId, payroll: computed } as T;
  }

  // Milestones routes
  if (path === `/api/milestones/${DEMO_PROJECT_ID}` && method === 'GET') {
    const canSeeMaterials =
      role === 'manager' ||
      (role === 'owner' && proj.share_materials_with_owner === 1);
    const canSeePayroll =
      role === 'manager' ||
      (role === 'owner' && proj.share_payroll_with_owner === 1);

    const spendByMilestone = new Map<string, { material: number; labor: number }>();
    for (const entry of demoStore.ledgerEntries) {
      if (!entry.milestone_id) continue;
      const cur = spendByMilestone.get(entry.milestone_id) ?? {
        material: 0,
        labor: 0,
      };
      if (entry.entry_type === 'material_actual') cur.material += entry.amount_centavos;
      if (entry.entry_type === 'labor_actual') cur.labor += entry.amount_centavos;
      spendByMilestone.set(entry.milestone_id, cur);
    }

    const milestones = demoStore.milestones.map((ms) => {
      const spend = spendByMilestone.get(ms.id) ?? { material: 0, labor: 0 };
      return {
        ...ms,
        material_actual_centavos: canSeeMaterials ? spend.material : null,
        labor_actual_centavos: canSeePayroll ? spend.labor : null,
        material_budget_centavos: canSeeMaterials
          ? ms.material_budget_centavos
          : null,
        labor_budget_centavos: canSeePayroll ? ms.labor_budget_centavos : null,
      };
    });

    return {
      milestones,
      sitePhotos: demoStore.sitePhotos,
      changeOrders: role === 'foreman' ? [] : demoStore.changeOrders,
    } as T;
  }

  if (
    path.startsWith(`/api/milestones/${DEMO_PROJECT_ID}/`) &&
    method === 'PATCH'
  ) {
    const milestoneId = path.split('/').pop();
    const target = demoStore.milestones.find((ms) => ms.id === milestoneId);
    if (target) {
      if (body.accomplishedBps !== undefined) {
        target.accomplished_bps = body.accomplishedBps;
        target.status =
          body.accomplishedBps >= 10000
            ? 'completed'
            : body.accomplishedBps > 0
              ? 'active'
              : 'upcoming';
      }
    }
    return { ok: true } as T;
  }

  if (
    path === `/api/milestones/${DEMO_PROJECT_ID}/change-orders` &&
    method === 'POST'
  ) {
    const totalCentavos = computeChangeOrderTotal(
      body.baseCostCentavos,
      body.markupBps ?? 1500
    );
    const newId = `co-${Date.now()}`;
    demoStore.changeOrders.unshift({
      id: newId,
      project_id: DEMO_PROJECT_ID,
      milestone_id: body.milestoneId ?? null,
      co_number: demoStore.changeOrders.length + 1,
      title: body.title,
      description: body.description || '',
      base_cost_centavos: body.baseCostCentavos,
      markup_bps: body.markupBps ?? 1500,
      total_centavos: totalCentavos,
      status: 'pending',
      billed_in_progress_billing_id: null,
    });
    return { id: newId, totalCentavos } as T;
  }

  if (
    path.startsWith(`/api/milestones/${DEMO_PROJECT_ID}/change-orders/`) &&
    path.endsWith('/approve') &&
    method === 'POST'
  ) {
    const parts = path.split('/');
    const coId = parts[parts.length - 2];
    const target = demoStore.changeOrders.find((co) => co.id === coId);
    if (target) target.status = 'approved';
    return { ok: true } as T;
  }

  if (path === `/api/milestones/${DEMO_PROJECT_ID}/photos` && method === 'POST') {
    const newId = `photo-${Date.now()}`;
    demoStore.sitePhotos.unshift({
      id: newId,
      project_id: DEMO_PROJECT_ID,
      milestone_id: body.milestoneId,
      caption: body.caption || 'Site progress photo',
      r2_key: '',
      uploaded_by_role: role,
      taken_at: new Date().toISOString(),
    });
    return { id: newId } as T;
  }

  // Billing routes
  if (path === `/api/billing/${DEMO_PROJECT_ID}` && method === 'GET') {
    if (role === 'foreman') {
      throw new ApiError('Forbidden', 403);
    }

    const overallBps = computeOverallAccomplishedBps(
      demoStore.milestones.map((ms) => ({
        weightBps: ms.weight_bps,
        accomplishedBps: ms.accomplished_bps,
      }))
    );

    const previousBase = demoStore.billings.reduce(
      (sum, billing) =>
        sum + (billing.net_collectible_centavos - billing.change_orders_centavos),
      0
    );
    const unbilledCos = demoStore.changeOrders.filter(
      (co) => co.status === 'approved' && !co.billed_in_progress_billing_id
    );
    const unbilledCosTotal = unbilledCos.reduce(
      (sum, co) => sum + co.total_centavos,
      0
    );

    const preview = computeProgressBilling({
      contractAmountCentavos: proj.contract_amount_centavos,
      downpaymentPctBps: proj.downpayment_pct_bps,
      downpaymentPaidCentavos: proj.downpayment_paid_centavos,
      retentionPctBps: proj.retention_pct_bps,
      overallAccomplishedBps: overallBps,
      previousBaseBillingsCentavos: previousBase,
      unbilledApprovedChangeOrdersCentavos: unbilledCosTotal,
    });

    const totalApprovedCos = demoStore.changeOrders
      .filter((co) => co.status === 'approved')
      .reduce((sum, co) => sum + co.total_centavos, 0);
    const totalPaidBillings = demoStore.billings
      .filter((billing) => billing.status === 'paid')
      .reduce((sum, billing) => sum + billing.net_collectible_centavos, 0);

    return {
      preview,
      billings: demoStore.billings,
      paymentProofs: demoStore.paymentProofs,
      unbilledChangeOrders: unbilledCos,
      contractSummary: {
        baseContractCentavos: proj.contract_amount_centavos,
        approvedChangeOrdersCentavos: totalApprovedCos,
        downpaymentPaidCentavos: proj.downpayment_paid_centavos,
        totalReleasedCentavos: proj.downpayment_paid_centavos + totalPaidBillings,
        cumulativeRetentionHeldCentavos: preview.cumulativeRetentionCentavos,
        remainingBalanceCentavos: Math.max(
          0,
          proj.contract_amount_centavos +
            totalApprovedCos -
            (proj.downpayment_paid_centavos + totalPaidBillings)
        ),
      },
    } as T;
  }

  if (path === `/api/billing/${DEMO_PROJECT_ID}/issue` && method === 'POST') {
    const current = await handleDemoApiFetch<any>(
      `/api/billing/${DEMO_PROJECT_ID}`
    );
    const snap = current.preview;
    if (snap.netCollectibleCentavos <= 0) {
      throw new ApiError(
        'Nothing new collectible at current accomplishment %.',
        400
      );
    }
    const nextNo =
      demoStore.billings.reduce(
        (maxNo, billing) => Math.max(maxNo, billing.billing_number),
        0
      ) + 1;
    const newId = `bill-${Date.now()}`;
    demoStore.billings.unshift({
      id: newId,
      project_id: DEMO_PROJECT_ID,
      billing_number: nextNo,
      accomplished_bps_snapshot: snap.overallAccomplishedBps,
      gross_accomplished_centavos: snap.grossAccomplishedCentavos,
      dp_recoupment_centavos: snap.cumulativeDpRecoupmentCentavos,
      retention_centavos: snap.cumulativeRetentionCentavos,
      previous_billings_centavos:
        snap.cumulativeNetBaseEarnedCentavos - snap.currentBaseBillingCentavos,
      change_orders_centavos: snap.changeOrdersCentavos,
      net_collectible_centavos: snap.netCollectibleCentavos,
      status: 'issued',
      issued_at: new Date().toISOString(),
      approved_at: null,
    });
    for (const co of demoStore.changeOrders) {
      if (co.status === 'approved' && !co.billed_in_progress_billing_id) {
        co.billed_in_progress_billing_id = newId;
      }
    }
    return { id: newId, billingNumber: nextNo, snapshot: snap } as T;
  }

  if (
    path.startsWith(`/api/billing/${DEMO_PROJECT_ID}/`) &&
    path.endsWith('/approve') &&
    method === 'POST'
  ) {
    const parts = path.split('/');
    const billingId = parts[parts.length - 2];
    const target = demoStore.billings.find((bill) => bill.id === billingId);
    if (target) {
      target.status = 'approved';
      target.approved_at = new Date().toISOString();
    }
    return { ok: true } as T;
  }

  if (
    path.startsWith(`/api/billing/${DEMO_PROJECT_ID}/`) &&
    path.endsWith('/payment-proof') &&
    method === 'POST'
  ) {
    const parts = path.split('/');
    const billingId = parts[parts.length - 2];
    const newId = `proof-${Date.now()}`;
    demoStore.paymentProofs.unshift({
      id: newId,
      progress_billing_id: billingId,
      method: body.method || 'bank_transfer',
      reference_no: body.referenceNo || 'DEMO-REF',
      amount_centavos: body.amountCentavos ?? 0,
      photo_r2_key: body.photoR2Key || null,
      uploaded_by_role: role,
      verified_at: role === 'manager' ? new Date().toISOString() : null,
    });
    if (role === 'manager') {
      const target = demoStore.billings.find((bill) => bill.id === billingId);
      if (target) target.status = 'paid';
    }
    return { id: newId } as T;
  }

  if (
    path.startsWith(`/api/billing/${DEMO_PROJECT_ID}/`) &&
    path.includes('/verify-payment/') &&
    method === 'POST'
  ) {
    const parts = path.split('/');
    const proofId = parts[parts.length - 1];
    const billingId = parts[parts.length - 3];
    const proof = demoStore.paymentProofs.find((entry) => entry.id === proofId);
    if (proof) proof.verified_at = new Date().toISOString();
    const billing = demoStore.billings.find((entry) => entry.id === billingId);
    if (billing) {
      billing.status = 'paid';
      demoStore.ledgerEntries.push({
        milestone_id: null,
        entry_type: 'owner_payment',
        amount_centavos: billing.net_collectible_centavos,
      });
    }
    return { ok: true } as T;
  }

  if (path.startsWith('/api/uploads/') && method === 'POST') {
    return { r2Key: `demo/photo-${Date.now()}.webp` } as T;
  }

  throw new ApiError(`Demo route not implemented: ${method} ${path}`, 404);
}
