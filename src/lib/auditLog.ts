import { prisma } from '@/lib/prisma';

export interface AuditLogInput {
  userId?: string | null;
  action: string;
  eventId?: string | null;
  details?: string | null;
  request?: Request;
}

export function extractIpAddress(request?: Request): string | null {
  if (!request) return null;
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  return realIp || null;
}

/**
 * Persists an audit trail entry in MongoDB without failing the caller if logging errors.
 */
export async function recordAuditLog({
  userId = null,
  action,
  eventId = null,
  details = null,
  request,
}: AuditLogInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        userId,
        action,
        eventId,
        details,
        ipAddress: extractIpAddress(request),
      },
    });
  } catch (err) {
    console.error('[AuditLog] Failed to record entry:', err);
  }
}
