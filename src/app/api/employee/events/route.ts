import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';

/** GET /api/employee/events — returns ACTIVE events for authorized scanners */
export async function GET() {
  const auth = await requireRole(['EMPLOYEE', 'ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const events = await prisma.event.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        eventId: true,
        name: true,
        date: true,
        startTime: true,
        endTime: true,
        venue: true,
        status: true,
      },
    });
    return NextResponse.json({ events });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
