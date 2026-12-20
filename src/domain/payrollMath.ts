export type AttendanceStatus = 'full' | 'half' | 'ot' | 'absent';

export interface PayrollWorker {
  id: string;
  name: string;
  trade: string;
  dailyRateCentavos: number;
  priorValeCarryoverCentavos?: number;
}

export interface AttendanceRecord {
  workerId: string;
  milestoneId: string;
  workDate: string; // YYYY-MM-DD
  status: AttendanceStatus;
  otHours: number;
}

export interface ValeRecord {
  workerId: string;
  amountCentavos: number;
}

export interface AtmBreakdown {
  b1000: number;
  b500: number;
  b100: number;
  b50: number;
  b20: number;
  coinsPesos: number;
}

export interface WorkerPayrollLine {
  workerId: string;
  workerName: string;
  trade: string;
  dailyRateCentavos: number;
  regularDays: number;
  sundayDays: number;
  otHours: number;
  grossCentavos: number;
  totalValeDueCentavos: number;
  valeDeductedCentavos: number;
  valeCarryoverCentavos: number;
  netCentavos: number;
  milestoneAllocations: Record<string, number>;
}

export interface PayrollComputationResult {
  items: WorkerPayrollLine[];
  totalGrossCentavos: number;
  totalValeDeductedCentavos: number;
  totalNetCentavos: number;
  atmBreakdown: AtmBreakdown;
  milestoneTotalsCentavos: Record<string, number>;
}

export function isSundayDate(isoDate: string): boolean {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return false;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
}

function dayUnitsForStatus(status: AttendanceStatus): number {
  switch (status) {
    case 'full':
    case 'ot':
      return 1;
    case 'half':
      return 0.5;
    case 'absent':
      return 0;
  }
}

/**
 * Computes exact bills per worker envelope first, then sums across the crew
 * so every worker's cash envelope can be filled cleanly without change issues.
 */
export function computeAtmDenominations(workerNetsCentavos: number[]): AtmBreakdown {
  const totals: AtmBreakdown = {
    b1000: 0,
    b500: 0,
    b100: 0,
    b50: 0,
    b20: 0,
    coinsPesos: 0,
  };

  for (const netCentavos of workerNetsCentavos) {
    if (netCentavos <= 0) continue;
    let remPesos = Math.round(netCentavos / 100);

    const n1000 = Math.floor(remPesos / 1000);
    totals.b1000 += n1000;
    remPesos -= n1000 * 1000;

    const n500 = Math.floor(remPesos / 500);
    totals.b500 += n500;
    remPesos -= n500 * 500;

    const n100 = Math.floor(remPesos / 100);
    totals.b100 += n100;
    remPesos -= n100 * 100;

    const n50 = Math.floor(remPesos / 50);
    totals.b50 += n50;
    remPesos -= n50 * 50;

    const n20 = Math.floor(remPesos / 20);
    totals.b20 += n20;
    remPesos -= n20 * 20;

    totals.coinsPesos += remPesos;
  }

  return totals;
}

export function computeWeeklyPayroll(
  workers: PayrollWorker[],
  attendance: AttendanceRecord[],
  vales: ValeRecord[],
  sundayMultiplierBps: number = 10000
): PayrollComputationResult {
  const milestoneTotalsCentavos: Record<string, number> = {};
  const items: WorkerPayrollLine[] = [];

  for (const worker of workers) {
    const workerLogs = attendance.filter((a) => a.workerId === worker.id);
    const workerVales = vales.filter((v) => v.workerId === worker.id);

    let regularDays = 0;
    let sundayDays = 0;
    let otHours = 0;
    let grossCentavos = 0;
    const milestoneAllocations: Record<string, number> = {};

    for (const log of workerLogs) {
      const units = dayUnitsForStatus(log.status);
      const isSun = isSundayDate(log.workDate);

      let dayPay = 0;
      if (isSun) {
        sundayDays += units;
        dayPay = Math.round(
          units * worker.dailyRateCentavos * (sundayMultiplierBps / 10000)
        );
      } else {
        regularDays += units;
        dayPay = Math.round(units * worker.dailyRateCentavos);
      }

      const logOt = log.status === 'absent' ? 0 : Math.max(0, log.otHours);
      otHours += logOt;
      const otPay = Math.round(logOt * (worker.dailyRateCentavos / 8) * 1.25);

      const linePay = dayPay + otPay;
      grossCentavos += linePay;

      if (linePay > 0) {
        milestoneAllocations[log.milestoneId] =
          (milestoneAllocations[log.milestoneId] ?? 0) + linePay;
        milestoneTotalsCentavos[log.milestoneId] =
          (milestoneTotalsCentavos[log.milestoneId] ?? 0) + linePay;
      }
    }

    const periodVale = workerVales.reduce((sum, v) => sum + v.amountCentavos, 0);
    const totalValeDueCentavos =
      (worker.priorValeCarryoverCentavos ?? 0) + periodVale;
    const valeDeductedCentavos = Math.min(grossCentavos, totalValeDueCentavos);
    const netCentavos = grossCentavos - valeDeductedCentavos;
    const valeCarryoverCentavos = totalValeDueCentavos - valeDeductedCentavos;

    items.push({
      workerId: worker.id,
      workerName: worker.name,
      trade: worker.trade,
      dailyRateCentavos: worker.dailyRateCentavos,
      regularDays,
      sundayDays,
      otHours,
      grossCentavos,
      totalValeDueCentavos,
      valeDeductedCentavos,
      valeCarryoverCentavos,
      netCentavos,
      milestoneAllocations,
    });
  }

  const totalGrossCentavos = items.reduce((s, i) => s + i.grossCentavos, 0);
  const totalValeDeductedCentavos = items.reduce(
    (s, i) => s + i.valeDeductedCentavos,
    0
  );
  const totalNetCentavos = items.reduce((s, i) => s + i.netCentavos, 0);
  const atmBreakdown = computeAtmDenominations(items.map((i) => i.netCentavos));

  return {
    items,
    totalGrossCentavos,
    totalValeDeductedCentavos,
    totalNetCentavos,
    atmBreakdown,
    milestoneTotalsCentavos,
  };
}
