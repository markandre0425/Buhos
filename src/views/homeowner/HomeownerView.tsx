import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Lock, Upload, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError, apiFetch, uploadPhotoToR2 } from '@/lib/api';
import { compressSitePhoto } from '@/offline/imageCompress';
import { formatBpsPercent, formatPeso, pesosToCentavos } from '@/domain/money';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { HomeownerSkeleton } from '@/components/Skeletons';
import { PinGate } from '@/components/PinGate';

export function HomeownerView() {
  const { token = '' } = useParams();
  const [authState, setAuthState] = useState<'checking' | 'pin' | 'ready' | 'error'>('checking');
  const [pinError, setPinError] = useState<string | null>(null);
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const [projectName, setProjectName] = useState('');
  const [projectId, setProjectId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<any>(null);
  const [milestonesData, setMilestonesData] = useState<any>(null);
  const [billingData, setBillingData] = useState<any>(null);

  // Payment proof modal
  const [proofBilling, setProofBilling] = useState<any>(null);
  const [method, setMethod] = useState<'bank_transfer' | 'gcash' | 'check'>('bank_transfer');
  const [refNo, setRefNo] = useState('');
  const [amountPesos, setAmountPesos] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);

  const loadPortal = useCallback(async (pid: string) => {
    setLoading(true);
    try {
      const [s, m, b] = await Promise.all([
        apiFetch(`/api/projects/${pid}/summary`),
        apiFetch(`/api/milestones/${pid}`),
        apiFetch(`/api/billing/${pid}`),
      ]);
      setSummary(s);
      setMilestonesData(m);
      setBillingData(b);
    } catch {
      toast.error('Unable to load Homeowner Portal');
    } finally {
      setLoading(false);
    }
  }, []);

  const authenticate = useCallback(
    async (pin?: string) => {
      setSubmitting(true);
      setPinError(null);
      try {
        const res = await apiFetch('/api/auth/token', {
          method: 'POST',
          body: JSON.stringify({ role: 'owner', token, pin }),
        });
        setProjectId(res.projectId);
        setProjectName(res.projectName);
        setAuthState('ready');
        await loadPortal(res.projectId);
      } catch (err) {
        if (err instanceof ApiError && err.data?.pinRequired) {
          setProjectName(err.data.projectName || projectName);
          setAttemptsLeft(err.data.attemptsRemaining ?? null);
          setLockedUntil(err.data.lockedUntil ?? null);
          if (pin) setPinError(err.message);
          setAuthState('pin');
        } else {
          setAuthState('error');
        }
      } finally {
        setSubmitting(false);
      }
    },
    [token, projectName, loadPortal]
  );

  useEffect(() => {
    authenticate();
  }, [token]);

  async function approveBilling(billingId: string) {
    try {
      await apiFetch(`/api/billing/${projectId}/${billingId}/approve`, { method: 'POST' });
      toast.success('Progress billing approved!');
      await loadPortal(projectId);
    } catch (err: any) {
      toast.error(err.message || 'Could not approve billing');
    }
  }

  async function submitPaymentProof() {
    if (!proofBilling) return;
    setSubmitting(true);
    try {
      let photoR2Key: string | null = null;
      if (proofFile) {
        const compressed = await compressSitePhoto(proofFile);
        photoR2Key = await uploadPhotoToR2(projectId, 'payment', compressed.blob, compressed.filename);
      }
      await apiFetch(`/api/billing/${projectId}/${proofBilling.id}/payment-proof`, {
        method: 'POST',
        body: JSON.stringify({
          method,
          referenceNo: refNo,
          amountCentavos: pesosToCentavos(Number(amountPesos)),
          photoR2Key,
        }),
      });
      toast.success('Bank/GCash proof uploaded for Contractor verification!');
      setProofBilling(null);
      setRefNo('');
      setProofFile(null);
      await loadPortal(projectId);
    } catch (err: any) {
      toast.error(err.message || 'Upload failed');
    } finally {
      setSubmitting(false);
    }
  }

  if (authState === 'pin') {
    return (
      <PinGate
        roleLabel="Homeowner Portal"
        projectName={projectName}
        errorMessage={pinError}
        attemptsRemaining={attemptsLeft}
        lockedUntil={lockedUntil}
        submitting={submitting}
        onSubmitPin={(pin) => authenticate(pin)}
      />
    );
  }

  if (authState === 'error') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-center">
        <Card className="max-w-sm">
          <CardContent className="p-6 space-y-2">
            <h2 className="font-bold text-base">Portal Link Invalid</h2>
            <p className="text-sm text-muted-foreground">
              This shareable link is invalid or has been rotated by your contractor.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const cs = billingData?.contractSummary;
  const overallBps = billingData?.preview?.overallAccomplishedBps ?? 0;
  const isTurnkey = summary?.project?.buildMode === 'turnkey';

  return (
    <div className="min-h-screen bg-background pb-16">
      <header className="bg-[#14171c] text-white px-4 py-4">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-stone-400 font-semibold">
              Homeowner Portal • Zero-Download View
            </div>
            <h1 className="text-lg font-extrabold tracking-tight">
              {summary?.project?.name || projectName || 'Project Portal'}
            </h1>
          </div>
          <Badge variant={isTurnkey ? 'info' : 'success'}>
            {isTurnkey ? (
              <>
                <Lock className="h-3 w-3" /> Turnkey Contract View
              </>
            ) : (
              <>
                <ShieldCheck className="h-3 w-3" /> Self-Managed Full Ledger
              </>
            )}
          </Badge>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-4 space-y-5">
        {loading ? (
          <HomeownerSkeleton />
        ) : (
          <>
            {/* KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Card>
                <CardContent className="p-4">
                  <div className="text-[11px] font-bold uppercase text-muted-foreground">
                    Overall Accomplishment
                  </div>
                  <div className="text-2xl font-extrabold tabular-nums mt-1">
                    {formatBpsPercent(overallBps)}
                  </div>
                  <div className="mt-2 h-2 rounded-full bg-stone-200 overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full"
                      style={{ width: `${Math.min(100, overallBps / 100)}%` }}
                    />
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-[11px] font-bold uppercase text-muted-foreground">
                    Total Released
                  </div>
                  <div className="text-xl sm:text-2xl font-extrabold tabular-nums mt-1">
                    {formatPeso(cs?.totalReleasedCentavos ?? 0)}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    Incl. DP {formatPeso(cs?.downpaymentPaidCentavos ?? 0)}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-[11px] font-bold uppercase text-muted-foreground">
                    Retention Held
                  </div>
                  <div className="text-xl sm:text-2xl font-extrabold tabular-nums mt-1">
                    {formatPeso(cs?.cumulativeRetentionHeldCentavos ?? 0)}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    Released on final punchlist
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-[11px] font-bold uppercase text-muted-foreground">
                    Remaining Balance
                  </div>
                  <div className="text-xl sm:text-2xl font-extrabold tabular-nums mt-1 text-primary">
                    {formatPeso(cs?.remainingBalanceCentavos ?? 0)}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    Base + Approved COs
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Self-Managed Optional Visibility */}
            {(summary?.project?.shareMaterialsWithOwner || summary?.project?.sharePayrollWithOwner) && (
              <Card className="border-emerald-200 bg-emerald-50/40">
                <CardHeader>
                  <CardTitle className="text-emerald-900">
                    Self-Managed Direct Cost Spend (Shared)
                  </CardTitle>
                </CardHeader>
                <CardContent className="grid sm:grid-cols-2 gap-3 text-sm">
                  {summary.project.shareMaterialsWithOwner && (
                    <div className="rounded-lg bg-card border border-border p-3">
                      <div className="text-xs text-muted-foreground font-semibold">
                        Materials Spent (DR Verified)
                      </div>
                      <div className="text-lg font-extrabold tabular-nums">
                        {formatPeso(summary.ledgerTotals.materialActualCentavos ?? 0)}
                      </div>
                    </div>
                  )}
                  {summary.project.sharePayrollWithOwner && (
                    <div className="rounded-lg bg-card border border-border p-3">
                      <div className="text-xs text-muted-foreground font-semibold">
                        Weekly Sueldo & Vale Burn
                      </div>
                      <div className="text-lg font-extrabold tabular-nums">
                        {formatPeso(summary.ledgerTotals.laborActualCentavos ?? 0)}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Progress Billings Action Area */}
            <Card>
              <CardHeader>
                <CardTitle>Progress Billings & Payment Proofs</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {(billingData?.billings ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">No progress billings issued yet.</p>
                ) : (
                  billingData.billings.map((b: any) => (
                    <div
                      key={b.id}
                      className="rounded-xl border border-border p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">
                            Progress Billing #{b.billing_number}
                          </span>
                          <Badge
                            variant={
                              b.status === 'paid'
                                ? 'success'
                                : b.status === 'approved'
                                  ? 'info'
                                  : 'warning'
                            }
                          >
                            {b.status.toUpperCase()}
                          </Badge>
                        </div>
                        <div className="text-xs text-muted-foreground tabular-nums">
                          Accomplishment: {formatBpsPercent(b.accomplished_bps_snapshot)} • DP
                          Recoupment: -{formatPeso(b.dp_recoupment_centavos)} • Retention: -
                          {formatPeso(b.retention_centavos)}
                        </div>
                        <div className="text-base font-extrabold tabular-nums text-primary">
                          Net Collectible: {formatPeso(b.net_collectible_centavos)}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {b.status === 'issued' && (
                          <Button variant="success" size="sm" onClick={() => approveBilling(b.id)}>
                            <CheckCircle2 className="h-4 w-4" /> Approve Billing
                          </Button>
                        )}
                        {(b.status === 'issued' || b.status === 'approved') && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setProofBilling(b);
                              setAmountPesos(String(Math.round(b.net_collectible_centavos / 100)));
                            }}
                          >
                            <Upload className="h-4 w-4" /> Upload Bank / GCash Proof
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            {/* Milestones & Dated Site Photo Timeline */}
            <div className="grid lg:grid-cols-2 gap-4">
              <Card>
                <CardHeader>
                  <CardTitle>Stage Progress</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3.5">
                  {(milestonesData?.milestones ?? []).map((m: any) => (
                    <div key={m.id} className="space-y-1">
                      <div className="flex justify-between text-xs sm:text-sm">
                        <span className="font-semibold">
                          {m.sort_order}. {m.name} ({formatBpsPercent(m.weight_bps)})
                        </span>
                        <span className="font-bold tabular-nums">
                          {formatBpsPercent(m.accomplished_bps)}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-stone-200 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            m.accomplished_bps >= 10000 ? 'bg-emerald-600' : 'bg-primary'
                          }`}
                          style={{ width: `${m.accomplished_bps / 100}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Dated Site Photo Timeline</CardTitle>
                </CardHeader>
                <CardContent>
                  {(milestonesData?.sitePhotos ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No site photos uploaded yet.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      {milestonesData.sitePhotos.map((p: any) => (
                        <div
                          key={p.id}
                          className="rounded-xl border border-border overflow-hidden bg-muted/30"
                        >
                          <img
                            src={
                              p.r2_key?.startsWith('data:')
                                ? p.r2_key
                                : `/api/uploads/${projectId}/${encodeURIComponent(p.r2_key)}`
                            }
                            alt={p.caption}
                            className="h-32 w-full object-cover"
                            loading="lazy"
                          />
                          <div className="p-2 text-xs">
                            <div className="font-semibold truncate">{p.caption || 'Site Photo'}</div>
                            <div className="text-muted-foreground">
                              {new Date(p.taken_at).toLocaleDateString('en-PH')}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </main>

      {/* Payment Proof Modal */}
      <Dialog open={Boolean(proofBilling)} onOpenChange={(o) => !o && setProofBilling(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Upload Payment Proof — Billing #{proofBilling?.billing_number}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as any)}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="bank_transfer">Bank Transfer (InstaPay / PESONet)</option>
              <option value="gcash">GCash / Maya</option>
              <option value="check">Check Deposit</option>
            </select>
            <Input
              placeholder="Reference Number"
              value={refNo}
              onChange={(e) => setRefNo(e.target.value)}
            />
            <Input
              type="number"
              placeholder="Amount Paid (₱)"
              value={amountPesos}
              onChange={(e) => setAmountPesos(e.target.value)}
            />
            <Input
              type="file"
              accept="image/*"
              onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
            />
            <Button className="w-full" disabled={submitting} onClick={submitPaymentProof}>
              {submitting ? 'Uploading Proof…' : 'Submit Payment Proof'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
