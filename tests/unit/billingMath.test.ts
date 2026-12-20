import { describe, expect, it } from 'vitest';
import {
  computeChangeOrderTotal,
  computeOverallAccomplishedBps,
  computeProgressBilling,
} from '../../src/domain/billingMath';
import { pesosToCentavos } from '../../src/domain/money';

describe('billingMath', () => {
  it('computes weighted overall physical accomplishment in basis points', () => {
    const overall = computeOverallAccomplishedBps([
      { weightBps: 1000, accomplishedBps: 10000 }, // 10% * 100% = 10%
      { weightBps: 2000, accomplishedBps: 10000 }, // 20% * 100% = 20%
      { weightBps: 2500, accomplishedBps: 6600 },  // 25% * 66%  = 16.5%
      { weightBps: 4500, accomplishedBps: 0 },     // 45% * 0%   = 0%
    ]);
    expect(overall).toBe(4650); // 46.5%
  });

  it('computes PH progress billing with DP recoupment, 10% retention, prior billings, and separate Change Order markup', () => {
    const coTotal = computeChangeOrderTotal(pesosToCentavos(100000), 1500); // +15% markup
    expect(coTotal).toBe(pesosToCentavos(115000));

    const billing = computeProgressBilling({
      contractAmountCentavos: pesosToCentavos(6800000),
      downpaymentPctBps: 2000, // 20%
      downpaymentPaidCentavos: pesosToCentavos(1360000),
      retentionPctBps: 1000, // 10%
      overallAccomplishedBps: 4650, // 46.5% -> Gross = 3,162,000
      previousBaseBillingsCentavos: pesosToCentavos(1620000),
      unbilledApprovedChangeOrdersCentavos: coTotal,
    });

    expect(billing.grossAccomplishedCentavos).toBe(pesosToCentavos(3162000));
    expect(billing.cumulativeDpRecoupmentCentavos).toBe(pesosToCentavos(632400));
    expect(billing.cumulativeRetentionCentavos).toBe(pesosToCentavos(316200));
    // Net Base Earned = 3,162,000 - 632,400 - 316,200 = 2,213,400
    expect(billing.cumulativeNetBaseEarnedCentavos).toBe(pesosToCentavos(2213400));
    // Current Base = 2,213,400 - 1,620,000 = 593,400
    expect(billing.currentBaseBillingCentavos).toBe(pesosToCentavos(593400));
    // Net Collectible = 593,400 + 115,000 = 708,400
    expect(billing.netCollectibleCentavos).toBe(pesosToCentavos(708400));
  });

  it('caps DP recoupment at actual downpayment paid', () => {
    const billing = computeProgressBilling({
      contractAmountCentavos: pesosToCentavos(1000000),
      downpaymentPctBps: 2000,
      downpaymentPaidCentavos: pesosToCentavos(50000), // partial DP paid
      retentionPctBps: 1000,
      overallAccomplishedBps: 5000, // 50% -> 20% pro-rata would be 100k, capped at 50k
      previousBaseBillingsCentavos: 0,
      unbilledApprovedChangeOrdersCentavos: 0,
    });

    expect(billing.cumulativeDpRecoupmentCentavos).toBe(pesosToCentavos(50000));
    expect(billing.netCollectibleCentavos).toBe(pesosToCentavos(400000)); // 500k - 50k DP - 50k retention
  });
});
