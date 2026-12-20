import type { Context, Next } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AuthContext, Env, ProjectRow } from '../env';
import { sha256Hex, signPayload, verifySecret, verifySignedPayload } from '../lib/crypto';

export const SESSION_COOKIE = 'buhos_session';
const DEFAULT_DEV_SECRET = 'buhos-local-dev-secret-change-in-prod';

export function getSessionSecret(env: Env, url: string): string {
  const isHttps = url.startsWith('https://');
  if (!env.SESSION_SECRET) {
    if (isHttps) {
      throw new Error('SESSION_SECRET environment secret is required in production.');
    }
    return DEFAULT_DEV_SECRET;
  }
  return env.SESSION_SECRET;
}

export async function issueSessionCookie(
  c: Context<any>,
  data: AuthContext
) {
  const payload = JSON.stringify({
    ...data,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 14, // 14 days
  });
  const signed = await signPayload(payload, getSessionSecret(c.env, c.req.url));
  const isHttps = c.req.url.startsWith('https://');
  setCookie(c, SESSION_COOKIE, signed, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'Lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 14,
  });
}

export function clearSessionCookie(c: Context<any>) {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export async function readAuthContext(
  c: Context<any>
): Promise<AuthContext | null> {
  const raw = getCookie(c, SESSION_COOKIE);
  if (!raw) return null;
  const payloadStr = await verifySignedPayload(
    raw,
    getSessionSecret(c.env, c.req.url)
  );
  if (!payloadStr) return null;
  try {
    const parsed = JSON.parse(payloadStr) as AuthContext & { exp?: number };
    if (parsed.exp && parsed.exp < Date.now()) return null;
    return {
      role: parsed.role,
      userId: parsed.userId,
      projectId: parsed.projectId,
      tokenVersion: parsed.tokenVersion,
    };
  } catch {
    return null;
  }
}

export async function requireManager(
  c: Context<{ Bindings: Env; Variables: { auth: AuthContext } }>,
  next: Next
) {
  const auth = await readAuthContext(c);
  if (!auth || auth.role !== 'manager' || !auth.userId) {
    return c.json({ error: 'Manager authentication required' }, 401);
  }
  c.set('auth', auth);
  await next();
}

export async function requireProjectAccess(
  c: Context<{
    Bindings: Env;
    Variables: { auth: AuthContext; project: ProjectRow };
  }>,
  next: Next
) {
  const auth = await readAuthContext(c);
  const projectId = c.req.param('projectId');
  if (!auth || !projectId) {
    return c.json({ error: 'Authentication required' }, 401);
  }

  const project = await c.env.DB.prepare('SELECT * FROM projects WHERE id = ?')
    .bind(projectId)
    .first<ProjectRow>();

  if (!project) {
    return c.json({ error: 'Project not found' }, 404);
  }

  if (auth.role === 'manager') {
    if (project.manager_id !== auth.userId) {
      return c.json({ error: 'Forbidden' }, 403);
    }
  } else {
    if (auth.projectId !== project.id) {
      return c.json({ error: 'Forbidden' }, 403);
    }
    // Immediate revocation check: verify cookie tokenVersion matches current active token hash
    const activeHash =
      auth.role === 'foreman'
        ? project.foreman_token_hash
        : project.owner_token_hash;
    if (!auth.tokenVersion || auth.tokenVersion !== activeHash.slice(0, 16)) {
      clearSessionCookie(c);
      return c.json({ error: 'Access link was rotated. Please use the new link.' }, 401);
    }
  }

  c.set('auth', auth);
  c.set('project', project);
  await next();
}

/**
 * Rate limiting helper for password login (5 failed attempts -> 15-minute cooldown).
 */
export async function checkLoginRateLimit(
  db: D1Database,
  email: string,
  ip: string
): Promise<{ blocked: boolean; lockedUntil: string | null }> {
  const rateKey = `login:${email}:${ip}`;
  const attempt = await db
    .prepare('SELECT failed_count, locked_until FROM pin_attempts WHERE rate_key = ?')
    .bind(rateKey)
    .first<{ failed_count: number; locked_until: string | null }>();

  if (attempt?.locked_until && new Date(attempt.locked_until).getTime() > Date.now()) {
    return { blocked: true, lockedUntil: attempt.locked_until };
  }
  return { blocked: false, lockedUntil: null };
}

export async function recordLoginFailure(
  db: D1Database,
  email: string,
  ip: string
): Promise<{ lockedUntil: string | null }> {
  const rateKey = `login:${email}:${ip}`;
  const now = Date.now();
  const attempt = await db
    .prepare('SELECT failed_count, locked_until FROM pin_attempts WHERE rate_key = ?')
    .bind(rateKey)
    .first<{ failed_count: number; locked_until: string | null }>();

  const prevFails =
    attempt?.locked_until && new Date(attempt.locked_until).getTime() <= now
      ? 0
      : (attempt?.failed_count ?? 0);
  const nextFails = prevFails + 1;
  const lockedUntil =
    nextFails >= 5 ? new Date(now + 15 * 60 * 1000).toISOString() : null;

  await db
    .prepare(
      `INSERT INTO pin_attempts (rate_key, failed_count, locked_until, updated_at)
       VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
       ON CONFLICT(rate_key) DO UPDATE SET
         failed_count = excluded.failed_count,
         locked_until = excluded.locked_until,
         updated_at = excluded.updated_at`
    )
    .bind(rateKey, nextFails, lockedUntil)
    .run();

  return { lockedUntil };
}

export async function clearLoginFailures(
  db: D1Database,
  email: string,
  ip: string
) {
  await db
    .prepare('DELETE FROM pin_attempts WHERE rate_key = ?')
    .bind(`login:${email}:${ip}`)
    .run();
}

/**
 * Verifies Foreman (/f/:token) or Homeowner (/o/:token) link + optional 4-digit PIN
 * with 3-attempt lockout -> 5-minute cooldown and instant token-version revocation.
 */
export async function verifyRoleLinkToken(
  c: Context<any>,
  role: 'foreman' | 'owner',
  token: string,
  pin?: string
) {
  const db = c.env.DB as D1Database;
  const tokenHash = await sha256Hex(token);
  const col = role === 'foreman' ? 'foreman_token_hash' : 'owner_token_hash';
  const project = await db
    .prepare(`SELECT * FROM projects WHERE ${col} = ?`)
    .bind(tokenHash)
    .first<ProjectRow>();

  if (!project) {
    return {
      ok: false as const,
      status: 404 as const,
      body: { error: 'Invalid or rotated project link' },
    };
  }

  const tokenVersion = tokenHash.slice(0, 16);
  const pinHash =
    role === 'foreman' ? project.foreman_pin_hash : project.owner_pin_hash;

  if (!pinHash) {
    await issueSessionCookie(c, { role, projectId: project.id, tokenVersion });
    return { ok: true as const, project };
  }

  const ip = c.req.header('cf-connecting-ip') || 'local';
  const rateKey = `${role}:${project.id}:${ip}`;
  const attempt = await db
    .prepare('SELECT * FROM pin_attempts WHERE rate_key = ?')
    .bind(rateKey)
    .first<{ failed_count: number; locked_until: string | null }>();

  const now = Date.now();
  if (attempt?.locked_until && new Date(attempt.locked_until).getTime() > now) {
    return {
      ok: false as const,
      status: 429 as const,
      body: {
        error: 'Too many failed PIN attempts. Try again after cooldown.',
        pinRequired: true,
        lockedUntil: attempt.locked_until,
        attemptsRemaining: 0,
      },
    };
  }

  if (!pin) {
    return {
      ok: false as const,
      status: 401 as const,
      body: {
        error: 'PIN required',
        pinRequired: true,
        projectName: project.name,
        attemptsRemaining: Math.max(0, 3 - (attempt?.failed_count ?? 0)),
      },
    };
  }

  const valid = await verifySecret(pin, pinHash);
  if (!valid) {
    const prevFails =
      attempt?.locked_until && new Date(attempt.locked_until).getTime() <= now
        ? 0
        : (attempt?.failed_count ?? 0);
    const nextFails = prevFails + 1;
    const lockedUntil =
      nextFails >= 3 ? new Date(now + 5 * 60 * 1000).toISOString() : null;

    await db
      .prepare(
        `INSERT INTO pin_attempts (rate_key, failed_count, locked_until, updated_at)
         VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT(rate_key) DO UPDATE SET
           failed_count = excluded.failed_count,
           locked_until = excluded.locked_until,
           updated_at = excluded.updated_at`
      )
      .bind(rateKey, nextFails, lockedUntil)
      .run();

    const attemptsRemaining = Math.max(0, 3 - nextFails);
    return {
      ok: false as const,
      status: lockedUntil ? (429 as const) : (401 as const),
      body: {
        error: lockedUntil
          ? 'Locked for 5 minutes after 3 failed PIN attempts.'
          : attemptsRemaining === 1
            ? 'Wrong PIN — 1 attempt left before 5-minute cooldown.'
            : 'Wrong PIN — please try again.',
        pinRequired: true,
        attemptsRemaining,
        lockedUntil,
      },
    };
  }

  await db
    .prepare('DELETE FROM pin_attempts WHERE rate_key = ?')
    .bind(rateKey)
    .run();

  await issueSessionCookie(c, { role, projectId: project.id, tokenVersion });
  return { ok: true as const, project };
}
