import { useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

import { isDemoEnabled, setDemoRole } from '@/demo/demoApi';
import { Play } from 'lucide-react';

interface AuthScreenProps {
  onSuccess: (user: { id: string; email: string; name: string }) => void;
}

export function AuthScreen({ onSuccess }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const path = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body = mode === 'login' ? { email, password } : { name, email, password };
      const res = await apiFetch(path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      toast.success(mode === 'login' ? 'Signed in!' : 'Workspace created!');
      onSuccess(res.user);
    } catch (err: any) {
      toast.error(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Card className="w-full max-w-md">
        <CardHeader className="items-center text-center">
          <img src="/icon-192.webp" alt="Buhos" className="mb-2 h-12 w-12 rounded-2xl shadow-sm" />
          <CardTitle className="text-xl">Buhos</CardTitle>
          <p className="text-xs text-muted-foreground">
            Philippine Residential Construction Ops — Canvass, Sueldo & Billing Ledger
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'register' && (
              <Input
                placeholder="Your Name (e.g., Engr. Mark / Contractor)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            )}
            <Input
              type="email"
              placeholder="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Input
              type="password"
              placeholder="Password (min 8 chars)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
            />
            <Button type="submit" className="w-full h-11" disabled={loading}>
              {loading
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign In to Workspace'
                  : 'Create Contractor / Owner Workspace'}
            </Button>
          </form>

          {isDemoEnabled() && (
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
                  onClick={() => setMode('register')}
                >
                  Create workspace
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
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
