import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { getDb, newUuid, type DbClient } from './qke-db';

const scrypt = promisify(crypto.scrypt);
const SESSION_TTL_HOURS = 8;
const PASSWORD_BYTES = 64;
const ALLOWED_ROLES = new Set(['qke_administrator', 'qke_senior_reviewer', 'qke_reviewer']);

export interface AuthenticatedReviewer {
  id: string;
  email: string;
  displayName: string;
  permissions: string[];
  roles: string[];
  sessionId: string;
}

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 12 || password.length > 1024) {
    throw new Error('Password must contain 12..1024 characters.');
  }
  const salt = crypto.randomBytes(16);
  const derived = (await scrypt(password, salt, PASSWORD_BYTES)) as Buffer;
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [scheme, saltHex, keyHex] = encoded.split('$');
  if (scheme !== 'scrypt' || !/^[a-f0-9]{32}$/.test(saltHex ?? '') || !/^[a-f0-9]{128}$/.test(keyHex ?? '')) {
    return false;
  }
  const expected = Buffer.from(keyHex!, 'hex');
  const actual = (await scrypt(password, Buffer.from(saltHex!, 'hex'), PASSWORD_BYTES)) as Buffer;
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

let envSeedDone = false;

export async function ensureEnvReviewerSeeded(): Promise<void> {
  if (envSeedDone) return;
  envSeedDone = true;
  const email = process.env.QKE_REVIEWER_EMAIL?.trim().toLowerCase();
  const password = process.env.QKE_REVIEWER_PASSWORD;
  const displayName = process.env.QKE_REVIEWER_NAME?.trim() || 'Administrator';
  const roleKey = ALLOWED_ROLES.has(process.env.QKE_REVIEWER_ROLE ?? '') ? process.env.QKE_REVIEWER_ROLE! : 'qke_administrator';
  if (!email || !password || password.length < 12) return;

  const db = getDb();
  const existing = await db.query<{ id: string }>('SELECT id FROM qke_users WHERE email = $1', [email]);
  if (existing.rowCount > 0) return;

  const passwordHash = await hashPassword(password);
  await db.withTransaction(async (client) => {
    const userId = newUuid();
    await client.query(
      `INSERT INTO qke_users (id, email, display_name, password_hash, status, created_at)
       VALUES ($1, $2, $3, $4, 'active', $5)`,
      [userId, email, displayName.slice(0, 120), passwordHash, new Date().toISOString()]
    );
    const role = await client.query<{ id: string }>('SELECT id FROM qke_roles WHERE role_key = $1', [roleKey]);
    if (role.rows[0]?.id) {
      await client.query('INSERT INTO qke_user_roles (user_id, role_id) VALUES ($1, $2)', [userId, role.rows[0].id]);
    }
  });
}

export async function needsInitialSetup(): Promise<boolean> {
  await ensureEnvReviewerSeeded();
  const db = getDb();
  const result = await db.query<{ total: number | string }>('SELECT COUNT(*) AS total FROM qke_users');
  return Number(result.rows[0]?.total ?? 0) === 0;
}

export async function claimInitialAdmin(emailInput: string, displayNameInput: string, password: string) {
  await ensureEnvReviewerSeeded();
  const email = emailInput.trim().toLowerCase();
  const displayName = displayNameInput.trim();
  if (!email || email.length > 320 || !email.includes('@')) {
    throw Object.assign(new Error('A valid email address is required.'), { status: 400 });
  }
  if (displayName.length < 2 || displayName.length > 120) {
    throw Object.assign(new Error('Display name must contain 2..120 characters.'), { status: 400 });
  }
  if (password.length < 12 || password.length > 1024) {
    throw Object.assign(new Error('Password must contain 12..1024 characters.'), { status: 400 });
  }

  const db = getDb();
  const passwordHash = await hashPassword(password);
  const nowIso = new Date().toISOString();

  return db.withTransaction(async (client: DbClient) => {
    const count = await client.query<{ total: number | string }>('SELECT COUNT(*) AS total FROM qke_users');
    if (Number(count.rows[0]?.total ?? 0) > 0) {
      throw Object.assign(new Error('Initial setup has already been completed.'), { status: 409 });
    }
    const userId = newUuid();
    await client.query(
      `INSERT INTO qke_users (id, email, display_name, password_hash, status, created_at)
       VALUES ($1, $2, $3, $4, 'active', $5)`,
      [userId, email, displayName, passwordHash, nowIso]
    );
    const role = await client.query<{ id: string }>('SELECT id FROM qke_roles WHERE role_key = $1', ['qke_administrator']);
    if (role.rows[0]?.id) {
      await client.query('INSERT INTO qke_user_roles (user_id, role_id) VALUES ($1, $2)', [userId, role.rows[0].id]);
    }
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();
    await client.query(
      `INSERT INTO qke_auth_sessions (id, user_id, token_sha256, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [newUuid(), userId, tokenHash, expiresAt, nowIso]
    );
    return {
      accessToken: token,
      tokenType: 'Bearer',
      expiresAt,
      reviewer: { id: userId, email, displayName }
    };
  });
}

export async function loginReviewer(emailInput: string, password: string, userAgent?: string, ipAddress?: string) {
  await ensureEnvReviewerSeeded();
  const db = getDb();
  const email = emailInput.trim().toLowerCase();
  const emailHash = crypto.createHash('sha256').update(email).digest('hex');
  const ipHash = crypto.createHash('sha256').update(ipAddress ?? 'unknown').digest('hex');
  const windowStart = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const retentionCutoff = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();

  const emailCount = await db.query<{ c: number | string }>(
    'SELECT COUNT(*) AS c FROM qke_auth_login_attempts WHERE email_hash = $1 AND attempted_at > $2',
    [emailHash, windowStart]
  );
  const ipCount = await db.query<{ c: number | string }>(
    'SELECT COUNT(*) AS c FROM qke_auth_login_attempts WHERE ip_hash = $1 AND attempted_at > $2',
    [ipHash, windowStart]
  );
  if (Number(emailCount.rows[0]?.c ?? 0) >= 10 || Number(ipCount.rows[0]?.c ?? 0) >= 30) {
    throw Object.assign(new Error('Too many login attempts. Try again later.'), { status: 429 });
  }

  const userRes = await db.query<{
    id: string;
    email: string;
    display_name: string;
    password_hash: string;
    status: string;
  }>('SELECT id, email, display_name, password_hash, status FROM qke_users WHERE email = $1', [email]);
  const user = userRes.rows[0];
  const passwordMatches = await verifyPassword(password, user?.password_hash ?? `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`);

  if (!user || user.status !== 'active' || !passwordMatches) {
    await db.query('DELETE FROM qke_auth_login_attempts WHERE attempted_at < $1', [retentionCutoff]);
    await db.query('INSERT INTO qke_auth_login_attempts (email_hash, ip_hash, attempted_at) VALUES ($1, $2, $3)', [
      emailHash,
      ipHash,
      new Date().toISOString()
    ]);
    throw Object.assign(new Error('Invalid email or password.'), { status: 401 });
  }

  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

  await db.query('DELETE FROM qke_auth_login_attempts WHERE email_hash = $1', [emailHash]);
  await db.query('DELETE FROM qke_auth_login_attempts WHERE attempted_at < $1', [retentionCutoff]);
  await db.query(
    `INSERT INTO qke_auth_sessions (id, user_id, token_sha256, expires_at, user_agent, ip_address, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [newUuid(), user.id, tokenHash, expiresAt, userAgent?.slice(0, 512) ?? null, ipAddress ?? null, nowIso]
  );
  await db.query('UPDATE qke_users SET last_login_at = $1 WHERE id = $2', [nowIso, user.id]);

  return {
    accessToken: token,
    tokenType: 'Bearer',
    expiresAt,
    reviewer: { id: user.id, email: user.email, displayName: user.display_name }
  };
}

export async function authenticateBearer(request: Request): Promise<AuthenticatedReviewer | null> {
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  const token = match?.[1]?.trim() ?? '';
  if (token.length < 32 || token.length > 256) return null;

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const nowIso = new Date().toISOString();
  const db = getDb();
  const result = await db.query<{
    session_id: string;
    id: string;
    email: string;
    display_name: string;
    permission_key: string | null;
    role_key: string | null;
  }>(
    `SELECT s.id AS session_id, u.id, u.email, u.display_name, p.permission_key, r.role_key
     FROM qke_auth_sessions s
     JOIN qke_users u ON u.id = s.user_id
     LEFT JOIN qke_user_roles ur ON ur.user_id = u.id
     LEFT JOIN qke_roles r ON r.id = ur.role_id
     LEFT JOIN qke_role_permissions rp ON rp.role_id = ur.role_id
     LEFT JOIN qke_permissions p ON p.id = rp.permission_id
     WHERE s.token_sha256 = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > $2
       AND u.status = 'active'`,
    [tokenHash, nowIso]
  );
  if (result.rowCount === 0) return null;

  const first = result.rows[0]!;
  await db.query('UPDATE qke_auth_sessions SET last_seen_at = $1 WHERE id = $2', [nowIso, first.session_id]);
  return {
    id: first.id,
    email: first.email,
    displayName: first.display_name,
    sessionId: first.session_id,
    roles: [...new Set(result.rows.map((r) => r.role_key).filter((k): k is string => Boolean(k)))],
    permissions: [...new Set(result.rows.map((r) => r.permission_key).filter((k): k is string => Boolean(k)))]
  };
}

export async function revokeSession(sessionId: string): Promise<void> {
  const db = getDb();
  await db.query('UPDATE qke_auth_sessions SET revoked_at = $1 WHERE id = $2 AND revoked_at IS NULL', [
    new Date().toISOString(),
    sessionId
  ]);
}
