import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';

/** GET /api/employee/events/[id] — returns minimal event metadata for the QR scanner */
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
      },
    });

    if (!event) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 });
    }

    return NextResponse.json({ event });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
