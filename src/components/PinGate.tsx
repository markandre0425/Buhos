import { useEffect, useState } from 'react';
import { Lock, AlertTriangle, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface PinGateProps {
  roleLabel: string;
  projectName?: string;
  errorMessage?: string | null;
  attemptsRemaining?: number | null;
  lockedUntil?: string | null;
  submitting?: boolean;
  onSubmitPin: (pin: string) => void;
}

export function PinGate({
  roleLabel,
  projectName,
  errorMessage,
  attemptsRemaining,
  lockedUntil,
  submitting,
  onSubmitPin,
}: PinGateProps) {
  const [pin, setPin] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (!lockedUntil) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(
        0,
        Math.ceil((new Date(lockedUntil).getTime() - Date.now()) / 1000)
      );
      setSecondsLeft(diff);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [lockedUntil]);

  const isLocked = secondsLeft > 0;
  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center items-center">
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-primary">
            <Lock className="h-5 w-5" />
          </div>
          <CardTitle>{roleLabel} Access</CardTitle>
          {projectName && (
            <p className="text-xs text-muted-foreground">{projectName}</p>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {isLocked ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-center text-red-800 space-y-1">
              <div className="flex items-center justify-center gap-1.5 font-bold text-sm">
                <Clock className="h-4 w-4" /> Locked for {mins}:{secs}
              </div>
              <p className="text-xs">
                Too many failed PIN attempts. Wait for the countdown to finish before trying again.
              </p>
            </div>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (pin.length === 4) onSubmitPin(pin);
              }}
            >
              <Input
                type="password"
                inputMode="numeric"
                maxLength={4}
                pattern="\d{4}"
                placeholder="Enter 4-digit PIN"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="text-center text-xl tracking-[0.5em] font-bold h-12"
                autoFocus
              />

              {errorMessage && (
                <div
                  className={`flex items-start gap-2 rounded-lg p-2.5 text-xs font-medium ${
                    attemptsRemaining === 1
                      ? 'bg-amber-50 text-amber-900 border border-amber-200'
                      : 'bg-red-50 text-red-700 border border-red-200'
                  }`}
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <Button
                type="submit"
                className="w-full h-11"
                disabled={pin.length !== 4 || submitting}
              >
                {submitting ? 'Checking PIN…' : 'Unlock Site View'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
