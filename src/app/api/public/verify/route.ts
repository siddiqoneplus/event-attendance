import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

interface ParsedCertMeta {
  hasTemplate: boolean;
  allowPublicDownload: boolean;
}

function parseCertMeta(rawValue: string | null | undefined): ParsedCertMeta {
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
              certConfig: true,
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

      let rawConfig: string | null = attendance.event.certConfig ?? null;
      if (!rawConfig) {
        const setting = await prisma.settings.findUnique({
          where: { key: `cert_config_${attendance.event.id}` },
          select: { value: true },
        });
        rawConfig = setting?.value ?? null;
      }
      const meta = parseCertMeta(rawConfig);

      return NextResponse.json({
        mode: 'cert',
        verified: true,
        certificate: {
          attendanceId: attendance.id,
          attendanceTime: attendance.attendanceTime,
          participant: attendance.participant,
          event: {
            id: attendance.event.id,
            eventId: attendance.event.eventId,
            name: attendance.event.name,
            date: attendance.event.date,
            startTime: attendance.event.startTime,
            endTime: attendance.event.endTime,
            venue: attendance.event.venue,
            status: attendance.event.status,
          },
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
            certConfig: true,
          },
        },
      },
    });

    const missingLegacyIds = Array.from(
      new Set(
        attendances
          .filter((a) => !a.event.certConfig)
          .map((a) => a.event.id)
      )
    );
    const certSettings =
      missingLegacyIds.length > 0
        ? await prisma.settings.findMany({
            where: {
              key: { in: missingLegacyIds.map((id) => `cert_config_${id}`) },
            },
            select: { key: true, value: true },
          })
        : [];

    const legacyMap = new Map<string, string>();
    for (const s of certSettings) {
      legacyMap.set(s.key.replace('cert_config_', ''), s.value);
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
        const meta = parseCertMeta(
          a.event.certConfig ?? legacyMap.get(a.event.id)
        );
        return {
          attendanceId: a.id,
          attendanceTime: a.attendanceTime,
          event: {
            id: a.event.id,
            eventId: a.event.eventId,
            name: a.event.name,
            date: a.event.date,
            startTime: a.event.startTime,
            endTime: a.event.endTime,
            venue: a.event.venue,
            status: a.event.status,
          },
          certificateAvailable: meta.hasTemplate && meta.allowPublicDownload,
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
