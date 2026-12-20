import { useState } from 'react';
import { toast } from 'sonner';
import { KeyRound, MailCheck, Play } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { isDemoEnabled, setDemoRole } from '@/demo/demoApi';

interface AuthScreenProps {
  onSuccess: (user: { id: string; email: string; name: string }) => void;
}

export function AuthScreen({ onSuccess }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [devVerifyUrl, setDevVerifyUrl] = useState<string | null>(null);
  const [resetSentEmail, setResetSentEmail] = useState<string | null>(null);
  const [devResetUrl, setDevResetUrl] = useState<string | null>(null);
  const [unverifiedLoginEmail, setUnverifiedLoginEmail] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setUnverifiedLoginEmail(null);
    try {
      if (mode === 'forgot') {
        const response = await apiFetch('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setResetSentEmail(email.trim().toLowerCase());
        setDevResetUrl(response.devResetUrl || null);
        toast.success('If that account exists, a password reset link was sent.');
        return;
      }

      const path = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body = mode === 'login' ? { email, password } : { name, email, password };
      const response = await apiFetch(path, {
        method: 'POST',
        body: JSON.stringify(body),
      });

      if (response.requiresVerification) {
        setPendingEmail(response.email || email);
        setDevVerifyUrl(response.devVerifyUrl || null);
        toast.success('Verification email sent! Check your inbox.');
        return;
      }

      toast.success(mode === 'login' ? 'Signed in!' : 'Workspace created!');
      onSuccess(response.user);
    } catch (err: any) {
      if (err instanceof ApiError && err.data?.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedLoginEmail(err.data.email || email);
      }
      toast.error(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleResend(targetEmail: string) {
    setResending(true);
    try {
      const response = await apiFetch('/api/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email: targetEmail }),
      });
      if (response.devVerifyUrl) {
        setDevVerifyUrl(response.devVerifyUrl);
      }
      toast.success('Verification link sent! Check your inbox.');
    } catch (err: any) {
      toast.error(err.message || 'Could not resend verification email.');
    } finally {
      setResending(false);
    }
  }

  if (resetSentEmail) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-background">
        <Card className="w-full max-w-md text-center">
          <CardHeader className="items-center">
            <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <KeyRound className="h-6 w-6" />
            </div>
            <CardTitle className="text-xl">Check your email</CardTitle>
            <p className="text-xs text-muted-foreground">
              If an account exists for{' '}
              <span className="font-semibold text-foreground">{resetSentEmail}</span>, we
              sent a password reset link (valid for 1 hour).
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            {devResetUrl && (
              <Button asChild className="w-full h-11">
                <a href={devResetUrl}>Open Local Reset Link</a>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="w-full h-11"
              onClick={() => {
                setResetSentEmail(null);
                setDevResetUrl(null);
                setMode('login');
              }}
            >
              Back to Sign In
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (pendingEmail) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-background">
        <Card className="w-full max-w-md text-center">
          <CardHeader className="items-center">
            <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <MailCheck className="h-6 w-6" />
            </div>
            <CardTitle className="text-xl">Check your email</CardTitle>
            <p className="text-xs text-muted-foreground">
              We sent a verification link to{' '}
              <span className="font-semibold text-foreground">{pendingEmail}</span>. Click
              the link in that email to activate your workspace.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            {devVerifyUrl && (
              <Button asChild className="w-full h-11">
                <a href={devVerifyUrl}>Open Local Verification Link</a>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="w-full h-11"
              disabled={resending}
              onClick={() => handleResend(pendingEmail)}
            >
              {resending ? 'Sending…' : 'Resend Verification Email'}
            </Button>
            <button
              type="button"
              className="text-xs font-semibold text-primary underline cursor-pointer"
              onClick={() => {
                setPendingEmail(null);
                setDevVerifyUrl(null);
                setMode('login');
              }}
            >
              Back to Sign In
            </button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Card className="w-full max-w-md">
        <CardHeader className="items-center text-center">
          <img
            src="/icon-192.webp"
            alt="Buhos"
            className="mb-2 h-12 w-12 rounded-2xl shadow-sm"
          />
          <CardTitle className="text-xl">
            {mode === 'forgot' ? 'Reset Password' : 'Buhos'}
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {mode === 'forgot'
              ? 'Enter your account email and we will send a password reset link.'
              : 'Philippine Residential Construction Ops — Canvass, Sueldo & Billing Ledger'}
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'register' && (
              <Input
                placeholder="Your Name (e.g., Engr. Mark / Contractor)"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            )}
            <Input
              type="email"
              placeholder="Email address"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
            {mode !== 'forgot' && (
              <Input
                type="password"
                placeholder="Password (min 8 chars)"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={8}
              />
            )}
            {mode === 'login' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  className="text-xs font-semibold text-primary underline cursor-pointer"
                  onClick={() => {
                    setUnverifiedLoginEmail(null);
                    setMode('forgot');
                  }}
                >
                  Forgot password?
                </button>
              </div>
            )}
            <Button type="submit" className="w-full h-11" disabled={loading}>
              {loading
                ? 'Please wait…'
                : mode === 'forgot'
                  ? 'Send Reset Link'
                  : mode === 'login'
                    ? 'Sign In to Workspace'
                    : 'Create Contractor / Owner Workspace'}
            </Button>
          </form>

          {unverifiedLoginEmail && (
            <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50/70 p-3 text-center text-xs text-amber-950">
              <p className="mb-2">Your email isn&apos;t verified yet.</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={resending}
                onClick={() => handleResend(unverifiedLoginEmail)}
              >
                {resending ? 'Sending…' : 'Resend Verification Email'}
              </Button>
            </div>
          )}

          {mode !== 'forgot' && isDemoEnabled() && (
            <div className="mt-3">
              <Button
                type="button"
                variant="outline"
                className="w-full h-11 gap-2 border-amber-300 bg-amber-50/60 text-amber-950 hover:bg-amber-100/80"
                onClick={() => {
                  setDemoRole('contractor');
                  onSuccess({
                    id: 'demo-manager',
                    email: 'engr.mark@buhos.ph',
                    name: 'Engr. Mark (Demo)',
                  });
                }}
              >
                <Play className="h-4 w-4 fill-amber-600 text-amber-600" />
                Try Live Demo (3-Storey Baguio Build)
              </Button>
            </div>
          )}

          <div className="mt-4 text-center text-xs text-muted-foreground">
            {mode === 'login' ? (
              <>
                New here?{' '}
                <button
                  type="button"
                  className="font-bold text-primary underline cursor-pointer"
                  onClick={() => {
                    setUnverifiedLoginEmail(null);
                    setMode('register');
                  }}
                >
                  Create workspace
                </button>
              </>
            ) : (
              <>
                Remembered your password?{' '}
                <button
                  type="button"
                  className="font-bold text-primary underline cursor-pointer"
                  onClick={() => setMode('login')}
                >
                  Sign in
                </button>
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
