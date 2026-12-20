import { describe, expect, it } from 'vitest';
import { compareHardwareCanvass } from '../../src/domain/canvassMath';
import { pesosToCentavos } from '../../src/domain/money';

describe('compareHardwareCanvass', () => {
  it('picks cheapest supplier per item and compares split-order vs best single-store with delivery thresholds', () => {
    const suppliers = [
      {
        id: 's1',
        name: 'Cordillera Steel',
        deliveryFeeCentavos: pesosToCentavos(800),
        freeDeliveryThresholdCentavos: null,
      },
      {
        id: 's2',
        name: 'Baguio Lumber',
        deliveryFeeCentavos: pesosToCentavos(1000),
        freeDeliveryThresholdCentavos: pesosToCentavos(50000),
      },
    ];

    const items = [
      {
        id: 'i1',
        name: 'Portland Cement',
        unit: 'bags',
        quantity: 200,
        estimatedUnitCentavos: pesosToCentavos(250),
      },
      {
        id: 'i2',
        name: '16mm Deformed Bar',
        unit: 'pcs',
        quantity: 100,
        estimatedUnitCentavos: pesosToCentavos(360),
      },
    ];

    const quotes = [
      // Cement: Baguio Lumber cheaper (240 vs 255) -> 200 * 240 = 48,000 (< 50k threshold, so +1,000 delivery)
      { bomItemId: 'i1', supplierId: 's1', unitPriceCentavos: pesosToCentavos(255) },
      { bomItemId: 'i1', supplierId: 's2', unitPriceCentavos: pesosToCentavos(240) },
      // Rebar: Cordillera Steel cheaper (340 vs 370) -> 100 * 340 = 34,000 (+800 delivery)
      { bomItemId: 'i2', supplierId: 's1', unitPriceCentavos: pesosToCentavos(340) },
      { bomItemId: 'i2', supplierId: 's2', unitPriceCentavos: pesosToCentavos(370) },
    ];

    const result = compareHardwareCanvass(items, suppliers, quotes);

    // Split order: 48,000 + 34,000 = 82,000 items + 1,000 + 800 = 83,800
    expect(result.splitOrderItemsSubtotalCentavos).toBe(pesosToCentavos(82000));
    expect(result.splitOrderDeliveryFeesCentavos).toBe(pesosToCentavos(1800));
    expect(result.splitOrderGrandTotalCentavos).toBe(pesosToCentavos(83800));

    // Single store s1: 200*255 (51,000) + 100*340 (34,000) = 85,000 + 800 = 85,800
    // Single store s2: 200*240 (48,000) + 100*370 (37,000) = 85,000 + 0 (free delivery >= 50k) = 85,000
    expect(result.bestSingleStore?.supplierId).toBe('s2');
    expect(result.bestSingleStore?.deliveryFeeCentavos).toBe(0);
    expect(result.bestSingleStore?.grandTotalCentavos).toBe(pesosToCentavos(85000));

    // Split saves 85,000 - 83,800 = 1,200
    expect(result.splitOrderSavingsCentavos).toBe(pesosToCentavos(1200));
  });
});
