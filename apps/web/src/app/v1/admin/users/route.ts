import { NextResponse } from 'next/server';
import { authenticateBearer, hashPassword } from '@/lib/qke-auth';
import { getDb, newUuid } from '@/lib/qke-db';

export const dynamic = 'force-dynamic';

const ALLOWED_ROLES = new Set(['qke_administrator', 'qke_senior_reviewer', 'qke_reviewer']);

export async function GET(request: Request) {
  const actor = await authenticateBearer(request);
  if (!actor) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!actor.permissions.includes('qke.users.manage')) {
    return NextResponse.json({ error: 'Missing required permission.' }, { status: 403 });
  }

  try {
    const db = getDb();
    const [usersRes, rolesRes] = await Promise.all([
      db.query<{
        id: string;
        email: string;
        display_name: string;
        status: string;
        last_login_at: string | null;
        created_at: string;
        role_key: string | null;
      }>(
        `SELECT u.id, u.email, u.display_name, u.status, u.last_login_at, u.created_at, r.role_key
         FROM qke_users u
         LEFT JOIN qke_user_roles ur ON ur.user_id = u.id
         LEFT JOIN qke_roles r ON r.id = ur.role_id
         ORDER BY u.created_at ASC`
      ),
      db.query<{ id: string; role_key: string; description: string | null }>(
        'SELECT id, role_key, description FROM qke_roles ORDER BY id ASC'
      )
    ]);

    return NextResponse.json(
      {
        currentUserId: actor.id,
        users: usersRes.rows.map((u) => ({
          id: u.id,
          email: u.email,
          display_name: u.display_name,
          status: u.status,
          role_key: u.role_key ?? 'qke_reviewer',
          last_login_at: u.last_login_at,
          created_at: u.created_at
        })),
        roles: rolesRes.rows
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Could not load users.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const actor = await authenticateBearer(request);
  if (!actor) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!actor.permissions.includes('qke.users.manage')) {
    return NextResponse.json({ error: 'Missing required permission.' }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const roleKey = typeof body.roleKey === 'string' ? body.roleKey.trim() : 'qke_reviewer';

  if (!email || email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'A valid email address is required.' }, { status: 400 });
  }
  if (displayName.length < 2 || displayName.length > 120) {
    return NextResponse.json({ error: 'Display name must contain 2..120 characters.' }, { status: 400 });
  }
  if (password.length < 12 || password.length > 1024) {
    return NextResponse.json({ error: 'Temporary password must contain 12..1024 characters.' }, { status: 400 });
  }
  if (!ALLOWED_ROLES.has(roleKey)) {
    return NextResponse.json({ error: 'Invalid role assignment.' }, { status: 400 });
  }

  try {
    const db = getDb();
    const passwordHash = await hashPassword(password);
    const nowIso = new Date().toISOString();

    const outcome = await db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string }>('SELECT id FROM qke_users WHERE email = $1', [email]);
      if (existing.rowCount > 0) {
        return { status: 409 as const, payload: { error: 'A user with this email already exists.' } };
      }
      const role = await client.query<{ id: string }>('SELECT id FROM qke_roles WHERE role_key = $1', [roleKey]);
      if (!role.rows[0]?.id) {
        return { status: 400 as const, payload: { error: 'Role does not exist.' } };
      }
      const userId = newUuid();
      await client.query(
        `INSERT INTO qke_users (id, email, display_name, password_hash, status, created_at)
         VALUES ($1, $2, $3, $4, 'active', $5)`,
        [userId, email, displayName, passwordHash, nowIso]
      );
      await client.query(
        'INSERT INTO qke_user_roles (user_id, role_id) VALUES ($1, $2)',
        [userId, role.rows[0].id]
      );
      return {
        status: 201 as const,
        payload: {
          user: {
            id: userId,
            email,
            display_name: displayName,
            status: 'active',
            role_key: roleKey,
            last_login_at: null,
            created_at: nowIso
          }
        }
      };
    });

    return NextResponse.json(outcome.payload, { status: outcome.status, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not create user account.' }, { status: 500 });
  }
}
