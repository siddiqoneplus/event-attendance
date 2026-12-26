import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyToken, type UserPayload } from '@/lib/jwt';

type AuthResult =
  | { ok: true; user: UserPayload }
  | { ok: false; response: NextResponse };

/**
 * Verifies the auth_token cookie and ensures the caller has one of the allowed roles.
 */
export async function requireRole(allowedRoles: string[]): Promise<AuthResult> {
  const cookieStore = await cookies();
  const token = cookieStore.get('auth_token')?.value;
  if (!token) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    };
  }

  const user = verifyToken(token);
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    };
  }

  if (!allowedRoles.includes(user.role)) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
    };
  }

  return { ok: true, user };
}

/** Requires an authenticated ADMIN session. */
export function requireAdmin(): Promise<AuthResult> {
  return requireRole(['ADMIN']);
}
