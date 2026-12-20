import { applyBps } from './money';

export interface MilestoneWeightProgress {
  weightBps: number;       // e.g. 2500 = 25%
  accomplishedBps: number; // e.g. 6600 = 66%
}

export interface ProgressBillingInput {
  contractAmountCentavos: number;
  downpaymentPctBps: number;       // e.g. 2000 = 20%
  downpaymentPaidCentavos: number; // actual DP paid cap
  retentionPctBps: number;         // e.g. 1000 = 10%
  overallAccomplishedBps: number;  // e.g. 4650 = 46.5%
  previousBaseBillingsCentavos: number; // sum of previous non-draft base billings
  unbilledApprovedChangeOrdersCentavos: number;
}

export interface ProgressBillingResult {
  overallAccomplishedBps: number;
  grossAccomplishedCentavos: number;
  cumulativeDpRecoupmentCentavos: number;
  cumulativeRetentionCentavos: number;
  cumulativeNetBaseEarnedCentavos: number;
  currentBaseBillingCentavos: number;
  changeOrdersCentavos: number;
  netCollectibleCentavos: number;
}

export function computeOverallAccomplishedBps(
  milestones: MilestoneWeightProgress[]
): number {
  const sum = milestones.reduce(
    (acc, m) => acc + (m.weightBps * m.accomplishedBps) / 10000,
    0
  );
  return Math.round(sum);
}

export function computeChangeOrderTotal(
  baseCostCentavos: number,
  markupBps: number
): number {
  return baseCostCentavos + applyBps(baseCostCentavos, markupBps);
}

export function computeProgressBilling(
  input: ProgressBillingInput
): ProgressBillingResult {
  const grossAccomplishedCentavos = applyBps(
    input.contractAmountCentavos,
    input.overallAccomplishedBps
  );

  const proRataDpRecoupment = applyBps(
    grossAccomplishedCentavos,
    input.downpaymentPctBps
  );
  const cumulativeDpRecoupmentCentavos = Math.min(
    input.downpaymentPaidCentavos,
    proRataDpRecoupment
  );

  const cumulativeRetentionCentavos = applyBps(
    grossAccomplishedCentavos,
    input.retentionPctBps
  );

  const cumulativeNetBaseEarnedCentavos =
    grossAccomplishedCentavos -
    cumulativeDpRecoupmentCentavos -
    cumulativeRetentionCentavos;

  const currentBaseBillingCentavos = Math.max(
    0,
    cumulativeNetBaseEarnedCentavos - input.previousBaseBillingsCentavos
  );

  const changeOrdersCentavos = Math.max(
    0,
    input.unbilledApprovedChangeOrdersCentavos
  );

  const netCollectibleCentavos =
    currentBaseBillingCentavos + changeOrdersCentavos;

  return {
    overallAccomplishedBps: input.overallAccomplishedBps,
    grossAccomplishedCentavos,
    cumulativeDpRecoupmentCentavos,
    cumulativeRetentionCentavos,
    cumulativeNetBaseEarnedCentavos,
    currentBaseBillingCentavos,
    changeOrdersCentavos,
    netCollectibleCentavos,
  };
}
