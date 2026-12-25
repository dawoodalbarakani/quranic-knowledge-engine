import { cookies } from 'next/headers';
import { authenticateBearer } from '@/lib/qke-auth';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';

export interface CurrentUserSummary {
  id: string;
  email: string;
  displayName: string;
  roles: string[];
  permissions: string[];
}

export async function getCurrentUser(): Promise<CurrentUserSummary | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const fakeReq = new Request('http://internal.local/auth', {
      headers: { Authorization: `Bearer ${token}` }
    });
    const reviewer = await authenticateBearer(fakeReq);
    if (!reviewer) return null;
    return {
      id: reviewer.id,
      email: reviewer.email,
      displayName: reviewer.displayName,
      roles: reviewer.roles,
      permissions: reviewer.permissions
    };
  } catch {
    return null;
  }
}
