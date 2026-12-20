import { useState } from 'react';
import { Plus, CheckCircle2, Store, PackageCheck } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { formatPeso, pesosToCentavos } from '@/domain/money';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface ModuleCanvassProps {
  projectId: string;
  milestones: any[];
  data: any;
  onRefresh: () => void;
}

export function ModuleCanvass({
  projectId,
  milestones,
  data,
  onRefresh,
}: ModuleCanvassProps) {
  const [showSupplier, setShowSupplier] = useState(false);
  const [supName, setSupName] = useState('');
  const [supFee, setSupFee] = useState('800');
  const [supFreeAt, setSupFreeAt] = useState('50000');

  const [showItem, setShowItem] = useState(false);
  const [itemName, setItemName] = useState('');
  const [itemUnit, setItemUnit] = useState('bags');
  const [itemQty, setItemQty] = useState('100');
  const [itemEst, setItemEst] = useState('245');
  const [itemMilestone, setItemMilestone] = useState(milestones[0]?.id || '');

  const [quoteModal, setQuoteModal] = useState<{ item: any; supplier: any } | null>(null);
  const [quotePrice, setQuotePrice] = useState('');

  async function addSupplier(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch(`/api/canvass/${projectId}/suppliers`, {
        method: 'POST',
        body: JSON.stringify({
          name: supName,
          deliveryFeeCentavos: pesosToCentavos(Number(supFee) || 0),
          freeDeliveryThresholdCentavos: supFreeAt
            ? pesosToCentavos(Number(supFreeAt))
            : null,
        }),
      });
      toast.success('Hardware store added');
      setShowSupplier(false);
      setSupName('');
      onRefresh();
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  async function addBomItem(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch(`/api/canvass/${projectId}/items`, {
        method: 'POST',
        body: JSON.stringify({
          milestoneId: itemMilestone || milestones[0]?.id,
          name: itemName,
          unit: itemUnit,
          quantity: Number(itemQty),
          estimatedUnitCentavos: pesosToCentavos(Number(itemEst) || 0),
        }),
      });
      toast.success('BOM item added');
      setShowItem(false);
      setItemName('');
      onRefresh();
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  async function saveQuote(e: React.FormEvent) {
    e.preventDefault();
    if (!quoteModal) return;
    try {
      await apiFetch(`/api/canvass/${projectId}/quotes`, {
        method: 'POST',
        body: JSON.stringify({
          bomItemId: quoteModal.item.id,
          supplierId: quoteModal.supplier.id,
          unitPriceCentavos: pesosToCentavos(Number(quotePrice)),
        }),
      });
      toast.success('Quote updated');
      setQuoteModal(null);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  async function approvePo(bomItemId: string, supplierId: string) {
    try {
      await apiFetch(`/api/canvass/${projectId}/approve-po`, {
        method: 'POST',
        body: JSON.stringify({ bomItemId, supplierId }),
      });
      toast.success('PO Approved — now visible in Foreman Receive DR tab');
      onRefresh();
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  async function quickReceiveDr(item: any, supplierId: string) {
    try {
      await apiFetch(`/api/canvass/${projectId}/receive-dr`, {
        method: 'POST',
        body: JSON.stringify({
          bomItemId: item.id,
          supplierId,
          drNumber: `DR-${Math.floor(1000 + Math.random() * 9000)}`,
          qtyReceived: item.quantity,
        }),
      });
      toast.success('DR Received! Posted automatically to Milestone Material Spend.');
      onRefresh();
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  const suppliers: any[] = data?.suppliers ?? [];
  const items: any[] = data?.bomItems ?? [];
  const quotes: any[] = data?.quotes ?? [];
  const comp = data?.comparison;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold">Hardware Canvass & BOM Comparator</h2>
          <p className="text-xs text-muted-foreground">
            Click any supplier cell to log a unit quote. Cheapest quote highlights in green.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setShowSupplier(true)}>
            <Store className="h-4 w-4" /> Add Hardware Store
          </Button>
          <Button size="sm" onClick={() => setShowItem(true)}>
            <Plus className="h-4 w-4" /> Add BOM Item
          </Button>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>BOM Quote Matrix</CardTitle>
            {comp && comp.splitOrderSavingsCentavos > 0 && (
              <Badge variant="success">
                Split-Order Saves {formatPeso(comp.splitOrderSavingsCentavos)}
              </Badge>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {items.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                Add your first hardware store and BOM material (e.g., Portland Cement, 16mm Rebar, 6&quot; CHB).
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Material</TableHead>
                    <TableHead>Qty</TableHead>
                    {suppliers.map((s) => (
                      <TableHead key={s.id}>{s.name}</TableHead>
                    ))}
                    <TableHead>Action / Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => {
                    const winner = comp?.itemWinners?.find(
                      (w: any) => w.bomItemId === item.id
                    );
                    return (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="font-semibold">{item.name}</div>
                          <div className="text-[11px] text-muted-foreground tabular-nums">
                            Est: {formatPeso(item.estimated_unit_centavos)}/{item.unit}
                          </div>
                        </TableCell>
                        <TableCell className="tabular-nums whitespace-nowrap">
                          {item.quantity} {item.unit}
                        </TableCell>
                        {suppliers.map((s) => {
                          const quote = quotes.find(
                            (x) => x.bom_item_id === item.id && x.supplier_id === s.id
                          );
                          const isBest =
                            quote && winner?.winningSupplierId === s.id;
                          return (
                            <TableCell key={s.id}>
                              <button
                                type="button"
                                onClick={() => {
                                  setQuoteModal({ item, supplier: s });
                                  setQuotePrice(
                                    quote ? String(quote.unit_price_centavos / 100) : ''
                                  );
                                }}
                                className={`rounded-md px-2 py-1 text-xs font-semibold tabular-nums cursor-pointer ${
                                  isBest
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold'
                                    : 'hover:bg-muted text-foreground'
                                }`}
                              >
                                {quote ? formatPeso(quote.unit_price_centavos, { showDecimals: true }) : '+ Quote'}
                              </button>
                            </TableCell>
                          );
                        })}
                        <TableCell>
                          {item.status === 'received' ? (
                            <Badge variant="success">
                              <CheckCircle2 className="h-3 w-3" /> DR Received
                            </Badge>
                          ) : item.status === 'po_approved' && winner?.winningSupplierId ? (
                            <Button
                              size="sm"
                              variant="success"
                              onClick={() => quickReceiveDr(item, winner.winningSupplierId)}
                            >
                              <PackageCheck className="h-3.5 w-3.5" /> Mark DR Recv
                            </Button>
                          ) : winner?.winningSupplierId ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => approvePo(item.id, winner.winningSupplierId)}
                            >
                              Approve PO
                            </Button>
                          ) : (
                            <Badge variant="outline">Needs Quote</Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Split vs. Single-Store Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between items-start border-b border-dashed border-border pb-2.5">
              <div>
                <div className="font-bold">Split Order (Cheapest / Item)</div>
                <div className="text-xs text-muted-foreground tabular-nums">
                  Delivery fees: {formatPeso(comp?.splitOrderDeliveryFeesCentavos ?? 0)}
                </div>
              </div>
              <div className="font-extrabold text-emerald-700 tabular-nums">
                {formatPeso(comp?.splitOrderGrandTotalCentavos ?? 0)}
              </div>
            </div>

            {(comp?.singleStoreSummaries ?? []).map((s: any) => (
              <div
                key={s.supplierId}
                className="flex justify-between items-start border-b border-dashed border-border pb-2.5"
              >
                <div>
                  <div className="font-semibold">{s.supplierName}</div>
                  <div className="text-xs text-muted-foreground">
                    {s.complete
                      ? `Delivery: ${formatPeso(s.deliveryFeeCentavos)}`
                      : `Quoted ${s.quotedCount}/${items.length} items`}
                  </div>
                </div>
                <div className="font-bold tabular-nums">
                  {s.complete ? formatPeso(s.grandTotalCentavos) : '—'}
                </div>
              </div>
            ))}

            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900">
              <strong>Auto-Ledger Link:</strong> Marking a PO received (here or from the Foreman phone) immediately posts the exact peso cost to that stage&apos;s material spend.
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Add Supplier Dialog */}
      <Dialog open={showSupplier} onOpenChange={setShowSupplier}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Local Hardware Store</DialogTitle>
          </DialogHeader>
          <form onSubmit={addSupplier} className="space-y-3">
            <Input
              placeholder="Store Name (e.g., Baguio Lumber & Hardware)"
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
              required
            />
            <Input
              type="number"
              placeholder="Delivery Fee (₱)"
              value={supFee}
              onChange={(e) => setSupFee(e.target.value)}
            />
            <Input
              type="number"
              placeholder="Free Delivery Threshold (₱, leave blank if none)"
              value={supFreeAt}
              onChange={(e) => setSupFreeAt(e.target.value)}
            />
            <Button type="submit" className="w-full">Save Supplier</Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add BOM Item Dialog */}
      <Dialog open={showItem} onOpenChange={setShowItem}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Bill of Materials (BOM) Item</DialogTitle>
          </DialogHeader>
          <form onSubmit={addBomItem} className="space-y-3">
            <select
              value={itemMilestone || milestones[0]?.id || ''}
              onChange={(e) => setItemMilestone(e.target.value)}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              {milestones.map((m) => (
                <option key={m.id} value={m.id}>
                  Stage {m.sort_order}: {m.name}
                </option>
              ))}
            </select>
            <Input
              placeholder="Material (e.g., Portland Cement 40kg)"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="number"
                step="any"
                placeholder="Quantity"
                value={itemQty}
                onChange={(e) => setItemQty(e.target.value)}
                required
              />
              <Input
                placeholder="Unit (bags, pcs, cu.m)"
                value={itemUnit}
                onChange={(e) => setItemUnit(e.target.value)}
                required
              />
            </div>
            <Input
              type="number"
              step="any"
              placeholder="Estimated Unit Price (₱)"
              value={itemEst}
              onChange={(e) => setItemEst(e.target.value)}
            />
            <Button type="submit" className="w-full">Add to BOM</Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Quote Dialog */}
      <Dialog open={Boolean(quoteModal)} onOpenChange={(o) => !o && setQuoteModal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Unit Quote — {quoteModal?.supplier?.name}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={saveQuote} className="space-y-3">
            <p className="text-xs text-muted-foreground">
              {quoteModal?.item?.name} ({quoteModal?.item?.quantity} {quoteModal?.item?.unit})
            </p>
            <Input
              type="number"
              step="any"
              placeholder="Unit Price in Pesos (e.g., 239.50)"
              value={quotePrice}
              onChange={(e) => setQuotePrice(e.target.value)}
              autoFocus
              required
            />
            <Button type="submit" className="w-full">Save Quote</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
