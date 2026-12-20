import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import {
  Camera,
  CheckCircle2,
  ClipboardList,
  PackageCheck,
  RefreshCw,
  Wifi,
  WifiOff,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { ApiError, apiFetch } from '@/lib/api';
import { compressSitePhoto } from '@/offline/imageCompress';
import {
  enqueueForemanAction,
  flushForemanQueue,
  listQueuedActions,
  readForemanCache,
  saveForemanCache,
} from '@/offline/queue';
import { formatPeso, pesosToCentavos } from '@/domain/money';
import type { AttendanceStatus } from '@/domain/payrollMath';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer';
import { ForemanSkeleton } from '@/components/Skeletons';
import { PinGate } from '@/components/PinGate';

interface ForemanData {
  projectId: string;
  projectName: string;
  milestones: { id: string; name: string; status: string }[];
  workers: { id: string; name: string; trade: string }[];
  openAttendance: { worker_id: string; work_date: string; status: AttendanceStatus; ot_hours: number }[];
  openVales: { worker_id: string; amount_centavos: number }[];
  pendingDeliveries: {
    id: string;
    milestoneId: string;
    name: string;
    unit: string;
    quantity: number;
    supplierId: string | null;
    supplierName: string;
  }[];
}

export function ForemanView() {
  const { token = '' } = useParams();
  const [authState, setAuthState] = useState<'checking' | 'pin' | 'ready' | 'error'>('checking');
  const [pinError, setPinError] = useState<string | null>(null);
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const [projectName, setProjectName] = useState('');
  const [projectId, setProjectId] = useState('');

  const [data, setData] = useState<ForemanData | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [queueCount, setQueueCount] = useState(0);

  const [tab, setTab] = useState<'att' | 'dr' | 'photo'>('att');
  const [workDate, setWorkDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [activeMilestoneId, setActiveMilestoneId] = useState('');

  // Vale Drawer state
  const [valeWorker, setValeWorker] = useState<{ id: string; name: string } | null>(null);
  const [valePesos, setValePesos] = useState('500');
  const [valeNote, setValeNote] = useState('');

  // DR Drawer state
  const [drItem, setDrItem] = useState<ForemanData['pendingDeliveries'][0] | null>(null);
  const [drNumber, setDrNumber] = useState('');
  const [drQty, setDrQty] = useState('');
  const [drFile, setDrFile] = useState<File | null>(null);

  // Site Photo state
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const refreshQueueCount = useCallback(async (pid: string) => {
    const queued = await listQueuedActions(pid);
    setQueueCount(queued.length);
  }, []);

  const loadForemanData = useCallback(async (pid: string) => {
    // Render cached IndexedDB data immediately if available (no skeleton flicker on repeat opens)
    const cached = await readForemanCache<ForemanData>(pid);
    if (cached) {
      setData(cached);
      setActiveMilestoneId((prev) => prev || cached.milestones.find((m) => m.status === 'active')?.id || cached.milestones[0]?.id || '');
      setLoading(false);
    }

    try {
      const [summary, payroll, canvass] = await Promise.all([
        apiFetch(`/api/projects/${pid}/summary`),
        apiFetch(`/api/payroll/${pid}`),
        apiFetch(`/api/canvass/${pid}`),
      ]);
      const fresh: ForemanData = {
        projectId: pid,
        projectName: summary.project.name,
        milestones: summary.milestones,
        workers: payroll.workers,
        openAttendance: payroll.openAttendance,
        openVales: payroll.openVales,
        pendingDeliveries: canvass.pendingDeliveries ?? [],
      };
      setData(fresh);
      setActiveMilestoneId(
        (prev) =>
          prev ||
          fresh.milestones.find((m) => m.status === 'active')?.id ||
          fresh.milestones[0]?.id ||
          ''
      );
      await saveForemanCache(pid, fresh);
    } catch {
      if (!cached) toast.error('Offline — unable to load initial site data.');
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
          body: JSON.stringify({ role: 'foreman', token, pin }),
        });
        setProjectId(res.projectId);
        setProjectName(res.projectName);
        setAuthState('ready');
        await loadForemanData(res.projectId);
        await refreshQueueCount(res.projectId);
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
    [token, projectName, loadForemanData, refreshQueueCount]
  );

  useEffect(() => {
    authenticate();
  }, [token]);

  const handleSync = useCallback(async () => {
    if (!projectId) return;
    setSyncing(true);
    try {
      const res = await flushForemanQueue(projectId);
      setQueueCount(res.remaining);
      if (res.synced > 0) {
        toast.success(`Synced ${res.synced} queued field record${res.synced > 1 ? 's' : ''}`);
        await loadForemanData(projectId);
      }
    } finally {
      setSyncing(false);
    }
  }, [projectId, loadForemanData]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      handleSync();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [handleSync]);

  async function tapAttendance(workerId: string, status: AttendanceStatus) {
    if (!data || !activeMilestoneId) return;
    const otHours = status === 'ot' ? 2 : 0;

    // Optimistic UI update
    setData((prev) => {
      if (!prev) return prev;
      const filtered = prev.openAttendance.filter(
        (a) => !(a.worker_id === workerId && a.work_date === workDate)
      );
      return {
        ...prev,
        openAttendance: [
          ...filtered,
          { worker_id: workerId, work_date: workDate, status, ot_hours: otHours },
        ],
      };
    });

    await enqueueForemanAction({
      projectId,
      type: 'attendance',
      payload: { workerId, milestoneId: activeMilestoneId, workDate, status, otHours },
    });
    await refreshQueueCount(projectId);
    if (navigator.onLine) {
      await handleSync();
    } else {
      toast('Saved offline — will sync automatically when signal returns.');
    }
  }

  async function submitVale() {
    if (!valeWorker) return;
    const amountCentavos = pesosToCentavos(Number(valePesos));
    if (amountCentavos <= 0) {
      toast.error('Enter a valid peso amount');
      return;
    }

    setData((prev) =>
      prev
        ? {
            ...prev,
            openVales: [
              ...prev.openVales,
              { worker_id: valeWorker.id, amount_centavos: amountCentavos },
            ],
          }
        : prev
    );

    await enqueueForemanAction({
      projectId,
      type: 'vale',
      payload: {
        workerId: valeWorker.id,
        valeDate: workDate,
        amountCentavos,
        note: valeNote,
      },
    });
    setValeWorker(null);
    setValeNote('');
    await refreshQueueCount(projectId);
    if (navigator.onLine) {
      await handleSync();
      toast.success(`Recorded ${formatPeso(amountCentavos)} vale`);
    } else {
      toast('Vale saved offline — queued for sync');
    }
  }

  async function submitDr() {
    if (!drItem) return;
    const qtyReceived = Number(drQty);
    if (!qtyReceived || qtyReceived <= 0) {
      toast.error('Enter received quantity');
      return;
    }
    setSubmitting(true);
    try {
      let photoBlob: Blob | undefined;
      if (drFile) {
        const compressed = await compressSitePhoto(drFile);
        photoBlob = compressed.blob;
      }
      await enqueueForemanAction({
        projectId,
        type: 'dr_receive',
        payload: {
          bomItemId: drItem.id,
          supplierId: drItem.supplierId ?? undefined,
          drNumber,
          qtyReceived,
        },
        photoBlob,
        photoCategory: 'dr',
      });
      setDrItem(null);
      setDrNumber('');
      setDrQty('');
      setDrFile(null);
      await refreshQueueCount(projectId);
      if (navigator.onLine) {
        await handleSync();
        toast.success('Delivery Receipt posted to milestone spend!');
      } else {
        toast('DR photo compressed & queued for sync');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function submitSitePhoto() {
    if (!photoFile || !activeMilestoneId) {
      toast.error('Select a photo and stage first');
      return;
    }
    setSubmitting(true);
    try {
      const compressed = await compressSitePhoto(photoFile);
      await enqueueForemanAction({
        projectId,
        type: 'site_photo',
        payload: {
          milestoneId: activeMilestoneId,
          caption: photoCaption || 'Site progress update',
        },
        photoBlob: compressed.blob,
        photoCategory: 'site',
      });
      setPhotoCaption('');
      setPhotoFile(null);
      await refreshQueueCount(projectId);
      if (navigator.onLine) {
        await handleSync();
        toast.success(`Photo uploaded (${compressed.sizeKb}KB)`);
      } else {
        toast(`Photo compressed (${compressed.sizeKb}KB) & queued for sync`);
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (authState === 'pin') {
    return (
      <PinGate
        roleLabel="Foreman Site"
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
            <h2 className="font-bold text-base">Link Invalid or Rotated</h2>
            <p className="text-sm text-muted-foreground">
              Ask your Project Manager for the latest Foreman Site Link.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24 max-w-md mx-auto border-x border-border/60">
      {/* Top Field Bar */}
      <header className="sticky top-0 z-30 bg-[#14171c] text-white px-4 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider text-stone-400 font-semibold">
              Foreman Mode
            </div>
            <div className="font-bold text-sm truncate">{data?.projectName || projectName || 'Loading site…'}</div>
          </div>
          <button
            onClick={handleSync}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
              queueCount > 0 || !online
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
            }`}
          >
            {syncing ? (
              <RefreshCw className="h-3 w-3 animate-spin" />
            ) : online ? (
              <Wifi className="h-3 w-3" />
            ) : (
              <WifiOff className="h-3 w-3" />
            )}
            {queueCount > 0
              ? `${online ? 'Sync' : 'Offline'} • ${queueCount} Queued`
              : online
                ? 'Online • Synced'
                : 'Offline'}
          </button>
        </div>

        {/* Date & Active Stage bar */}
        <div className="grid grid-cols-2 gap-2">
          <input
            type="date"
            value={workDate}
            onChange={(e) => setWorkDate(e.target.value)}
            className="h-9 rounded-lg bg-white/10 border border-white/15 px-2.5 text-xs font-semibold text-white"
          />
          <select
            value={activeMilestoneId}
            onChange={(e) => setActiveMilestoneId(e.target.value)}
            className="h-9 rounded-lg bg-white/10 border border-white/15 px-2 text-xs font-semibold text-white truncate"
          >
            {(data?.milestones ?? []).map((m) => (
              <option key={m.id} value={m.id} className="text-black">
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </header>

      {loading ? (
        <ForemanSkeleton />
      ) : (
        <main className="p-3.5 space-y-3">
          {tab === 'att' && (
            <>
              {(data?.workers ?? []).length === 0 ? (
                <Card>
                  <CardContent className="p-6 text-center text-sm text-muted-foreground">
                    No active crew added yet. Ask your Contractor / PM to add workers.
                  </CardContent>
                </Card>
              ) : (
                data!.workers.map((w) => {
                  const todayLog = data!.openAttendance.find(
                    (a) => a.worker_id === w.id && a.work_date === workDate
                  );
                  const valeTotal = data!.openVales
                    .filter((v) => v.worker_id === w.id)
                    .reduce((s, v) => s + v.amount_centavos, 0);

                  return (
                    <Card key={w.id}>
                      <CardContent className="p-3.5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold text-sm">{w.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {w.trade} • Vale:{' '}
                              <span className="font-semibold text-red-700 tabular-nums">
                                {formatPeso(valeTotal)}
                              </span>
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setValeWorker({ id: w.id, name: w.name });
                              setValePesos('500');
                            }}
                          >
                            <Wallet className="h-3.5 w-3.5" /> +Vale
                          </Button>
                        </div>

                        <div className="grid grid-cols-4 gap-1.5">
                          {(
                            [
                              ['full', 'Full', 'bg-emerald-700 text-white border-emerald-700'],
                              ['half', 'Half', 'bg-amber-600 text-white border-amber-600'],
                              ['ot', '+OT', 'bg-sky-700 text-white border-sky-700'],
                              ['absent', 'Absent', 'bg-red-700 text-white border-red-700'],
                            ] as const
                          ).map(([st, label, activeCls]) => {
                            const selected = todayLog?.status === st;
                            return (
                              <button
                                key={st}
                                type="button"
                                onClick={() => tapAttendance(w.id, st)}
                                className={`h-11 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                                  selected
                                    ? activeCls
                                    : 'bg-muted/70 border-border text-foreground hover:bg-muted'
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })
              )}
            </>
          )}

          {tab === 'dr' && (
            <div className="space-y-3">
              {(data?.pendingDeliveries ?? []).length === 0 ? (
                <Card>
                  <CardContent className="p-6 text-center text-sm text-muted-foreground">
                    No pending PO deliveries right now.
                  </CardContent>
                </Card>
              ) : (
                data!.pendingDeliveries.map((item) => (
                  <Card key={item.id}>
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-sm">{item.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {item.quantity} {item.unit} • {item.supplierName}
                          </div>
                        </div>
                        <Badge variant="warning">Pending DR</Badge>
                      </div>
                      <Button
                        className="w-full h-11"
                        onClick={() => {
                          setDrItem(item);
                          setDrQty(String(item.quantity));
                        }}
                      >
                        <Camera className="h-4 w-4" /> Snap DR & Mark Received
                      </Button>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          )}

          {tab === 'photo' && (
            <Card>
              <CardContent className="p-4 space-y-3">
                <div className="font-bold text-sm">Snap Site Progress Photo</div>
                <p className="text-xs text-muted-foreground">
                  Auto-compresses to ~200KB for prepaid data and tags the selected stage above.
                </p>
                <Input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                />
                <Input
                  placeholder="Caption (e.g., 2F Slab rebar inspection)"
                  value={photoCaption}
                  onChange={(e) => setPhotoCaption(e.target.value)}
                />
                <Button
                  variant="success"
                  className="w-full h-11"
                  disabled={!photoFile || submitting}
                  onClick={submitSitePhoto}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {submitting ? 'Compressing & Saving…' : 'Save Progress Photo'}
                </Button>
              </CardContent>
            </Card>
          )}
        </main>
      )}

      {/* Bottom Mobile Navigation */}
      <nav className="fixed bottom-0 inset-x-0 max-w-md mx-auto bg-card border-t border-border grid grid-cols-3 z-30">
        {[
          ['att', 'Attendance', ClipboardList],
          ['dr', `Receive DR (${data?.pendingDeliveries.length ?? 0})`, PackageCheck],
          ['photo', 'Site Photos', Camera],
        ].map(([key, label, Icon]: any) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex flex-col items-center justify-center py-2.5 gap-1 text-[11px] font-bold cursor-pointer ${
              tab === key ? 'text-primary bg-accent/60' : 'text-muted-foreground'
            }`}
          >
            <Icon className="h-5 w-5" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* Vale Bottom Drawer */}
      <Drawer open={Boolean(valeWorker)} onOpenChange={(o) => !o && setValeWorker(null)}>
        <DrawerContent>
          <DrawerTitle>Record Mid-Week Vale — {valeWorker?.name}</DrawerTitle>
          <div className="space-y-3">
            <div className="flex gap-2">
              {['300', '500', '1000'].map((amt) => (
                <Button
                  key={amt}
                  type="button"
                  size="sm"
                  variant={valePesos === amt ? 'default' : 'outline'}
                  onClick={() => setValePesos(amt)}
                >
                  ₱{amt}
                </Button>
              ))}
            </div>
            <Input
              type="number"
              inputMode="numeric"
              placeholder="Amount in Pesos"
              value={valePesos}
              onChange={(e) => setValePesos(e.target.value)}
            />
            <Input
              placeholder="Note (optional, e.g., pang-grocery)"
              value={valeNote}
              onChange={(e) => setValeNote(e.target.value)}
            />
            <Button className="w-full h-11" onClick={submitVale}>
              Save Vale (Auto-Deducts on Payout)
            </Button>
          </div>
        </DrawerContent>
      </Drawer>

      {/* DR Receiving Bottom Drawer */}
      <Drawer open={Boolean(drItem)} onOpenChange={(o) => !o && setDrItem(null)}>
        <DrawerContent>
          <DrawerTitle>Receive Delivery — {drItem?.name}</DrawerTitle>
          <div className="space-y-3">
            <Input
              placeholder="DR / Receipt Number (e.g., DR-4025)"
              value={drNumber}
              onChange={(e) => setDrNumber(e.target.value)}
            />
            <Input
              type="number"
              step="any"
              placeholder={`Qty received (${drItem?.unit})`}
              value={drQty}
              onChange={(e) => setDrQty(e.target.value)}
            />
            <Input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => setDrFile(e.target.files?.[0] ?? null)}
            />
            <Button className="w-full h-11" disabled={submitting} onClick={submitDr}>
              {submitting ? 'Saving DR…' : 'Confirm Received on Site'}
            </Button>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
