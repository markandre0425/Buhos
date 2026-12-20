import { Hono } from 'hono';
import { handle } from 'hono/cloudflare-pages';
import { z } from 'zod';
import type { AuthContext, Env, ProjectRow } from './env';
import { hashSecret, randomToken, sha256Hex, verifySecret } from './lib/crypto';
import { sendPasswordResetEmail, sendVerificationEmail } from './lib/email';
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

const verifyEmailSchema = z.object({
  token: z.string().min(16).max(200),
});

const resendVerificationSchema = z.object({
  email: z.string().email(),
});

const DEFAULT_EMAIL_FROM = 'Buhos <onboarding@resend.dev>';
const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;

function isLocalHostname(requestUrl: string): boolean {
  const hostname = new URL(requestUrl).hostname;
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

async function issueAndDeliverVerification(
  env: Env,
  requestUrl: string,
  user: { id: string; email: string; name: string }
): Promise<
  | { ok: true; devVerifyUrl?: string }
  | { ok: false; status: 502 | 503; error: string }
> {
  const rawToken = randomToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + VERIFICATION_TTL_MS).toISOString();

  await env.DB.prepare(
    `INSERT INTO email_verification_tokens (id, user_id, token_hash, expires_at)
     VALUES (?, ?, ?, ?)`
  )
    .bind(crypto.randomUUID(), user.id, tokenHash, expiresAt)
    .run();

  const origin = new URL(requestUrl).origin;
  const verifyUrl = `${origin}/verify-email?token=${rawToken}`;

  if (env.RESEND_API_KEY) {
    const delivered = await sendVerificationEmail({
      apiKey: env.RESEND_API_KEY,
      from: env.EMAIL_FROM || DEFAULT_EMAIL_FROM,
      to: user.email,
      recipientName: user.name,
      verifyUrl,
    });
    if (!delivered.ok) {
      return { ok: false, status: 502, error: delivered.error };
    }
    return { ok: true };
  }

  if (isLocalHostname(requestUrl)) {
    console.log(`[buhos-dev] Email verification link for ${user.email}: ${verifyUrl}`);
    return { ok: true, devVerifyUrl: verifyUrl };
  }

  return {
    ok: false,
    status: 503,
    error: 'Email verification is not configured on this server (missing RESEND_API_KEY).',
  };
}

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
  const trimmedName = name.trim();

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
    'INSERT INTO users (id, email, password_hash, name, email_verified_at) VALUES (?, ?, ?, ?, NULL)'
  )
    .bind(userId, normalizedEmail, passwordHash, trimmedName)
    .run();

  const delivery = await issueAndDeliverVerification(c.env, c.req.url, {
    id: userId,
    email: normalizedEmail,
    name: trimmedName,
  });

  if (!delivery.ok) {
    await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
    return c.json({ error: delivery.error }, delivery.status);
  }

  return c.json(
    {
      requiresVerification: true,
      email: normalizedEmail,
      user: { id: userId, email: normalizedEmail, name: trimmedName },
      ...(delivery.devVerifyUrl ? { devVerifyUrl: delivery.devVerifyUrl } : {}),
    },
    201
  );
});

app.post('/auth/verify-email', async (c) => {
  const parsed = verifyEmailSchema.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json({ error: 'Invalid verification token.' }, 400);
  }

  const tokenHash = await sha256Hex(parsed.data.token.trim());
  const nowIso = new Date().toISOString();

  const record = await c.env.DB.prepare(
    `SELECT t.id as token_id, t.user_id, t.expires_at, t.used_at,
            u.email, u.name
     FROM email_verification_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = ?`
  )
    .bind(tokenHash)
    .first<{
      token_id: string;
      user_id: string;
      expires_at: string;
      used_at: string | null;
      email: string;
      name: string;
    }>();

  if (!record || record.used_at || record.expires_at <= nowIso) {
    return c.json({ error: 'Verification link is invalid or has expired.' }, 400);
  }

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE email_verification_tokens SET used_at = ? WHERE id = ?').bind(
      nowIso,
      record.token_id
    ),
    c.env.DB.prepare(
      'UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?'
    ).bind(nowIso, record.user_id),
  ]);

  await issueSessionCookie(c, { role: 'manager', userId: record.user_id });
  return c.json({
    ok: true,
    user: { id: record.user_id, email: record.email, name: record.name },
  });
});

app.post('/auth/resend-verification', async (c) => {
  const parsed = resendVerificationSchema.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json({ error: 'Enter a valid email address.' }, 400);
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const user = await c.env.DB.prepare(
    'SELECT id, email, name, email_verified_at FROM users WHERE email = ?'
  )
    .bind(normalizedEmail)
    .first<{
      id: string;
      email: string;
      name: string;
      email_verified_at: string | null;
    }>();

  if (!user || user.email_verified_at) {
    return c.json({
      ok: true,
      message: 'If that account is pending verification, a new link has been sent.',
    });
  }

  const latestToken = await c.env.DB.prepare(
    `SELECT created_at FROM email_verification_tokens
     WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(user.id)
    .first<{ created_at: string }>();

  if (latestToken) {
    const elapsedMs = Date.now() - new Date(latestToken.created_at).getTime();
    if (elapsedMs < RESEND_COOLDOWN_MS) {
      return c.json(
        { error: 'Please wait a minute before requesting another verification email.' },
        429
      );
    }
  }

  const nowIso = new Date().toISOString();
  await c.env.DB.prepare(
    'UPDATE email_verification_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL'
  )
    .bind(nowIso, user.id)
    .run();

  const delivery = await issueAndDeliverVerification(c.env, c.req.url, {
    id: user.id,
    email: user.email,
    name: user.name,
  });

  if (!delivery.ok) {
    return c.json({ error: delivery.error }, delivery.status);
  }

  return c.json({
    ok: true,
    message: 'Verification email sent.',
    ...(delivery.devVerifyUrl ? { devVerifyUrl: delivery.devVerifyUrl } : {}),
  });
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
    'SELECT id, email, name, password_hash, email_verified_at FROM users WHERE email = ?'
  )
    .bind(normalizedEmail)
    .first<{
      id: string;
      email: string;
      name: string;
      password_hash: string;
      email_verified_at: string | null;
    }>();

  if (!user || !(await verifySecret(parsed.data.password, user.password_hash))) {
    await recordLoginFailure(c.env.DB, normalizedEmail, ip);
    return c.json({ error: 'Invalid email or password.' }, 401);
  }

  if (!user.email_verified_at) {
    return c.json(
      {
        error: 'Please verify your email address before signing in.',
        code: 'EMAIL_NOT_VERIFIED',
        email: user.email,
      },
      403
    );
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

const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

const resetPasswordSchema = z.object({
  token: z.string().min(16).max(200),
  newPassword: z.string().min(8).max(100),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(100),
});

const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

app.post('/auth/forgot-password', async (c) => {
  const parsed = forgotPasswordSchema.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json({ error: 'Enter a valid email address.' }, 400);
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const user = await c.env.DB.prepare(
    'SELECT id, email, name FROM users WHERE email = ?'
  )
    .bind(normalizedEmail)
    .first<{ id: string; email: string; name: string }>();

  if (!user) {
    return c.json({
      ok: true,
      message: 'If an account exists for that email, a reset link has been sent.',
    });
  }

  const latestReset = await c.env.DB.prepare(
    `SELECT created_at FROM password_reset_tokens
     WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(user.id)
    .first<{ created_at: string }>();

  if (latestReset) {
    const elapsedMs = Date.now() - new Date(latestReset.created_at).getTime();
    if (elapsedMs < RESEND_COOLDOWN_MS) {
      return c.json(
        { error: 'Please wait a minute before requesting another password reset.' },
        429
      );
    }
  }

  const nowIso = new Date().toISOString();
  const rawToken = randomToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString();

  await c.env.DB.batch([
    c.env.DB.prepare(
      'UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL'
    ).bind(nowIso, user.id),
    c.env.DB.prepare(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at)
       VALUES (?, ?, ?, ?)`
    ).bind(crypto.randomUUID(), user.id, tokenHash, expiresAt),
  ]);

  const origin = new URL(c.req.url).origin;
  const resetUrl = `${origin}/reset-password?token=${rawToken}`;

  if (c.env.RESEND_API_KEY) {
    const delivered = await sendPasswordResetEmail({
      apiKey: c.env.RESEND_API_KEY,
      from: c.env.EMAIL_FROM || DEFAULT_EMAIL_FROM,
      to: user.email,
      recipientName: user.name,
      resetUrl,
    });
    if (!delivered.ok) {
      return c.json({ error: delivered.error }, 502);
    }
    return c.json({
      ok: true,
      message: 'If an account exists for that email, a reset link has been sent.',
    });
  }

  if (isLocalHostname(c.req.url)) {
    console.log(`[buhos-dev] Password reset link for ${user.email}: ${resetUrl}`);
    return c.json({
      ok: true,
      message: 'Password reset link generated (local dev).',
      devResetUrl: resetUrl,
    });
  }

  return c.json(
    { error: 'Password reset email is not configured on this server (missing RESEND_API_KEY).' },
    503
  );
});

app.post('/auth/reset-password', async (c) => {
  const parsed = resetPasswordSchema.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: 'Provide a valid reset token and a new password (min 8 characters).' },
      400
    );
  }

  const tokenHash = await sha256Hex(parsed.data.token.trim());
  const nowIso = new Date().toISOString();

  const record = await c.env.DB.prepare(
    `SELECT t.id as token_id, t.user_id, t.expires_at, t.used_at,
            u.email, u.name
     FROM password_reset_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = ?`
  )
    .bind(tokenHash)
    .first<{
      token_id: string;
      user_id: string;
      expires_at: string;
      used_at: string | null;
      email: string;
      name: string;
    }>();

  if (!record || record.used_at || record.expires_at <= nowIso) {
    return c.json({ error: 'Password reset link is invalid or has expired.' }, 400);
  }

  const newHash = await hashSecret(parsed.data.newPassword);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').bind(
      nowIso,
      record.token_id
    ),
    c.env.DB.prepare(
      'UPDATE users SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?'
    ).bind(newHash, nowIso, record.user_id),
  ]);

  const ip = c.req.header('cf-connecting-ip') || 'local';
  await clearLoginFailures(c.env.DB, record.email, ip);
  await issueSessionCookie(c, { role: 'manager', userId: record.user_id });

  return c.json({
    ok: true,
    user: { id: record.user_id, email: record.email, name: record.name },
  });
});

app.post('/auth/change-password', async (c) => {
  const auth = await readAuthContext(c);
  if (!auth || auth.role !== 'manager' || !auth.userId) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const parsed = changePasswordSchema.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: 'New password must be at least 8 characters.' },
      400
    );
  }

  const user = await c.env.DB.prepare(
    'SELECT id, password_hash FROM users WHERE id = ?'
  )
    .bind(auth.userId)
    .first<{ id: string; password_hash: string }>();

  if (!user || !(await verifySecret(parsed.data.currentPassword, user.password_hash))) {
    return c.json({ error: 'Current password is incorrect.' }, 401);
  }

  const nextHash = await hashSecret(parsed.data.newPassword);
  await c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
    .bind(nextHash, user.id)
    .run();

  await issueSessionCookie(c, { role: 'manager', userId: user.id });
  return c.json({ ok: true });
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
