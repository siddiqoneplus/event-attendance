import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import { recordAuditLog } from '@/lib/auditLog';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;

    const attendance = await prisma.attendance.findMany({
      where: { eventId: id },
      orderBy: { attendanceTime: 'desc' },
      include: {
        participant: {
          select: {
            id: true,
            rollNumber: true,
            name: true,
            branch: true,
            section: true,
            admissionYear: true,
            academicYear: true,
          }
        }
      }
    });

    return NextResponse.json({ attendance });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}

/**
 * POST /api/admin/events/[id]/attendance
 * Body: { participantId: string, status: 'PRESENT' | 'ABSENT' }
 * Lets an admin manually mark a registered participant PRESENT or ABSENT.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id: eventId } = await params;
    const body = await request.json();
    const participantId = typeof body.participantId === 'string' ? body.participantId.trim() : '';
    const status = body.status === 'PRESENT' || body.status === 'ABSENT' ? body.status : null;

    if (!participantId || !status) {
      return NextResponse.json(
        { error: 'participantId and status (PRESENT or ABSENT) are required.' },
        { status: 400 }
      );
    }

    const link = await prisma.eventParticipant.findUnique({
      where: {
        eventId_participantId: { eventId, participantId },
      },
      select: {
        id: true,
        participant: { select: { name: true, rollNumber: true } },
      },
    });

    if (!link) {
      return NextResponse.json(
        { error: 'Participant is not registered for this event.' },
        { status: 404 }
      );
    }

    if (status === 'PRESENT') {
      const attendance = await prisma.attendance.upsert({
        where: {
          eventId_participantId: { eventId, participantId },
        },
        update: {
          scanStatus: 'PRESENT',
          scannedBy: auth.user.id,
          deviceInfo: 'Admin Manual Override',
          attendanceTime: new Date(),
        },
        create: {
          eventId,
          participantId,
          scannedBy: auth.user.id,
          deviceInfo: 'Admin Manual Override',
          scanStatus: 'PRESENT',
        },
      });
      await recordAuditLog({
        userId: auth.user.id,
        action: 'ATTENDANCE_MANUAL_OVERRIDE',
        eventId,
        details: `Manually marked ${link.participant.name} (${link.participant.rollNumber}) as PRESENT`,
        request,
      });
      return NextResponse.json({ success: true, status: 'PRESENT', attendanceTime: attendance.attendanceTime });
    }

    await prisma.attendance.deleteMany({
      where: { eventId, participantId },
    });
    await recordAuditLog({
      userId: auth.user.id,
      action: 'ATTENDANCE_MANUAL_OVERRIDE',
      eventId,
      details: `Manually marked ${link.participant.name} (${link.participant.rollNumber}) as ABSENT`,
      request,
    });
    return NextResponse.json({ success: true, status: 'ABSENT', attendanceTime: null });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
