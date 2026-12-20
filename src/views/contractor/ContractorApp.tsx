import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  Copy,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Settings,
  Share2,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { formatBpsPercent, formatPeso, pesosToCentavos } from '@/domain/money';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DashboardSkeleton } from '@/components/Skeletons';
import { AuthScreen } from './AuthScreen';
import { ModuleCanvass } from './ModuleCanvass';
import { ModulePayroll } from './ModulePayroll';
import { ModuleMilestonesBilling } from './ModuleMilestonesBilling';

export function ContractorApp() {
  const [user, setUser] = useState<{ id: string; email: string; name: string } | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [projects, setProjects] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [loadingProject, setLoadingProject] = useState(false);

  const [summary, setSummary] = useState<any>(null);
  const [canvassData, setCanvassData] = useState<any>(null);
  const [payrollData, setPayrollData] = useState<any>(null);
  const [milestonesData, setMilestonesData] = useState<any>(null);
  const [billingData, setBillingData] = useState<any>(null);

  // New project dialog
  const [showNew, setShowNew] = useState(false);
  const [pName, setPName] = useState('');
  const [pLoc, setPLoc] = useState('');
  const [pMode, setPMode] = useState<'turnkey' | 'self_managed'>('turnkey');
  const [pContract, setPContract] = useState('6800000');
  const [pDpPaid, setPDpPaid] = useState('1360000');
  const [pForemanPin, setPForemanPin] = useState('');
  const [pOwnerPin, setPOwnerPin] = useState('');

  // Share links & settings dialog
  const [showShare, setShowShare] = useState(false);
  const [latestLinks, setLatestLinks] = useState<{ foreman?: string; owner?: string }>({});

  // Change password dialog
  const [showPasswordDialog, setShowPasswordDialog] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [confirmNextPassword, setConfirmNextPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const checkSession = useCallback(async () => {
    try {
      const res = await apiFetch('/api/auth/me');
      if (res.authenticated && res.role === 'manager') {
        setUser(res.user);
      }
    } catch {
      // not signed in
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const loadProjects = useCallback(async () => {
    const res = await apiFetch('/api/projects');
    setProjects(res.projects ?? []);
    if (res.projects?.length && !selectedId) {
      setSelectedId(res.projects[0].id);
    }
  }, [selectedId]);

  useEffect(() => {
    if (user) loadProjects();
  }, [user, loadProjects]);

  const loadProjectBundle = useCallback(async (pid: string) => {
    if (!pid) return;
    setLoadingProject(true);
    try {
      const [s, c, p, m, b] = await Promise.all([
        apiFetch(`/api/projects/${pid}/summary`),
        apiFetch(`/api/canvass/${pid}`),
        apiFetch(`/api/payroll/${pid}`),
        apiFetch(`/api/milestones/${pid}`),
        apiFetch(`/api/billing/${pid}`),
      ]);
      setSummary(s);
      setCanvassData(c);
      setPayrollData(p);
      setMilestonesData(m);
      setBillingData(b);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load project');
    } finally {
      setLoadingProject(false);
    }
  }, []);

  useEffect(() => {
    if (selectedId) loadProjectBundle(selectedId);
  }, [selectedId, loadProjectBundle]);

  async function createProject(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: pName,
          location: pLoc,
          buildMode: pMode,
          contractAmountCentavos: pesosToCentavos(Number(pContract) || 0),
          downpaymentPaidCentavos: pesosToCentavos(Number(pDpPaid) || 0),
          foremanPin: pForemanPin || undefined,
          ownerPin: pOwnerPin || undefined,
        }),
      });
      const origin = window.location.origin;
      setLatestLinks({
        foreman: `${origin}/f/${res.foremanToken}`,
        owner: `${origin}/o/${res.ownerToken}`,
      });
      setShowNew(false);
      setShowShare(true);
      setPName('');
      setPLoc('');
      await loadProjects();
      setSelectedId(res.projectId);
      toast.success('Project created with 6 default PH stages & share links!');
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  async function toggleBuildMode(isSelfManaged: boolean) {
    if (!selectedId) return;
    await apiFetch(`/api/projects/${selectedId}/settings`, {
      method: 'PATCH',
      body: JSON.stringify({
        buildMode: isSelfManaged ? 'self_managed' : 'turnkey',
      }),
    });
    toast.success(
      isSelfManaged
        ? 'Switched to Self-Managed — Modules 1 & 2 shared with Homeowner'
        : 'Switched to Turnkey — Modules 1 & 2 private to Contractor'
    );
    await loadProjectBundle(selectedId);
  }

  async function rotateLink(role: 'foreman' | 'owner') {
    if (!selectedId) return;
    const res = await apiFetch(`/api/projects/${selectedId}/rotate-link`, {
      method: 'POST',
      body: JSON.stringify({ role }),
    });
    const url = `${window.location.origin}/${role === 'foreman' ? 'f' : 'o'}/${res.token}`;
    setLatestLinks((prev) => ({ ...prev, [role]: url }));
    await navigator.clipboard?.writeText(url);
    toast.success(`New ${role} link generated & copied! Old link is now revoked.`);
  }

  async function handleChangePassword(event: React.FormEvent) {
    event.preventDefault();
    if (nextPassword !== confirmNextPassword) {
      toast.error('New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newPassword: nextPassword,
        }),
      });
      toast.success('Password updated!');
      setShowPasswordDialog(false);
      setCurrentPassword('');
      setNextPassword('');
      setConfirmNextPassword('');
    } catch (err: any) {
      toast.error(err?.message || 'Could not update password.');
    } finally {
      setSavingPassword(false);
    }
  }

  async function logout() {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setProjects([]);
    setSelectedId('');
  }

  if (!authChecked) {
    return (
      <div className="max-w-6xl mx-auto p-6">
        <DashboardSkeleton />
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onSuccess={(u) => setUser(u)} />;
  }

  const project = summary?.project;
  const isTurnkey = project?.buildMode === 'turnkey';

  return (
    <div className="min-h-screen bg-background pb-16">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[#14171c] text-white border-b border-stone-800 no-print">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <img src="/icon-192.webp" alt="Buhos" className="h-9 w-9 rounded-xl" />
            <div>
              <div className="font-extrabold text-sm leading-tight">Buhos</div>
              <div className="text-[11px] text-stone-400">
                {user.name} • PH Construction Ledger
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {projects.length > 0 && (
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="h-9 rounded-lg bg-stone-800 border border-stone-700 px-3 text-xs font-semibold text-white"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <Button size="sm" onClick={() => setShowNew(true)}>
              <Plus className="h-4 w-4" /> New Build
            </Button>
            {project && (
              <Button size="sm" variant="secondary" onClick={() => setShowShare(true)}>
                <Share2 className="h-4 w-4" /> Links & Privacy
              </Button>
            )}
            <Button
              size="icon"
              variant="ghost"
              title="Change Password"
              aria-label="Change Password"
              className="text-stone-300 hover:text-white hover:bg-stone-800"
              onClick={() => setShowPasswordDialog(true)}
            >
              <KeyRound className="h-4 w-4" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              title="Sign Out"
              aria-label="Sign Out"
              className="text-stone-300 hover:text-white hover:bg-stone-800"
              onClick={logout}
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 space-y-5">
        {projects.length === 0 ? (
          <Card className="max-w-lg mx-auto mt-10">
            <CardContent className="p-8 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-primary">
                <Building2 className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold">Start Your First Residential Build</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Connect your Hardware Canvass, Weekly Sueldo & Vale, and PH Progress Billing into one live peso ledger.
                </p>
              </div>
              <Button onClick={() => setShowNew(true)}>
                <Plus className="h-4 w-4" /> Create First Project
              </Button>
            </CardContent>
          </Card>
        ) : loadingProject || !project ? (
          <DashboardSkeleton />
        ) : (
          <>
            {/* KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 no-print">
              <Card>
                <CardContent className="p-4">
                  <div className="text-[11px] font-bold uppercase text-muted-foreground">
                    Contract + Approved COs
                  </div>
                  <div className="text-2xl font-extrabold tabular-nums mt-1">
                    {formatPeso(
                      (billingData?.contractSummary?.baseContractCentavos ?? 0) +
                        (billingData?.contractSummary?.approvedChangeOrdersCentavos ?? 0)
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {isTurnkey ? 'Turnkey / Fixed-Contract' : 'Self-Managed / Arawan'}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-[11px] font-bold uppercase text-muted-foreground">
                    Materials Spent (DR Verified)
                  </div>
                  <div className="text-2xl font-extrabold tabular-nums mt-1">
                    {formatPeso(summary?.ledgerTotals?.materialActualCentavos ?? 0)}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    Auto-posted from Delivery Receipts
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-[11px] font-bold uppercase text-muted-foreground">
                    Labor Burn (Sueldo + Vale)
                  </div>
                  <div className="text-2xl font-extrabold tabular-nums mt-1">
                    {formatPeso(summary?.ledgerTotals?.laborActualCentavos ?? 0)}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1 tabular-nums">
                    Open payroll net: <strong>{formatPeso(payrollData?.draftPayroll?.totalNetCentavos ?? 0)}</strong>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-[11px] font-bold uppercase text-muted-foreground">
                    Physical Accomplishment
                  </div>
                  <div className="text-2xl font-extrabold tabular-nums mt-1 text-primary">
                    {formatBpsPercent(billingData?.preview?.overallAccomplishedBps ?? 0)}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1 tabular-nums">
                    Retention held: {formatPeso(billingData?.contractSummary?.cumulativeRetentionHeldCentavos ?? 0)}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* 3 Connected Modules */}
            <Tabs defaultValue="m1">
              <TabsList className="w-full justify-start overflow-x-auto no-print">
                <TabsTrigger value="m1">
                  1. Hardware Canvass & BOM
                  <Badge variant="outline" className="ml-1 text-[10px]">
                    {isTurnkey ? 'Private' : 'Shared'}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="m2">
                  2. Weekly Sueldo & Vale
                  <Badge variant="outline" className="ml-1 text-[10px]">
                    {isTurnkey ? 'Private' : 'Shared'}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="m3">
                  3. Milestones & Billing
                  <Badge variant="success" className="ml-1 text-[10px]">
                    Shared
                  </Badge>
                </TabsTrigger>
              </TabsList>

              <TabsContent value="m1">
                <ModuleCanvass
                  projectId={selectedId}
                  milestones={milestonesData?.milestones ?? []}
                  data={canvassData}
                  onRefresh={() => loadProjectBundle(selectedId)}
                />
              </TabsContent>

              <TabsContent value="m2">
                <ModulePayroll
                  projectId={selectedId}
                  project={project}
                  milestones={milestonesData?.milestones ?? []}
                  data={payrollData}
                  onRefresh={() => loadProjectBundle(selectedId)}
                />
              </TabsContent>

              <TabsContent value="m3">
                <ModuleMilestonesBilling
                  projectId={selectedId}
                  project={project}
                  milestonesData={milestonesData}
                  billingData={billingData}
                  onRefresh={() => loadProjectBundle(selectedId)}
                />
              </TabsContent>
            </Tabs>
          </>
        )}
      </main>

      {/* New Project Dialog */}
      <Dialog open={showNew} onOpenChange={setShowNew}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Residential Build Project</DialogTitle>
          </DialogHeader>
          <form onSubmit={createProject} className="space-y-3">
            <Input
              placeholder="Project Name (e.g., 3-Storey Residence — Irisan)"
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              required
            />
            <Input
              placeholder="Location (e.g., Baguio City)"
              value={pLoc}
              onChange={(e) => setPLoc(e.target.value)}
            />
            <select
              value={pMode}
              onChange={(e) => setPMode(e.target.value as any)}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="turnkey">Turnkey / Fixed-Contract (Modules 1 & 2 Private)</option>
              <option value="self_managed">Self-Managed / Arawan (All 3 Modules Shared)</option>
            </select>
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="number"
                placeholder="Contract Amount (₱)"
                value={pContract}
                onChange={(e) => setPContract(e.target.value)}
              />
              <Input
                type="number"
                placeholder="Downpayment Paid (₱)"
                value={pDpPaid}
                onChange={(e) => setPDpPaid(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input
                maxLength={4}
                placeholder="Foreman 4-digit PIN (opt)"
                value={pForemanPin}
                onChange={(e) => setPForemanPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              />
              <Input
                maxLength={4}
                placeholder="Owner 4-digit PIN (opt)"
                value={pOwnerPin}
                onChange={(e) => setPOwnerPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              />
            </div>
            <Button type="submit" className="w-full">Create Project & Generate Links</Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Share Links & Turnkey Privacy Dialog */}
      <Dialog open={showShare} onOpenChange={setShowShare}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Settings className="h-4 w-4" /> Role Links & Turnkey Privacy
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between rounded-xl border border-border p-3.5">
              <div>
                <div className="font-bold">Self-Managed / Arawan Mode</div>
                <div className="text-xs text-muted-foreground">
                  Off = Turnkey (Modules 1 & 2 hidden from Homeowner)
                </div>
              </div>
              <Switch
                checked={project?.buildMode === 'self_managed'}
                onCheckedChange={toggleBuildMode}
              />
            </div>

            <div className="space-y-2.5">
              <div className="rounded-xl border border-border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold flex items-center gap-1.5">
                    <KeyRound className="h-4 w-4 text-primary" /> Foreman Site Link
                  </span>
                  <Button size="sm" variant="outline" onClick={() => rotateLink('foreman')}>
                    <RefreshCw className="h-3.5 w-3.5" /> Generate / Rotate
                  </Button>
                </div>
                {latestLinks.foreman ? (
                  <div className="flex items-center gap-2">
                    <Input readOnly value={latestLinks.foreman} className="text-xs h-8" />
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => {
                        navigator.clipboard?.writeText(latestLinks.foreman!);
                        toast.success('Copied Foreman Link');
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Tokens are hashed for security. Click <em>Generate / Rotate</em> to issue a fresh link (revokes the previous one).
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold flex items-center gap-1.5">
                    <Lock className="h-4 w-4 text-emerald-700" /> Homeowner Portal Link
                  </span>
                  <Button size="sm" variant="outline" onClick={() => rotateLink('owner')}>
                    <RefreshCw className="h-3.5 w-3.5" /> Generate / Rotate
                  </Button>
                </div>
                {latestLinks.owner ? (
                  <div className="flex items-center gap-2">
                    <Input readOnly value={latestLinks.owner} className="text-xs h-8" />
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => {
                        navigator.clipboard?.writeText(latestLinks.owner!);
                        toast.success('Copied Homeowner Portal Link');
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Zero-download shareable link for Homeowner accomplishment tracking & billing approval.
                  </p>
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Change Password Dialog */}
      <Dialog open={showPasswordDialog} onOpenChange={setShowPasswordDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4" /> Change Password
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <Input
              type="password"
              placeholder="Current password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
            />
            <Input
              type="password"
              placeholder="New password (min 8 chars)"
              value={nextPassword}
              onChange={(event) => setNextPassword(event.target.value)}
              required
              minLength={8}
            />
            <Input
              type="password"
              placeholder="Confirm new password"
              value={confirmNextPassword}
              onChange={(event) => setConfirmNextPassword(event.target.value)}
              required
              minLength={8}
            />
            <Button type="submit" className="w-full" disabled={savingPassword}>
              {savingPassword ? 'Updating…' : 'Update Password'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
