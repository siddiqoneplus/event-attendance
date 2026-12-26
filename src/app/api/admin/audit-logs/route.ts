import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';

/**
 * GET /api/admin/audit-logs?action=...&search=...&page=1&limit=50
 * Returns paginated audit logs enriched with actor (User) and Event names.
 */
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const actionFilter = searchParams.get('action')?.trim() || '';
    const search = searchParams.get('search')?.trim() || '';
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const limit = Math.min(200, Math.max(10, Number(searchParams.get('limit')) || 50));
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    if (actionFilter) {
      where.action = actionFilter;
    }
    if (search) {
      where.OR = [
        { action: { contains: search, mode: 'insensitive' } },
        { details: { contains: search, mode: 'insensitive' } },
        { ipAddress: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [logs, total, actionRows] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { timestamp: 'desc' },
        skip,
        take: limit,
      }),
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        distinct: ['action'],
        select: { action: true },
        orderBy: { action: 'asc' },
      }),
    ]);

    const userIds = Array.from(
      new Set(logs.map((l) => l.userId).filter((v): v is string => Boolean(v)))
    );
    const eventIds = Array.from(
      new Set(logs.map((l) => l.eventId).filter((v): v is string => Boolean(v)))
    );

    const [users, events] = await Promise.all([
      userIds.length > 0
        ? prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, name: true, username: true, role: true },
          })
        : [],
      eventIds.length > 0
        ? prisma.event.findMany({
            where: { id: { in: eventIds } },
            select: { id: true, eventId: true, name: true },
          })
        : [],
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const eventMap = new Map(events.map((e) => [e.id, e]));

    return NextResponse.json({
      logs: logs.map((l) => ({
        ...l,
        actor: l.userId ? userMap.get(l.userId) ?? null : null,
        event: l.eventId ? eventMap.get(l.eventId) ?? null : null,
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      actions: actionRows.map((a) => a.action),
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
