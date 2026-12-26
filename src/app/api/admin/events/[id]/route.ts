import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import { recordAuditLog } from '@/lib/auditLog';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const event = await prisma.event.findUnique({
      where: { id },
      select: {
        id: true,
        eventId: true,
        name: true,
        description: true,
        date: true,
        startTime: true,
        endTime: true,
        venue: true,
        status: true,
        createdBy: true,
        createdAt: true,
        scheduledActivateAt: true,
        scheduledDeactivateAt: true,
        registrationOpen: true,
        registrationMode: true,
        minTeamSize: true,
        maxTeamSize: true,
        maxParticipants: true,
        maxTeams: true,
        allowedBranches: true,
        registrationDeadline: true,
        restrictVolunteers: true,
        _count: {
          select: { participants: true, attendance: true, teams: true, volunteers: true }
        }
      }
    });

    if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 });

    return NextResponse.json({ event });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const data = await request.json();
    
    // Only update fields that are explicitly provided
    const updateData: Record<string, unknown> = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.date !== undefined) updateData.date = data.date;
    if (data.startTime !== undefined) updateData.startTime = data.startTime;
    if (data.endTime !== undefined) updateData.endTime = data.endTime;
    if (data.venue !== undefined) updateData.venue = data.venue;
    if (data.status !== undefined) updateData.status = data.status;
    
    const existing = await prisma.event.findUnique({
      where: { id },
      select: { name: true, eventId: true, status: true },
    });

    const event = await prisma.event.update({
      where: { id },
      data: updateData
    });

    const action =
      data.status !== undefined && existing && existing.status !== data.status
        ? 'EVENT_STATUS_CHANGED'
        : 'EVENT_UPDATED';
    const detail =
      action === 'EVENT_STATUS_CHANGED' && existing
        ? `Changed status of "${event.name}" (${event.eventId}): ${existing.status} → ${event.status}`
        : `Updated event "${event.name}" (${event.eventId})`;

    await recordAuditLog({
      userId: auth.user.id,
      action,
      eventId: id,
      details: detail,
      request,
    });

    return NextResponse.json({ event });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;

    const existing = await prisma.event.findUnique({
      where: { id },
      select: { name: true, eventId: true },
    });

    // Manually cascade: delete related records first (MongoDB onDelete: NoAction)
    await prisma.attendance.deleteMany({ where: { eventId: id } });
    await prisma.eventParticipant.deleteMany({ where: { eventId: id } });
    await prisma.team.deleteMany({ where: { eventId: id } });
    await prisma.eventVolunteer.deleteMany({ where: { eventId: id } });
    // Delete saved certificate config if any
    await prisma.settings.deleteMany({ where: { key: `cert_config_${id}` } });

    await prisma.event.delete({ where: { id } });

    await recordAuditLog({
      userId: auth.user.id,
      action: 'EVENT_DELETED',
      eventId: id,
      details: existing
        ? `Permanently deleted event "${existing.name}" (${existing.eventId})`
        : `Permanently deleted event ${id}`,
      request,
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}
