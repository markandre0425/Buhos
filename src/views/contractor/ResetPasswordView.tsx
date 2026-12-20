import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, KeyRound, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export function ResetPasswordView() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') || '';
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
      });
      setCompleted(true);
      toast.success('Password updated! Signing you in…');
      setTimeout(() => navigate('/', { replace: true }), 1200);
    } catch (err: any) {
      toast.error(err?.message || 'Reset link is invalid or expired.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!token) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-background">
        <Card className="w-full max-w-md text-center">
          <CardHeader className="items-center">
            <XCircle className="mb-2 h-8 w-8 text-destructive" />
            <CardTitle className="text-xl">Invalid reset link</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              This password reset link is missing a token or has expired.
            </p>
            <Button asChild className="w-full h-11">
              <Link to="/">Back to Sign In</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Card className="w-full max-w-md">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            {completed ? (
              <CheckCircle2 className="h-6 w-6 text-emerald-600" />
            ) : (
              <KeyRound className="h-6 w-6" />
            )}
          </div>
          <CardTitle className="text-xl">
            {completed ? 'Password updated' : 'Set a new password'}
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {completed
              ? 'Opening your Buhos workspace…'
              : 'Choose a new password (at least 8 characters).'}
          </p>
        </CardHeader>
        {!completed && (
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-3">
              <Input
                type="password"
                placeholder="New password (min 8 chars)"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                required
                minLength={8}
              />
              <Input
                type="password"
                placeholder="Confirm new password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
                minLength={8}
              />
              <Button type="submit" className="w-full h-11" disabled={submitting}>
                {submitting ? 'Updating…' : 'Update Password'}
              </Button>
            </form>
            <div className="mt-4 text-center text-xs text-muted-foreground">
              <Link to="/" className="font-bold text-primary underline">
                Back to Sign In
              </Link>
            </div>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
