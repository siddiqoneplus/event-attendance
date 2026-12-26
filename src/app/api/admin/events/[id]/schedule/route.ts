import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import { recordAuditLog } from '@/lib/auditLog';

type Params = { params: Promise<{ id: string }> };

/** GET — returns the current schedule for an event */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await params;
  try {

    const event = await prisma.event.findUnique({
      where: { id },
      select: { scheduledActivateAt: true, scheduledDeactivateAt: true, status: true },
    });

    if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 });
    return NextResponse.json({ schedule: event });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}

/** PATCH — save or clear schedule fields for an event */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await params;
  try {

    const body = await request.json();
    const { scheduledActivateAt, scheduledDeactivateAt } = body;

    const event = await prisma.event.update({
      where: { id },
      data: {
        scheduledActivateAt: scheduledActivateAt ? new Date(scheduledActivateAt) : null,
        scheduledDeactivateAt: scheduledDeactivateAt ? new Date(scheduledDeactivateAt) : null,
      },
      select: { id: true, name: true, status: true, scheduledActivateAt: true, scheduledDeactivateAt: true },
    });

    await recordAuditLog({
      userId: auth.user.id,
      action: 'EVENT_SCHEDULE_UPDATED',
      eventId: id,
      details:
        !scheduledActivateAt && !scheduledDeactivateAt
          ? `Cleared auto-schedule for "${event.name}"`
          : `Updated auto-schedule for "${event.name}"`,
      request,
    });

    return NextResponse.json({ event });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}
