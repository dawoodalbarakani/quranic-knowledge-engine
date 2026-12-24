import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Injectable, UnauthorizedException, HttpException, HttpStatus, Inject } from '@nestjs/common';
import { PostgresDatabase } from '@qke/database';
import { DATABASE } from '../database/database.token.js';

const scrypt = promisify(scryptCallback);
const SESSION_TTL_HOURS = 8;
const PASSWORD_BYTES = 64;

export interface AuthenticatedReviewer {
  id: string; email: string; displayName: string; permissions: string[]; sessionId: string;
}

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 12 || password.length > 1024) throw new Error('Password must contain 12..1024 characters.');
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, PASSWORD_BYTES) as Buffer;
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [scheme, saltHex, keyHex] = encoded.split('$');
  if (scheme !== 'scrypt' || !/^[a-f0-9]{32}$/.test(saltHex ?? '') || !/^[a-f0-9]{128}$/.test(keyHex ?? '')) return false;
  const expected = Buffer.from(keyHex!, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex!, 'hex'), PASSWORD_BYTES) as Buffer;
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

@Injectable()
export class AuthService {
  constructor(@Inject(DATABASE) private readonly database: PostgresDatabase) {}

  async login(emailInput: string, password: string, userAgent?: string, ipAddress?: string) {
    const email = emailInput.trim().toLowerCase();
    const emailHash=createHash('sha256').update(email).digest('hex');
    const ipHash=createHash('sha256').update(ipAddress ?? 'unknown').digest('hex');
    const attempts=await this.database.query<{email_attempts:string;ip_attempts:string}>(
      `SELECT count(*) FILTER (WHERE email_hash=$1)::text AS email_attempts,
       count(*) FILTER (WHERE ip_hash=$2)::text AS ip_attempts
       FROM qke_auth_login_attempts WHERE attempted_at>now()-interval '15 minutes' AND (email_hash=$1 OR ip_hash=$2)`,[emailHash,ipHash]
    );
    if (Number(attempts.rows[0]?.email_attempts ?? 0)>=10 || Number(attempts.rows[0]?.ip_attempts ?? 0)>=30) {
      throw new HttpException('Too many login attempts. Try again later.',HttpStatus.TOO_MANY_REQUESTS);
    }
    const result = await this.database.query<{id:string;email:string;display_name:string;password_hash:string;status:string}>(
      'SELECT id,email,display_name,password_hash,status FROM qke_users WHERE email=$1', [email]
    );
    const user = result.rows[0];
    const passwordMatches = await verifyPassword(password, user?.password_hash ?? `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`);
    if (!user || user.status !== 'active' || !passwordMatches) {
      await this.database.query(`DELETE FROM qke_auth_login_attempts WHERE attempted_at<now()-interval '7 days'`);
      await this.database.query('INSERT INTO qke_auth_login_attempts(email_hash,ip_hash) VALUES ($1,$2)',[emailHash,ipHash]);
      throw new UnauthorizedException('Invalid email or password.');
    }
    await this.database.query('DELETE FROM qke_auth_login_attempts WHERE email_hash=$1',[emailHash]);
    await this.database.query(`DELETE FROM qke_auth_login_attempts WHERE attempted_at<now()-interval '7 days'`);
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const session = await this.database.query<{id:string;expires_at:Date}>(
      `INSERT INTO qke_auth_sessions(user_id,token_sha256,expires_at,user_agent,ip_address)
       VALUES ($1,$2,now()+($3::int * interval '1 hour'),$4,$5::inet) RETURNING id,expires_at`,
      [user.id,tokenHash,SESSION_TTL_HOURS,userAgent?.slice(0,512) ?? null,ipAddress ?? null]
    );
    await this.database.query('UPDATE qke_users SET last_login_at=now() WHERE id=$1',[user.id]);
    return {accessToken:token,tokenType:'Bearer',expiresAt:session.rows[0]!.expires_at,
      reviewer:{id:user.id,email:user.email,displayName:user.display_name}};
  }

  async authenticate(token: string): Promise<AuthenticatedReviewer | null> {
    if (token.length < 32 || token.length > 256) return null;
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const result = await this.database.query<{session_id:string;id:string;email:string;display_name:string;permission_key:string|null}>(
      `SELECT s.id AS session_id,u.id,u.email,u.display_name,p.permission_key
       FROM qke_auth_sessions s JOIN qke_users u ON u.id=s.user_id
       LEFT JOIN qke_user_roles ur ON ur.user_id=u.id
       LEFT JOIN qke_role_permissions rp ON rp.role_id=ur.role_id
       LEFT JOIN qke_permissions p ON p.id=rp.permission_id
       WHERE s.token_sha256=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.status='active'`,[tokenHash]
    );
    if (!result.rowCount) return null;
    const first=result.rows[0]!;
    await this.database.query('UPDATE qke_auth_sessions SET last_seen_at=now() WHERE id=$1',[first.session_id]);
    return {id:first.id,email:first.email,displayName:first.display_name,sessionId:first.session_id,
      permissions:[...new Set(result.rows.map(row=>row.permission_key).filter((value):value is string=>Boolean(value)))]};
  }

  async revoke(sessionId: string): Promise<void> {
    await this.database.query('UPDATE qke_auth_sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL',[sessionId]);
  }
}
