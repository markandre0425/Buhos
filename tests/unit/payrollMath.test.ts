import { describe, expect, it } from 'vitest';
import {
  computeAtmDenominations,
  computeWeeklyPayroll,
  isSundayDate,
} from '../../src/domain/payrollMath';
import { pesosToCentavos } from '../../src/domain/money';

describe('payrollMath', () => {
  it('identifies Sunday dates accurately', () => {
    expect(isSundayDate('2026-12-20')).toBe(true);  // Sun
    expect(isSundayDate('2026-12-19')).toBe(false); // Sat
  });

  it('computes 7-day Mon-Sun payroll with configurable Sunday multiplier, OT, vale carryover, and milestone allocation', () => {
    const workers = [
      {
        id: 'w1',
        name: 'Mang Jun',
        trade: 'Lead Mason',
        dailyRateCentavos: pesosToCentavos(800),
      },
      {
        id: 'w2',
        name: 'Dante',
        trade: 'Helper',
        dailyRateCentavos: pesosToCentavos(600),
        priorValeCarryoverCentavos: pesosToCentavos(500),
      },
    ];

    const attendance = [
      // w1 works Sat (full + 2h OT) on m1, and Sun (full) on m2
      { workerId: 'w1', milestoneId: 'm1', workDate: '2026-12-19', status: 'ot' as const, otHours: 2 },
      { workerId: 'w1', milestoneId: 'm2', workDate: '2026-12-20', status: 'full' as const, otHours: 0 },
      // w2 works Sat (half) on m1 -> gross = 300, vale due = 500 + 200 = 700 -> net 0, carryover 400
      { workerId: 'w2', milestoneId: 'm1', workDate: '2026-12-19', status: 'half' as const, otHours: 0 },
    ];

    const vales = [
      { workerId: 'w1', amountCentavos: pesosToCentavos(500) },
      { workerId: 'w2', amountCentavos: pesosToCentavos(200) },
    ];

    // Sunday multiplier = 1.3x (13000 bps)
    const res = computeWeeklyPayroll(workers, attendance, vales, 13000);

    const w1 = res.items[0];
    // Sat: 800 + (2 * 100 * 1.25 = 250) = 1050; Sun: 800 * 1.3 = 1040 -> gross = 2090
    expect(w1.regularDays).toBe(1);
    expect(w1.sundayDays).toBe(1);
    expect(w1.otHours).toBe(2);
    expect(w1.grossCentavos).toBe(pesosToCentavos(2090));
    expect(w1.valeDeductedCentavos).toBe(pesosToCentavos(500));
    expect(w1.netCentavos).toBe(pesosToCentavos(1590));
    expect(w1.valeCarryoverCentavos).toBe(0);

    const w2 = res.items[1];
    expect(w2.grossCentavos).toBe(pesosToCentavos(300));
    expect(w2.valeDeductedCentavos).toBe(pesosToCentavos(300));
    expect(w2.netCentavos).toBe(0);
    expect(w2.valeCarryoverCentavos).toBe(pesosToCentavos(400));

    // Milestone labor allocation: m1 = 1050 + 300 = 1350; m2 = 1040
    expect(res.milestoneTotalsCentavos['m1']).toBe(pesosToCentavos(1350));
    expect(res.milestoneTotalsCentavos['m2']).toBe(pesosToCentavos(1040));
  });

  it('computes ATM bills per worker envelope rather than pooled sum', () => {
    // Two workers each getting ₱1,900:
    // Per envelope: each needs 1x1000, 1x500, 4x100 => total 2x1000, 2x500, 8x100
    // (Pooled ₱3,800 would wrongly ask for 3x1000, 1x500, 3x100, leaving you unable to split into two envelopes!)
    const bills = computeAtmDenominations([
      pesosToCentavos(1900),
      pesosToCentavos(1900),
    ]);
    expect(bills).toEqual({
      b1000: 2,
      b500: 2,
      b100: 8,
      b50: 0,
      b20: 0,
      coinsPesos: 0,
    });
  });
});
