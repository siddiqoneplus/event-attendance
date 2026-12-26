import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';

/** GET /api/employee/events/[id] — returns minimal event metadata if employee is allowed */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['EMPLOYEE', 'ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const event = await prisma.event.findUnique({
      where: { id },
      select: {
        id: true,
        eventId: true,
        name: true,
        status: true,
        restrictVolunteers: true,
        volunteers: {
          where: { userId: auth.user.id },
          select: { gateName: true },
        },
      },
    });

    if (!event) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 });
    }

    const assignment = event.volunteers[0] ?? null;
    if (
      auth.user.role === 'EMPLOYEE' &&
      event.restrictVolunteers &&
      !assignment
    ) {
      return NextResponse.json(
        { error: 'You are not assigned to scan for this event.' },
        { status: 403 }
      );
    }

    return NextResponse.json({
      event: {
        id: event.id,
        eventId: event.eventId,
        name: event.name,
        status: event.status,
        gateName: assignment?.gateName ?? null,
      },
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
