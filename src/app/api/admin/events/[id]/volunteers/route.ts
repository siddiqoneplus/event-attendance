import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import { recordAuditLog } from '@/lib/auditLog';

type Params = { params: Promise<{ id: string }> };

/** GET /api/admin/events/[id]/volunteers — list assigned volunteers + all active staff */
export async function GET(_request: Request, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id: eventId } = await params;

    const [event, assignments, users] = await Promise.all([
      prisma.event.findUnique({
        where: { id: eventId },
        select: { id: true, restrictVolunteers: true },
      }),
      prisma.eventVolunteer.findMany({
        where: { eventId },
        orderBy: { assignedAt: 'asc' },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              username: true,
              email: true,
              role: true,
              status: true,
            },
          },
        },
      }),
      prisma.user.findMany({
        where: { status: 'ACTIVE' },
        orderBy: [{ role: 'desc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          username: true,
          role: true,
          status: true,
        },
      }),
    ]);

    if (!event) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 });
    }

    return NextResponse.json({
      restrictVolunteers: event.restrictVolunteers,
      volunteers: assignments.map((a) => ({
        id: a.id,
        userId: a.userId,
        gateName: a.gateName,
        assignedAt: a.assignedAt,
        user: a.user,
      })),
      availableUsers: users,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

/** POST /api/admin/events/[id]/volunteers — assign or update volunteer + gateName */
export async function POST(request: Request, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id: eventId } = await params;
    const body = await request.json();
    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    const gateName =
      typeof body.gateName === 'string' && body.gateName.trim()
        ? body.gateName.trim()
        : null;
    const enableRestriction = body.enableRestriction !== false;

    if (!userId) {
      return NextResponse.json({ error: 'userId is required.' }, { status: 400 });
    }

    const [event, user] = await Promise.all([
      prisma.event.findUnique({ where: { id: eventId }, select: { id: true, restrictVolunteers: true } }),
      prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, username: true } }),
    ]);

    if (!event) {
      return NextResponse.json({ error: 'Event not found.' }, { status: 404 });
    }
    if (!user) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    }

    const assignment = await prisma.eventVolunteer.upsert({
      where: { eventId_userId: { eventId, userId } },
      update: { gateName },
      create: { eventId, userId, gateName },
    });

    if (enableRestriction && !event.restrictVolunteers) {
      await prisma.event.update({
        where: { id: eventId },
        data: { restrictVolunteers: true },
      });
    }

    await recordAuditLog({
      userId: auth.user.id,
      action: 'VOLUNTEER_ASSIGNED',
      eventId,
      details: `Assigned ${user.name} (@${user.username})${gateName ? ` to gate "${gateName}"` : ''}`,
      request,
    });

    return NextResponse.json({ success: true, assignment }, { status: 201 });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

/** PATCH /api/admin/events/[id]/volunteers — toggle restrictVolunteers */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id: eventId } = await params;
    const body = await request.json();

    const event = await prisma.event.update({
      where: { id: eventId },
      data: { restrictVolunteers: Boolean(body.restrictVolunteers) },
      select: { id: true, restrictVolunteers: true },
    });

    await recordAuditLog({
      userId: auth.user.id,
      action: 'VOLUNTEER_RESTRICTION_TOGGLED',
      eventId,
      details: `${event.restrictVolunteers ? 'Restricted' : 'Opened'} event scanning to ${event.restrictVolunteers ? 'assigned volunteers only' : 'all active staff'}`,
      request,
    });

    return NextResponse.json({ event });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

/** DELETE /api/admin/events/[id]/volunteers?userId=... — remove volunteer assignment */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id: eventId } = await params;
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get('userId')?.trim() || '';

    if (!userId) {
      return NextResponse.json({ error: 'userId is required.' }, { status: 400 });
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, username: true },
    });

    await prisma.eventVolunteer.deleteMany({
      where: { eventId, userId },
    });

    await recordAuditLog({
      userId: auth.user.id,
      action: 'VOLUNTEER_REMOVED',
      eventId,
      details: targetUser
        ? `Removed volunteer ${targetUser.name} (@${targetUser.username}) from event`
        : `Removed volunteer ${userId} from event`,
      request,
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
