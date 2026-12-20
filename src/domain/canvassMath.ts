export interface CanvassBomItem {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  estimatedUnitCentavos: number;
}

export interface CanvassSupplier {
  id: string;
  name: string;
  deliveryFeeCentavos: number;
  freeDeliveryThresholdCentavos: number | null;
}

export interface CanvassQuote {
  bomItemId: string;
  supplierId: string;
  unitPriceCentavos: number;
}

export interface ItemWinner {
  bomItemId: string;
  winningSupplierId: string | null;
  winningUnitPriceCentavos: number | null;
  lineTotalCentavos: number;
  estimatedLineTotalCentavos: number;
}

export interface SingleStoreSummary {
  supplierId: string;
  supplierName: string;
  complete: boolean;
  quotedCount: number;
  itemsSubtotalCentavos: number;
  deliveryFeeCentavos: number;
  grandTotalCentavos: number;
}

export interface CanvassComparisonResult {
  itemWinners: ItemWinner[];
  splitOrderItemsSubtotalCentavos: number;
  splitOrderDeliveryFeesCentavos: number;
  splitOrderGrandTotalCentavos: number;
  singleStoreSummaries: SingleStoreSummary[];
  bestSingleStore: SingleStoreSummary | null;
  splitOrderSavingsCentavos: number;
  bomEstimatedTotalCentavos: number;
}

function calcDeliveryFee(
  subtotalCentavos: number,
  supplier: CanvassSupplier
): number {
  if (subtotalCentavos <= 0) return 0;
  if (
    supplier.freeDeliveryThresholdCentavos !== null &&
    subtotalCentavos >= supplier.freeDeliveryThresholdCentavos
  ) {
    return 0;
  }
  return supplier.deliveryFeeCentavos;
}

export function compareHardwareCanvass(
  items: CanvassBomItem[],
  suppliers: CanvassSupplier[],
  quotes: CanvassQuote[]
): CanvassComparisonResult {
  const supplierMap = new Map(suppliers.map((s) => [s.id, s]));
  const quoteIndex = new Map<string, CanvassQuote[]>();

  for (const quote of quotes) {
    const list = quoteIndex.get(quote.bomItemId) ?? [];
    list.push(quote);
    quoteIndex.set(quote.bomItemId, list);
  }

  const itemWinners: ItemWinner[] = [];
  const splitSupplierSubtotals = new Map<string, number>();
  let bomEstimatedTotalCentavos = 0;

  for (const item of items) {
    const estimatedLineTotalCentavos = Math.round(
      item.quantity * item.estimatedUnitCentavos
    );
    bomEstimatedTotalCentavos += estimatedLineTotalCentavos;

    const itemQuotes = quoteIndex.get(item.id) ?? [];
    if (itemQuotes.length === 0) {
      itemWinners.push({
        bomItemId: item.id,
        winningSupplierId: null,
        winningUnitPriceCentavos: null,
        lineTotalCentavos: 0,
        estimatedLineTotalCentavos,
      });
      continue;
    }

    let best = itemQuotes[0];
    for (let i = 1; i < itemQuotes.length; i++) {
      if (itemQuotes[i].unitPriceCentavos < best.unitPriceCentavos) {
        best = itemQuotes[i];
      }
    }

    const lineTotalCentavos = Math.round(item.quantity * best.unitPriceCentavos);
    splitSupplierSubtotals.set(
      best.supplierId,
      (splitSupplierSubtotals.get(best.supplierId) ?? 0) + lineTotalCentavos
    );

    itemWinners.push({
      bomItemId: item.id,
      winningSupplierId: best.supplierId,
      winningUnitPriceCentavos: best.unitPriceCentavos,
      lineTotalCentavos,
      estimatedLineTotalCentavos,
    });
  }

  let splitOrderItemsSubtotalCentavos = 0;
  let splitOrderDeliveryFeesCentavos = 0;

  for (const [supplierId, subtotal] of splitSupplierSubtotals.entries()) {
    splitOrderItemsSubtotalCentavos += subtotal;
    const supplier = supplierMap.get(supplierId);
    if (supplier) {
      splitOrderDeliveryFeesCentavos += calcDeliveryFee(subtotal, supplier);
    }
  }

  const splitOrderGrandTotalCentavos =
    splitOrderItemsSubtotalCentavos + splitOrderDeliveryFeesCentavos;

  // Single-store comparison per supplier
  const singleStoreSummaries: SingleStoreSummary[] = suppliers.map((supplier) => {
    let itemsSubtotalCentavos = 0;
    let quotedCount = 0;

    for (const item of items) {
      const quote = (quoteIndex.get(item.id) ?? []).find(
        (x) => x.supplierId === supplier.id
      );
      if (quote) {
        quotedCount++;
        itemsSubtotalCentavos += Math.round(item.quantity * quote.unitPriceCentavos);
      }
    }

    const complete = items.length > 0 && quotedCount === items.length;
    const deliveryFeeCentavos = complete
      ? calcDeliveryFee(itemsSubtotalCentavos, supplier)
      : 0;

    return {
      supplierId: supplier.id,
      supplierName: supplier.name,
      complete,
      quotedCount,
      itemsSubtotalCentavos,
      deliveryFeeCentavos,
      grandTotalCentavos: itemsSubtotalCentavos + deliveryFeeCentavos,
    };
  });

  const completeStores = singleStoreSummaries
    .filter((s) => s.complete)
    .sort((a, b) => a.grandTotalCentavos - b.grandTotalCentavos);

  const bestSingleStore = completeStores[0] ?? null;
  const splitOrderSavingsCentavos = bestSingleStore
    ? bestSingleStore.grandTotalCentavos - splitOrderGrandTotalCentavos
    : 0;

  return {
    itemWinners,
    splitOrderItemsSubtotalCentavos,
    splitOrderDeliveryFeesCentavos,
    splitOrderGrandTotalCentavos,
    singleStoreSummaries,
    bestSingleStore,
    splitOrderSavingsCentavos,
    bomEstimatedTotalCentavos,
  };
}
