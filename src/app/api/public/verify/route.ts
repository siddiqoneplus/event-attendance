import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

interface ParsedCertMeta {
  hasTemplate: boolean;
  allowPublicDownload: boolean;
}

function parseCertMeta(rawValue: string | undefined): ParsedCertMeta {
  if (!rawValue) return { hasTemplate: false, allowPublicDownload: false };
  try {
    const parsed = JSON.parse(rawValue) as {
      templateBase64?: string | null;
      allowPublicDownload?: boolean;
    };
    const hasTemplate = Boolean(parsed.templateBase64);
    const allowPublicDownload = parsed.allowPublicDownload !== false;
    return { hasTemplate, allowPublicDownload };
  } catch {
    return { hasTemplate: false, allowPublicDownload: false };
  }
}

/** GET /api/public/verify?cert=<attendanceId> | ?roll=<rollNumber> */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const certId = searchParams.get('cert')?.trim();
    const roll = searchParams.get('roll')?.trim().toUpperCase();

    if (!certId && !roll) {
      return NextResponse.json(
        { error: 'Provide either a certificate ID (?cert=) or roll number (?roll=).' },
        { status: 400 }
      );
    }

    if (certId) {
      const attendance = await prisma.attendance.findFirst({
        where: { id: certId, scanStatus: 'PRESENT' },
        include: {
          participant: {
            select: {
              rollNumber: true,
              name: true,
              branch: true,
              section: true,
              academicYear: true,
            },
          },
          event: {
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
          },
        },
      });

      if (!attendance) {
        return NextResponse.json(
          { verified: false, error: 'Certificate record not found or not marked present.' },
          { status: 404 }
        );
      }

      const setting = await prisma.settings.findUnique({
        where: { key: `cert_config_${attendance.event.id}` },
        select: { value: true },
      });
      const meta = parseCertMeta(setting?.value);

      return NextResponse.json({
        mode: 'cert',
        verified: true,
        certificate: {
          attendanceId: attendance.id,
          attendanceTime: attendance.attendanceTime,
          participant: attendance.participant,
          event: attendance.event,
          certificateAvailable: meta.hasTemplate && meta.allowPublicDownload,
        },
      });
    }

    // Lookup by roll number
    const participant = await prisma.participant.findUnique({
      where: { rollNumber: roll },
      select: {
        id: true,
        rollNumber: true,
        name: true,
        branch: true,
        section: true,
        academicYear: true,
      },
    });

    if (!participant) {
      return NextResponse.json(
        { error: 'No participant found with that roll number.' },
        { status: 404 }
      );
    }

    const attendances = await prisma.attendance.findMany({
      where: { participantId: participant.id, scanStatus: 'PRESENT' },
      orderBy: { attendanceTime: 'desc' },
      include: {
        event: {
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
        },
      },
    });

    const uniqueEventIds = Array.from(new Set(attendances.map((a) => a.event.id)));
    const certSettings =
      uniqueEventIds.length > 0
        ? await prisma.settings.findMany({
            where: {
              key: { in: uniqueEventIds.map((id) => `cert_config_${id}`) },
            },
            select: { key: true, value: true },
          })
        : [];

    const metaMap = new Map<string, ParsedCertMeta>();
    for (const s of certSettings) {
      metaMap.set(s.key.replace('cert_config_', ''), parseCertMeta(s.value));
    }

    return NextResponse.json({
      mode: 'roll',
      participant: {
        rollNumber: participant.rollNumber,
        name: participant.name,
        branch: participant.branch,
        section: participant.section,
        academicYear: participant.academicYear,
      },
      records: attendances.map((a) => {
        const meta = metaMap.get(a.event.id);
        return {
          attendanceId: a.id,
          attendanceTime: a.attendanceTime,
          event: a.event,
          certificateAvailable: Boolean(meta?.hasTemplate && meta?.allowPublicDownload),
        };
      }),
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
