import { describe, expect, it } from 'vitest';
import { compareHardwareCanvass } from '../src/domain/canvassMath';
import {
  computeAtmDenominations,
  computeWeeklyPayroll,
} from '../src/domain/payrollMath';
import {
  computeChangeOrderTotal,
  computeOverallAccomplishedBps,
  computeProgressBilling,
} from '../src/domain/billingMath';

describe('Buhos formal domain properties', () => {
  it('payroll conservation, vale carryover, and ATM bill sum hold exhaustively', () => {
    const dailyRates = [55_000, 72_000, 85_000];
    const valesGrid = [0, 50_000, 200_000, 600_000];
    const sunMults = [10000, 13000];
    let cases = 0;

    for (const rate of dailyRates) {
      for (const valeAmt of valesGrid) {
        for (const sunMult of sunMults) {
          const result = computeWeeklyPayroll(
            [
              {
                id: 'worker-a',
                name: 'Mang Jun',
                trade: 'Mason',
                dailyRateCentavos: rate,
                priorValeCarryoverCentavos: 25_000,
              },
            ],
            [
              { workerId: 'worker-a', milestoneId: 'ms-1', workDate: '2026-12-14', status: 'full', otHours: 0 },
              { workerId: 'worker-a', milestoneId: 'ms-1', workDate: '2026-12-15', status: 'ot', otHours: 2 },
              { workerId: 'worker-a', milestoneId: 'ms-1', workDate: '2026-12-16', status: 'half', otHours: 0 },
              { workerId: 'worker-a', milestoneId: 'ms-1', workDate: '2026-12-20', status: 'full', otHours: 0 },
            ],
            [{ workerId: 'worker-a', amountCentavos: valeAmt }],
            sunMult
          );
          cases++;
          const line = result.items[0];
          expect(line.netCentavos + line.valeDeductedCentavos).toBe(line.grossCentavos);
          expect(line.valeCarryoverCentavos).toBe(line.totalValeDueCentavos - line.valeDeductedCentavos);
          expect(line.netCentavos).toBeGreaterThanOrEqual(0);
          expect(Number.isInteger(line.netCentavos)).toBe(true);

          const atm = result.atmBreakdown;
          const atmSumPesos =
            atm.b1000 * 1000 +
            atm.b500 * 500 +
            atm.b100 * 100 +
            atm.b50 * 50 +
            atm.b20 * 20 +
            atm.coinsPesos;
          const expectedPesos = line.netCentavos > 0 ? Math.round(line.netCentavos / 100) : 0;
          expect(atmSumPesos).toBe(expectedPesos);
        }
      }
    }
    expect(cases).toBe(24);
  });

  it('ATM denomination decomposition holds for boundary payouts', () => {
    for (const amt of [0, 100, 1900, 2000, 7500, 189_500, 523_700]) {
      const breakdown = computeAtmDenominations([amt]);
      const rebuilt =
        breakdown.b1000 * 1000 +
        breakdown.b500 * 500 +
        breakdown.b100 * 100 +
        breakdown.b50 * 50 +
        breakdown.b20 * 20 +
        breakdown.coinsPesos;
      expect(rebuilt).toBe(Math.round(amt / 100));
      expect(breakdown.coinsPesos).toBeLessThan(20);
    }
  });

  it('billing DP recoupment cap, 10% retention, and non-negative net hold exhaustively', () => {
    let cases = 0;
    for (const contract of [100_000_000, 650_000_000]) {
      for (const dpPaid of [0, 50_000_000, 130_000_000]) {
        for (const bps of [0, 2500, 4650, 8000, 10000]) {
          for (const prevBilled of [0, 136_500_000, 500_000_000]) {
            const billing = computeProgressBilling({
              contractAmountCentavos: contract,
              downpaymentPctBps: 2000,
              downpaymentPaidCentavos: dpPaid,
              retentionPctBps: 1000,
              overallAccomplishedBps: bps,
              previousBaseBillingsCentavos: prevBilled,
              unbilledApprovedChangeOrdersCentavos: 13_800_000,
            });
            cases++;
            expect(billing.cumulativeDpRecoupmentCentavos).toBeLessThanOrEqual(dpPaid);
            expect(billing.cumulativeRetentionCentavos).toBe(
              Math.round((billing.grossAccomplishedCentavos * 1000) / 10000)
            );
            expect(billing.netCollectibleCentavos).toBeGreaterThanOrEqual(0);
            expect(billing.netCollectibleCentavos).toBe(
              billing.currentBaseBillingCentavos + billing.changeOrdersCentavos
            );
          }
        }
      }
    }
    expect(cases).toBe(90);
  });

  it('accomplishment weight sum and change order markup are exact integers', () => {
    expect(
      computeOverallAccomplishedBps([
        { weightBps: 1000, accomplishedBps: 10000 },
        { weightBps: 2000, accomplishedBps: 10000 },
        { weightBps: 2500, accomplishedBps: 6600 },
        { weightBps: 4500, accomplishedBps: 0 },
      ])
    ).toBe(4650);
    expect(computeChangeOrderTotal(12_000_000, 1500)).toBe(13_800_000);
  });

  it('canvass split-order chooses lowest quotes and applies free-delivery thresholds accurately', () => {
    const canvass = compareHardwareCanvass(
      [
        { id: 'cement', name: 'Cement', unit: 'bags', quantity: 100, estimatedUnitCentavos: 25_000 },
        { id: 'rebar', name: 'Rebar', unit: 'pcs', quantity: 100, estimatedUnitCentavos: 39_000 },
      ],
      [
        { id: 'sup-a', name: 'Store A', deliveryFeeCentavos: 150_000, freeDeliveryThresholdCentavos: 3_000_000 },
        { id: 'sup-b', name: 'Store B', deliveryFeeCentavos: 200_000, freeDeliveryThresholdCentavos: 3_500_000 },
      ],
      [
        { bomItemId: 'cement', supplierId: 'sup-a', unitPriceCentavos: 23_000 },
        { bomItemId: 'cement', supplierId: 'sup-b', unitPriceCentavos: 24_500 },
        { bomItemId: 'rebar', supplierId: 'sup-a', unitPriceCentavos: 39_000 },
        { bomItemId: 'rebar', supplierId: 'sup-b', unitPriceCentavos: 36_000 },
      ]
    );
    expect(canvass.splitOrderGrandTotalCentavos).toBe(6_050_000);
    expect(canvass.splitOrderDeliveryFeesCentavos).toBe(150_000);
    expect(canvass.bestSingleStore?.grandTotalCentavos).toBe(6_050_000);
  });
});
