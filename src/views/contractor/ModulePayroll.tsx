import { useState } from 'react';
import { Printer, UserPlus, CheckCircle2, Banknote } from 'lucide-react';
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

interface ModulePayrollProps {
  projectId: string;
  project: any;
  milestones: any[];
  data: any;
  onRefresh: () => void;
}

export function ModulePayroll({
  projectId,
  project,
  milestones,
  data,
  onRefresh,
}: ModulePayrollProps) {
  const [showWorker, setShowWorker] = useState(false);
  const [wName, setWName] = useState('');
  const [wTrade, setWTrade] = useState('Mason');
  const [wRate, setWRate] = useState('850');

  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  const [startDate, setStartDate] = useState(weekAgo);
  const [endDate, setEndDate] = useState(today);
  const [sundayMult, setSundayMult] = useState(
    String(project?.sundayMultiplierBps ?? 10000)
  );
  const [finalizing, setFinalizing] = useState(false);

  async function addWorker(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch(`/api/payroll/${projectId}/workers`, {
        method: 'POST',
        body: JSON.stringify({
          name: wName,
          trade: wTrade,
          dailyRateCentavos: pesosToCentavos(Number(wRate)),
        }),
      });
      toast.success('Worker added to crew');
      setShowWorker(false);
      setWName('');
      onRefresh();
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  async function quickLogDay(workerId: string, status: 'full' | 'half' | 'ot') {
    const activeStage =
      milestones.find((m) => m.status === 'active')?.id || milestones[0]?.id;
    try {
      await apiFetch(`/api/payroll/${projectId}/attendance`, {
        method: 'POST',
        body: JSON.stringify({
          workerId,
          milestoneId: activeStage,
          workDate: today,
          status,
          otHours: status === 'ot' ? 2 : 0,
        }),
      });
      toast.success(`Logged ${status.toUpperCase()} for today`);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message);
    }
  }

  async function finalizePayroll() {
    setFinalizing(true);
    try {
      await apiFetch(`/api/payroll/${projectId}/finalize`, {
        method: 'POST',
        body: JSON.stringify({
          startDate,
          endDate,
          sundayMultiplierBps: Number(sundayMult),
        }),
      });
      toast.success('Payroll finalized & posted to Stage Labor Burn!');
      onRefresh();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setFinalizing(false);
    }
  }

  const draft = data?.draftPayroll;
  const atm = draft?.atmBreakdown ?? {
    b1000: 0,
    b500: 0,
    b100: 0,
    b50: 0,
    b20: 0,
    coinsPesos: 0,
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h2 className="text-base font-bold">Weekly Sueldo, Attendance & Vale (Mon–Sat / Mon–Sun)</h2>
          <p className="text-xs text-muted-foreground">
            Open logs roll cleanly into this payout. Any Sunday work logged after Saturday cutoff rolls into next week.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print Sign-Off Sheet
          </Button>
          <Button size="sm" onClick={() => setShowWorker(true)}>
            <UserPlus className="h-4 w-4" /> Add Worker
          </Button>
        </div>
      </div>

      {/* Print-only Header */}
      <div className="hidden print-only mb-4">
        <h1 className="text-xl font-bold">{project?.name} — Weekly Sueldo Sign-Off Sheet</h1>
        <p className="text-xs">
          Period: {startDate} to {endDate} • Total Net Payout: {formatPeso(draft?.totalNetCentavos ?? 0)}
        </p>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Open Crew Payout Sheet</CardTitle>
            <Badge variant="default" className="tabular-nums">
              Net: {formatPeso(draft?.totalNetCentavos ?? 0)}
            </Badge>
          </CardHeader>
          <CardContent className="p-0">
            {(draft?.items ?? []).length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                Add your crew members (Mason, Karpintero, Steelman, Helper) to start tracking attendance & vale.
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Worker / Trade</TableHead>
                    <TableHead>Rate</TableHead>
                    <TableHead>Days (Reg / Sun / OT)</TableHead>
                    <TableHead>Gross</TableHead>
                    <TableHead>Vale</TableHead>
                    <TableHead>Net Payout</TableHead>
                    <TableHead className="no-print">Quick Log Today</TableHead>
                    <TableHead className="hidden print-only">Signature</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {draft.items.map((w: any) => (
                    <TableRow key={w.workerId}>
                      <TableCell>
                        <div className="font-bold">{w.workerName}</div>
                        <div className="text-xs text-muted-foreground">{w.trade}</div>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {formatPeso(w.dailyRateCentavos)}
                      </TableCell>
                      <TableCell className="tabular-nums text-xs">
                        {w.regularDays}d
                        {w.sundayDays > 0 ? ` + ${w.sundayDays}d Sun` : ''}
                        {w.otHours > 0 ? ` + ${w.otHours}h OT` : ''}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {formatPeso(w.grossCentavos)}
                      </TableCell>
                      <TableCell className="tabular-nums text-red-700">
                        -{formatPeso(w.valeDeductedCentavos)}
                        {w.valeCarryoverCentavos > 0 && (
                          <div className="text-[10px] text-amber-700">
                            Carry: {formatPeso(w.valeCarryoverCentavos)}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="font-extrabold tabular-nums">
                        {formatPeso(w.netCentavos)}
                      </TableCell>
                      <TableCell className="no-print">
                        <div className="flex gap-1">
                          <Button size="sm" variant="outline" onClick={() => quickLogDay(w.workerId, 'full')}>
                            Full
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => quickLogDay(w.workerId, 'half')}>
                            Half
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell className="hidden print-only w-32 border-b border-black" />
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card className="no-print">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-1.5">
              <Banknote className="h-4 w-4 text-primary" /> ATM Cash Denominations
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Computed per worker envelope so every payout has exact bills:
            </p>
            <div className="grid grid-cols-2 gap-2">
              {[
                ['₱1,000', atm.b1000],
                ['₱500', atm.b500],
                ['₱100', atm.b100],
                ['₱50', atm.b50],
                ['₱20', atm.b20],
                ['Coins', `₱${atm.coinsPesos}`],
              ].map(([label, cnt]) => (
                <div
                  key={String(label)}
                  className="flex items-center justify-between rounded-lg border border-border bg-muted/50 px-3 py-2"
                >
                  <span className="font-bold text-sm tabular-nums">{label}</span>
                  <span className="rounded-full bg-foreground text-background px-2.5 py-0.5 text-xs font-bold tabular-nums">
                    {typeof cnt === 'number' ? `${cnt} pcs` : cnt}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <div className="text-xs font-bold">Pay Period Cutoff (Mon–Sat / Mon–Sun)</div>
              <div className="grid grid-cols-2 gap-2">
                <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </div>
              <select
                value={sundayMult}
                onChange={(e) => setSundayMult(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-xs font-semibold"
              >
                <option value="10000">Sunday Rate: 1.0× (Standard Arawan)</option>
                <option value="13000">Sunday Rate: 1.3× (Rest-Day Premium)</option>
              </select>
              <Button
                variant="success"
                className="w-full"
                disabled={finalizing || (draft?.totalGrossCentavos ?? 0) <= 0}
                onClick={finalizePayroll}
              >
                <CheckCircle2 className="h-4 w-4" />
                {finalizing ? 'Posting Payroll…' : 'Finalize & Post to Stage Labor'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Add Worker Dialog */}
      <Dialog open={showWorker} onOpenChange={setShowWorker}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Crew Worker</DialogTitle>
          </DialogHeader>
          <form onSubmit={addWorker} className="space-y-3">
            <Input
              placeholder="Worker Name (e.g., Mang Jun)"
              value={wName}
              onChange={(e) => setWName(e.target.value)}
              required
            />
            <Input
              placeholder="Trade (Mason, Karpintero, Steelman, Electrician, Helper)"
              value={wTrade}
              onChange={(e) => setWTrade(e.target.value)}
              required
            />
            <Input
              type="number"
              placeholder="Daily Rate (₱)"
              value={wRate}
              onChange={(e) => setWRate(e.target.value)}
              required
            />
            <Button type="submit" className="w-full">Add Worker</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
