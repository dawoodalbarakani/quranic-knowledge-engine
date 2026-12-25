import { NextResponse } from 'next/server';
import { authenticateBearer, hashPassword } from '@/lib/qke-auth';
import { getDb } from '@/lib/qke-db';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

const ALLOWED_ROLES = new Set(['qke_administrator', 'qke_senior_reviewer', 'qke_reviewer']);
const ALLOWED_STATUS = new Set(['active', 'disabled']);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const actor = await authenticateBearer(request);
  if (!actor) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!actor.permissions.includes('qke.users.manage')) {
    return NextResponse.json({ error: 'Missing required permission.' }, { status: 403 });
  }

  const { userId } = await context.params;
  if (!isUuid(userId)) {
    return NextResponse.json({ error: 'Invalid user id.' }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const roleKey = typeof body.roleKey === 'string' ? body.roleKey.trim() : undefined;
  const status = typeof body.status === 'string' ? body.status.trim() : undefined;
  const newPassword = typeof body.password === 'string' && body.password.length > 0 ? body.password : undefined;

  if (roleKey !== undefined && !ALLOWED_ROLES.has(roleKey)) {
    return NextResponse.json({ error: 'Invalid role assignment.' }, { status: 400 });
  }
  if (status !== undefined && !ALLOWED_STATUS.has(status)) {
    return NextResponse.json({ error: 'Invalid account status.' }, { status: 400 });
  }
  if (newPassword !== undefined && (newPassword.length < 12 || newPassword.length > 1024)) {
    return NextResponse.json({ error: 'New password must contain 12..1024 characters.' }, { status: 400 });
  }
  if (status === 'disabled' && userId === actor.id) {
    return NextResponse.json({ error: 'You cannot disable your own active administrator account.' }, { status: 400 });
  }

  try {
    const db = getDb();
    const passwordHash = newPassword ? await hashPassword(newPassword) : undefined;

    const outcome = await db.withTransaction(async (client) => {
      const targetRes = await client.query<{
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
         WHERE u.id = $1`,
        [userId]
      );
      const target = targetRes.rows[0];
      if (!target) {
        return { status: 404 as const, payload: { error: 'User not found.' } };
      }

      const nextRole = roleKey ?? target.role_key ?? 'qke_reviewer';
      const nextStatus = status ?? target.status;

      // Prevent disabling or demoting the last active administrator.
      if (target.role_key === 'qke_administrator' && target.status === 'active' && (nextRole !== 'qke_administrator' || nextStatus !== 'active')) {
        const adminsRes = await client.query<{ c: number | string }>(
          `SELECT COUNT(DISTINCT u.id) AS c
           FROM qke_users u
           JOIN qke_user_roles ur ON ur.user_id = u.id
           JOIN qke_roles r ON r.id = ur.role_id
           WHERE r.role_key = 'qke_administrator' AND u.status = 'active'`
        );
        if (Number(adminsRes.rows[0]?.c ?? 0) <= 1) {
          return {
            status: 409 as const,
            payload: { error: 'At least one active administrator account must remain.' }
          };
        }
      }

      if (status !== undefined) {
        await client.query('UPDATE qke_users SET status = $1 WHERE id = $2', [nextStatus, userId]);
      }
      if (passwordHash !== undefined) {
        await client.query('UPDATE qke_users SET password_hash = $1 WHERE id = $2', [passwordHash, userId]);
      }
      if (roleKey !== undefined) {
        const role = await client.query<{ id: string }>('SELECT id FROM qke_roles WHERE role_key = $1', [roleKey]);
        if (!role.rows[0]?.id) {
          return { status: 400 as const, payload: { error: 'Role does not exist.' } };
        }
        await client.query('DELETE FROM qke_user_roles WHERE user_id = $1', [userId]);
        await client.query('INSERT INTO qke_user_roles (user_id, role_id) VALUES ($1, $2)', [userId, role.rows[0].id]);
      }

      // Revoke active sessions immediately when disabling an account or resetting its password.
      if (nextStatus === 'disabled' || passwordHash !== undefined) {
        await client.query(
          'UPDATE qke_auth_sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL',
          [new Date().toISOString(), userId]
        );
      }

      return {
        status: 200 as const,
        payload: {
          user: {
            id: target.id,
            email: target.email,
            display_name: target.display_name,
            status: nextStatus,
            role_key: nextRole,
            last_login_at: target.last_login_at,
            created_at: target.created_at
          }
        }
      };
    });

    return NextResponse.json(outcome.payload, { status: outcome.status, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not update user account.' }, { status: 500 });
  }
}
