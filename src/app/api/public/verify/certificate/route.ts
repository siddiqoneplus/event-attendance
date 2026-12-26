import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

/** GET /api/public/verify/certificate?cert=<attendanceId> — returns template + details for PNG rendering */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const certId = searchParams.get('cert')?.trim();

    if (!certId) {
      return NextResponse.json(
        { error: 'Certificate ID is required.' },
        { status: 400 }
      );
    }

    const attendance = await prisma.attendance.findFirst({
      where: { id: certId, scanStatus: 'PRESENT' },
      include: {
        participant: {
          select: {
            id: true,
            rollNumber: true,
            name: true,
            branch: true,
            section: true,
          },
        },
        event: {
          select: {
            id: true,
            eventId: true,
            name: true,
            date: true,
            venue: true,
            certConfig: true,
          },
        },
      },
    });

    if (!attendance) {
      return NextResponse.json(
        { error: 'Verified attendance record not found.' },
        { status: 404 }
      );
    }

    const [legacyConfig, eventLink] = await Promise.all([
      attendance.event.certConfig
        ? Promise.resolve(null)
        : prisma.settings.findUnique({
            where: { key: `cert_config_${attendance.event.id}` },
            select: { value: true },
          }),
      prisma.eventParticipant.findUnique({
        where: {
          eventId_participantId: {
            eventId: attendance.event.id,
            participantId: attendance.participant.id,
          },
        },
        select: { team: { select: { name: true } } },
      }),
    ]);

    const rawConfig = attendance.event.certConfig ?? legacyConfig?.value ?? null;
    if (!rawConfig) {
      return NextResponse.json(
        { error: 'Certificate template has not been configured for this event yet.' },
        { status: 404 }
      );
    }

    const certConfig = JSON.parse(rawConfig) as {
      templateBase64?: string | null;
      allowPublicDownload?: boolean;
    };

    if (!certConfig.templateBase64) {
      return NextResponse.json(
        { error: 'Certificate template image is missing for this event.' },
        { status: 404 }
      );
    }

    if (certConfig.allowPublicDownload === false) {
      return NextResponse.json(
        { error: 'Public self-download is disabled by the organizer for this event.' },
        { status: 403 }
      );
    }

    return NextResponse.json({
      attendanceId: attendance.id,
      attendee: {
        ...attendance.participant,
        teamName: eventLink?.team?.name ?? null,
      },
      event: {
        id: attendance.event.id,
        eventId: attendance.event.eventId,
        name: attendance.event.name,
        date: attendance.event.date,
        venue: attendance.event.venue,
      },
      certConfig,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
