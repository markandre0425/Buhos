import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

type VerifyStatus = 'verifying' | 'verified' | 'error';

export function VerifyEmailView() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') || '';
  const [status, setStatus] = useState<VerifyStatus>(token ? 'verifying' : 'error');
  const [errorMessage, setErrorMessage] = useState(
    token ? '' : 'Missing verification token.'
  );

  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    async function verify() {
      try {
        await apiFetch('/api/auth/verify-email', {
          method: 'POST',
          body: JSON.stringify({ token }),
        });
        if (cancelled) return;
        setStatus('verified');
        toast.success('Email verified! Welcome to Buhos.');
        setTimeout(() => {
          if (!cancelled) navigate('/', { replace: true });
        }, 1200);
      } catch (err: any) {
        if (cancelled) return;
        setStatus('error');
        setErrorMessage(err?.message || 'Verification link is invalid or expired.');
      }
    }

    verify();
    return () => {
      cancelled = true;
    };
  }, [token, navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Card className="w-full max-w-md text-center">
        <CardHeader className="items-center">
          <img
            src="/icon-192.webp"
            alt="Buhos"
            className="mb-2 h-12 w-12 rounded-2xl shadow-sm"
          />
          <CardTitle className="text-xl">
            {status === 'verifying' && 'Verifying your email…'}
            {status === 'verified' && 'Email verified'}
            {status === 'error' && 'Verification failed'}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {status === 'verifying' && (
            <div className="flex flex-col items-center gap-2 py-2 text-sm text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              <span>Confirming your account link…</span>
            </div>
          )}

          {status === 'verified' && (
            <div className="flex flex-col items-center gap-2 py-2 text-sm text-muted-foreground">
              <CheckCircle2 className="h-8 w-8 text-emerald-600" />
              <span>Your account is active. Opening your workspace…</span>
            </div>
          )}

          {status === 'error' && (
            <div className="flex flex-col items-center gap-3 py-2 text-sm text-muted-foreground">
              <XCircle className="h-8 w-8 text-destructive" />
              <p>{errorMessage}</p>
              <Button asChild className="w-full h-11">
                <Link to="/">Back to Sign In</Link>
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
