import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';

/** GET /api/employee/events — returns ACTIVE events authorized for this employee/admin */
export async function GET() {
  const auth = await requireRole(['EMPLOYEE', 'ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const isAdmin = auth.user.role === 'ADMIN';

    const events = await prisma.event.findMany({
      where: isAdmin
        ? { status: 'ACTIVE' }
        : {
            status: 'ACTIVE',
            OR: [
              { restrictVolunteers: false },
              { volunteers: { some: { userId: auth.user.id } } },
            ],
          },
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
        restrictVolunteers: true,
        volunteers: {
          where: { userId: auth.user.id },
          select: { gateName: true },
        },
      },
    });

    return NextResponse.json({
      events: events.map((ev) => ({
        id: ev.id,
        eventId: ev.eventId,
        name: ev.name,
        date: ev.date,
        startTime: ev.startTime,
        endTime: ev.endTime,
        venue: ev.venue,
        status: ev.status,
        restrictVolunteers: ev.restrictVolunteers,
        gateName: ev.volunteers[0]?.gateName ?? null,
      })),
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
