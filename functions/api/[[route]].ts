import { Hono } from 'hono';
import { handle } from 'hono/cloudflare-pages';
import { z } from 'zod';
import type { AuthContext, Env, ProjectRow } from './env';
import { hashSecret, verifySecret } from './lib/crypto';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  clearSessionCookie,
  issueSessionCookie,
  readAuthContext,
  recordLoginFailure,
  verifyRoleLinkToken,
} from './middleware/auth';
import { projectsRoutes } from './routes/projects';
import { canvassRoutes } from './routes/canvass';
import { payrollRoutes } from './routes/payroll';
import { milestonesRoutes } from './routes/milestones';
import { billingRoutes } from './routes/billing';
import { uploadsRoutes } from './routes/uploads';

const app = new Hono<{
  Bindings: Env;
  Variables: { auth: AuthContext; project: ProjectRow };
}>().basePath('/api');

// Global security headers on every API response
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('Permissions-Policy', 'geolocation=(), microphone=()');
});

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(100),
  name: z.string().min(2).max(80),
  inviteCode: z.string().max(80).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const tokenAuthSchema = z.object({
  role: z.enum(['foreman', 'owner']),
  token: z.string().min(8),
  pin: z.string().regex(/^\d{4}$/).optional(),
});

app.get('/health', (c) => c.json({ ok: true, service: 'buhos' }));

app.get('/auth/me', async (c) => {
  const auth = await readAuthContext(c);
  if (!auth) return c.json({ authenticated: false });
  if (auth.role === 'manager' && auth.userId) {
    const user = await c.env.DB.prepare(
      'SELECT id, email, name FROM users WHERE id = ?'
    )
      .bind(auth.userId)
      .first<{ id: string; email: string; name: string }>();
    if (!user) return c.json({ authenticated: false });
    return c.json({ authenticated: true, role: 'manager', user });
  }
  return c.json({
    authenticated: true,
    role: auth.role,
    projectId: auth.projectId,
  });
});

app.post('/auth/register', async (c) => {
  const parsed = registerSchema.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: 'Invalid registration details (password must be at least 8 characters).' },
      400
    );
  }
  const { email, password, name, inviteCode } = parsed.data;
  const normalizedEmail = email.trim().toLowerCase();

  // Pilot protection: auto-lock public registration once the first owner account exists,
  // unless ALLOW_REGISTRATION=true or a valid INVITE_CODE is supplied.
  const userCount = await c.env.DB.prepare('SELECT COUNT(*) as cnt FROM users').first<{
    cnt: number;
  }>();
  if ((userCount?.cnt ?? 0) > 0) {
    const open = c.env.ALLOW_REGISTRATION === 'true';
    const validInvite =
      Boolean(c.env.INVITE_CODE) && inviteCode === c.env.INVITE_CODE;
    if (!open && !validInvite) {
      return c.json(
        { error: 'Workspace registration is locked for this pilot instance.' },
        403
      );
    }
  }

  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?')
    .bind(normalizedEmail)
    .first();
  if (existing) {
    return c.json({ error: 'An account with this email already exists.' }, 409);
  }

  const userId = crypto.randomUUID();
  const passwordHash = await hashSecret(password);
  await c.env.DB.prepare(
    'INSERT INTO users (id, email, password_hash, name) VALUES (?, ?, ?, ?)'
  )
    .bind(userId, normalizedEmail, passwordHash, name.trim())
    .run();

  await issueSessionCookie(c, { role: 'manager', userId });
  return c.json({ user: { id: userId, email: normalizedEmail, name: name.trim() } }, 201);
});

app.post('/auth/login', async (c) => {
  const parsed = loginSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid credentials' }, 400);

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const ip = c.req.header('cf-connecting-ip') || 'local';

  const rate = await checkLoginRateLimit(c.env.DB, normalizedEmail, ip);
  if (rate.blocked) {
    return c.json(
      {
        error: 'Too many failed login attempts. Try again in 15 minutes.',
        lockedUntil: rate.lockedUntil,
      },
      429
    );
  }

  const user = await c.env.DB.prepare(
    'SELECT id, email, name, password_hash FROM users WHERE email = ?'
  )
    .bind(normalizedEmail)
    .first<{ id: string; email: string; name: string; password_hash: string }>();

  if (!user || !(await verifySecret(parsed.data.password, user.password_hash))) {
    await recordLoginFailure(c.env.DB, normalizedEmail, ip);
    return c.json({ error: 'Invalid email or password.' }, 401);
  }

  await clearLoginFailures(c.env.DB, normalizedEmail, ip);
  await issueSessionCookie(c, { role: 'manager', userId: user.id });
  return c.json({ user: { id: user.id, email: user.email, name: user.name } });
});

app.post('/auth/token', async (c) => {
  const parsed = tokenAuthSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid access link or PIN' }, 400);

  const res = await verifyRoleLinkToken(
    c,
    parsed.data.role,
    parsed.data.token,
    parsed.data.pin
  );
  if (!res.ok) {
    return c.json(res.body, res.status);
  }

  return c.json({
    ok: true,
    role: parsed.data.role,
    projectId: res.project.id,
    projectName: res.project.name,
  });
});

app.post('/auth/logout', (c) => {
  clearSessionCookie(c);
  return c.json({ ok: true });
});

app.route('/projects', projectsRoutes);
app.route('/canvass', canvassRoutes);
app.route('/payroll', payrollRoutes);
app.route('/milestones', milestonesRoutes);
app.route('/billing', billingRoutes);
app.route('/uploads', uploadsRoutes);

export const onRequest = handle(app);
