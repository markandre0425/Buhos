import { useState } from 'react';
import { Plus, FileCheck2, Printer, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { formatBpsPercent, formatPeso, pesosToCentavos } from '@/domain/money';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface ModuleMilestonesBillingProps {
  projectId: string;
  project: any;
  milestonesData: any;
  billingData: any;
  onRefresh: () => void;
}

export function ModuleMilestonesBilling({
  projectId,
  project,
  milestonesData,
  billingData,
  onRefresh,
}: ModuleMilestonesBillingProps) {
  const [showCo, setShowCo] = useState(false);
  const [coTitle, setCoTitle] = useState('');
  const [coBase, setCoBase] = useState('');
  const [coMarkup, setCoMarkup] = useState('15');
  const [issuing, setIssuing] = useState(false);

  async function updateProgress(milestoneId: string, pct: number) {
    try {
      await apiFetch(`/api/milestones/${projectId}/${milestoneId}`, {
        method: 'PATCH',
        body: JSON.stringify({ accomplishedBps: Math.round(pct * 100) }),
      });
      toast.success('Milestone accomplishment updated');
      onRefresh();
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  async function createChangeOrder(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch(`/api/milestones/${projectId}/change-orders`, {
        method: 'POST',
        body: JSON.stringify({
          title: coTitle,
          baseCostCentavos: pesosToCentavos(Number(coBase)),
          markupBps: Math.round(Number(coMarkup) * 100),
        }),
      });
      toast.success('Change Order added');
      setShowCo(false);
      setCoTitle('');
      setCoBase('');
      onRefresh();
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  async function approveCo(coId: string) {
    await apiFetch(`/api/milestones/${projectId}/change-orders/${coId}/approve`, {
      method: 'POST',
    });
    toast.success('Change Order approved — included in next Progress Billing');
    onRefresh();
  }

  async function issueBilling() {
    setIssuing(true);
    try {
      await apiFetch(`/api/billing/${projectId}/issue`, { method: 'POST' });
      toast.success('Progress Billing issued — ready in Homeowner Portal!');
      onRefresh();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setIssuing(false);
    }
  }

  async function verifyProof(billingId: string, proofId: string) {
    await apiFetch(
      `/api/billing/${projectId}/${billingId}/verify-payment/${proofId}`,
      { method: 'POST' }
    );
    toast.success('Payment verified & posted to Contract Ledger!');
    onRefresh();
  }

  const milestones: any[] = milestonesData?.milestones ?? [];
  const changeOrders: any[] = milestonesData?.changeOrders ?? [];
  const preview = billingData?.preview;
  const billings: any[] = billingData?.billings ?? [];
  const proofs: any[] = billingData?.paymentProofs ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h2 className="text-base font-bold">Progress, Milestones & PH Contract Billing</h2>
          <p className="text-xs text-muted-foreground">
            Live Material & Labor actuals roll up from Modules 1 & 2 into every stage.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print Statement
          </Button>
          <Button size="sm" variant="outline" onClick={() => setShowCo(true)}>
            <Plus className="h-4 w-4" /> Add Change Order
          </Button>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* Milestones */}
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Build Stages & Live Spend</CardTitle>
            <Badge variant="info" className="tabular-nums">
              {formatBpsPercent(preview?.overallAccomplishedBps ?? 0)} Overall
            </Badge>
          </CardHeader>
          <CardContent className="space-y-4">
            {milestones.map((m) => (
              <div key={m.id} className="space-y-1.5 border-b border-border/60 pb-3 last:border-0 last:pb-0">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-bold">
                    {m.sort_order}. {m.name}{' '}
                    <span className="text-xs font-normal text-muted-foreground">
                      ({formatBpsPercent(m.weight_bps)} wt)
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5 no-print">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      defaultValue={Math.round(m.accomplished_bps / 100)}
                      onBlur={(e) => updateProgress(m.id, Number(e.target.value))}
                      className="w-16 h-7 rounded border border-input px-2 text-xs font-bold text-right tabular-nums"
                    />
                    <span className="text-xs font-semibold">%</span>
                  </div>
                </div>
                <div className="h-2 rounded-full bg-stone-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      m.accomplished_bps >= 10000 ? 'bg-emerald-600' : 'bg-primary'
                    }`}
                    style={{ width: `${m.accomplished_bps / 100}%` }}
                  />
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground tabular-nums">
                  <span>Materials Actual: <strong>{formatPeso(m.material_actual_centavos ?? 0)}</strong></span>
                  <span>Labor Actual: <strong>{formatPeso(m.labor_actual_centavos ?? 0)}</strong></span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* PH Contract Billing Preview */}
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Next Progress Billing Computation</CardTitle>
            <Badge variant="default">PH Contract Math</Badge>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between py-1.5 border-b border-dashed border-border">
              <span>Base Contract Amount</span>
              <span className="tabular-nums font-semibold">
                {formatPeso(project?.contractAmountCentavos ?? 0)}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-dashed border-border">
              <span>Gross Accomplished ({formatBpsPercent(preview?.overallAccomplishedBps ?? 0)})</span>
              <span className="tabular-nums font-semibold">
                {formatPeso(preview?.grossAccomplishedCentavos ?? 0)}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-dashed border-border text-red-700">
              <span>Less: Pro-Rata DP Recoupment ({formatBpsPercent(project?.downpaymentPctBps ?? 2000)})</span>
              <span className="tabular-nums">-{formatPeso(preview?.cumulativeDpRecoupmentCentavos ?? 0)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-dashed border-border text-red-700">
              <span>Less: Retention Holdback ({formatBpsPercent(project?.retentionPctBps ?? 1000)})</span>
              <span className="tabular-nums">-{formatPeso(preview?.cumulativeRetentionCentavos ?? 0)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-dashed border-border text-emerald-700">
              <span>Plus: Unbilled Approved Change Orders</span>
              <span className="tabular-nums">+{formatPeso(preview?.changeOrdersCentavos ?? 0)}</span>
            </div>
            <div className="flex justify-between pt-2 text-base font-extrabold">
              <span>Net Collectible This Billing</span>
              <span className="tabular-nums text-primary">
                {formatPeso(preview?.netCollectibleCentavos ?? 0)}
              </span>
            </div>

            <Button
              className="w-full mt-3 no-print"
              disabled={issuing || (preview?.netCollectibleCentavos ?? 0) <= 0}
              onClick={issueBilling}
            >
              <FileCheck2 className="h-4 w-4" />
              {issuing ? 'Issuing Billing…' : 'Issue Progress Billing to Homeowner'}
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Change Orders & Issued Billings */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Change Orders (Tracked Separately)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {changeOrders.length === 0 ? (
              <p className="text-sm text-muted-foreground">No change orders logged.</p>
            ) : (
              changeOrders.map((co) => (
                <div
                  key={co.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
                >
                  <div>
                    <div className="font-bold">
                      CO #{co.co_number}: {co.title}
                    </div>
                    <div className="text-xs text-muted-foreground tabular-nums">
                      Base {formatPeso(co.base_cost_centavos)} + {formatBpsPercent(co.markup_bps)} markup ={' '}
                      <strong>{formatPeso(co.total_centavos)}</strong>
                    </div>
                  </div>
                  {co.status === 'pending' ? (
                    <Button size="sm" variant="success" onClick={() => approveCo(co.id)}>
                      Approve
                    </Button>
                  ) : (
                    <Badge variant="success">
                      {co.billed_in_progress_billing_id ? 'Billed' : 'Approved'}
                    </Badge>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Issued Billings & Owner Payment Proofs</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {billings.length === 0 ? (
              <p className="text-sm text-muted-foreground">No billings issued yet.</p>
            ) : (
              billings.map((b) => {
                const bProofs = proofs.filter((p) => p.progress_billing_id === b.id);
                return (
                  <div key={b.id} className="rounded-lg border border-border p-3 space-y-2 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-bold">
                        Billing #{b.billing_number} • {formatPeso(b.net_collectible_centavos)}
                      </span>
                      <Badge variant={b.status === 'paid' ? 'success' : 'warning'}>
                        {b.status.toUpperCase()}
                      </Badge>
                    </div>
                    {bProofs.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between bg-muted/60 rounded-md px-2.5 py-2 text-xs"
                      >
                        <span>
                          {p.method} • Ref: <strong>{p.reference_no || 'N/A'}</strong> ({formatPeso(p.amount_centavos)})
                        </span>
                        {p.verified_at ? (
                          <Badge variant="success">
                            <CheckCircle2 className="h-3 w-3" /> Verified
                          </Badge>
                        ) : (
                          <Button size="sm" variant="success" onClick={() => verifyProof(b.id, p.id)}>
                            Verify & Mark Paid
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      {/* Add Change Order Dialog */}
      <Dialog open={showCo} onOpenChange={setShowCo}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Change Order</DialogTitle>
          </DialogHeader>
          <form onSubmit={createChangeOrder} className="space-y-3">
            <Input
              placeholder="Title (e.g., Additional Retaining Wall Extension)"
              value={coTitle}
              onChange={(e) => setCoTitle(e.target.value)}
              required
            />
            <Input
              type="number"
              placeholder="Base Cost (₱)"
              value={coBase}
              onChange={(e) => setCoBase(e.target.value)}
              required
            />
            <Input
              type="number"
              placeholder="Agreed Markup (%)"
              value={coMarkup}
              onChange={(e) => setCoMarkup(e.target.value)}
              required
            />
            <Button type="submit" className="w-full">Save Change Order</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
