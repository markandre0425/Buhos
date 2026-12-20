import { beforeEach, describe, expect, it } from 'vitest';
import {
  handleDemoApiFetch,
  resetDemoStore,
  setDemoRole,
  toggleDemoBuildMode,
} from '../src/demo/demoApi';
import { DEMO_PROJECT_ID } from '../src/demo/seedData';

describe('Buhos role privacy & Turnkey redaction control', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as any).sessionStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => store.set(key, val),
      removeItem: (key: string) => store.delete(key),
    };
    (globalThis as any).window = {
      location: { pathname: '/', search: '' },
    };
    resetDemoStore();
  });

  it('Turnkey mode blocks Homeowner from Canvass & Payroll and nulls internal costs', async () => {
    setDemoRole('homeowner');
    (globalThis as any).window.location.pathname = '/o/demo-owner';

    const summary = await handleDemoApiFetch(`/api/projects/${DEMO_PROJECT_ID}/summary`);
    expect(summary.project.buildMode).toBe('turnkey');
    expect(summary.ledgerTotals.materialActualCentavos).toBeNull();
    expect(summary.ledgerTotals.laborActualCentavos).toBeNull();
    expect(summary.project.contractAmountCentavos).toBeGreaterThan(0);

    const milestones = await handleDemoApiFetch(`/api/milestones/${DEMO_PROJECT_ID}`);
    for (const stage of milestones.milestones) {
      expect(stage.material_actual_centavos).toBeNull();
      expect(stage.labor_actual_centavos).toBeNull();
      expect(stage.material_budget_centavos).toBeNull();
      expect(stage.labor_budget_centavos).toBeNull();
    }

    await expect(
      handleDemoApiFetch(`/api/canvass/${DEMO_PROJECT_ID}`)
    ).rejects.toThrow(/Turnkey/i);
    await expect(
      handleDemoApiFetch(`/api/payroll/${DEMO_PROJECT_ID}`)
    ).rejects.toThrow(/Turnkey/i);
  });

  it('Self-Managed mode shares Material & Labor actuals with Homeowner', async () => {
    toggleDemoBuildMode();
    setDemoRole('homeowner');
    (globalThis as any).window.location.pathname = '/o/demo-owner';

    const summary = await handleDemoApiFetch(`/api/projects/${DEMO_PROJECT_ID}/summary`);
    expect(summary.project.buildMode).toBe('self_managed');
    expect(summary.ledgerTotals.materialActualCentavos).toBeGreaterThan(0);
    expect(summary.ledgerTotals.laborActualCentavos).toBeGreaterThan(0);
  });

  it('Foreman role hides contract totals, worker daily rates, and billing', async () => {
    setDemoRole('foreman');
    (globalThis as any).window.location.pathname = '/f/demo-foreman';

    const summary = await handleDemoApiFetch(`/api/projects/${DEMO_PROJECT_ID}/summary`);
    expect(summary.project.contractAmountCentavos).toBeNull();
    expect(summary.ledgerTotals.ownerPaymentCentavos).toBeNull();

    const payroll = await handleDemoApiFetch(`/api/payroll/${DEMO_PROJECT_ID}`);
    for (const worker of payroll.workers) {
      expect(worker.daily_rate_centavos).toBeUndefined();
    }

    const canvass = await handleDemoApiFetch(`/api/canvass/${DEMO_PROJECT_ID}`);
    expect(Array.isArray(canvass.pendingDeliveries)).toBe(true);
    expect(canvass.pendingDeliveries.length).toBeGreaterThan(0);
    expect(canvass.quotes).toBeUndefined();

    await expect(
      handleDemoApiFetch(`/api/billing/${DEMO_PROJECT_ID}`)
    ).rejects.toThrow(/Forbidden/i);
  });
});
