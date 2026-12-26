import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import { recordAuditLog } from '@/lib/auditLog';

// GET: returns event info + all present attendees + this event's own certConfig
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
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
        date: true,
        venue: true,
        certConfig: true,
      },
    });
    if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 });

    // Fetch all attendees marked present and their team memberships for this event
    const [attendance, teamLinks] = await Promise.all([
      prisma.attendance.findMany({
        where: { eventId: id, scanStatus: 'PRESENT' },
        include: {
          participant: {
            select: { id: true, rollNumber: true, name: true, branch: true, section: true }
          }
        },
        orderBy: { participant: { name: 'asc' } }
      }),
      prisma.eventParticipant.findMany({
        where: { eventId: id, teamId: { not: null } },
        select: {
          participantId: true,
          team: { select: { name: true } },
        },
      }),
    ]);

    const teamMap = new Map<string, string>();
    for (const link of teamLinks) {
      if (link.team?.name) teamMap.set(link.participantId, link.team.name);
    }

    // Prefer per-event event.certConfig; fall back to per-event Settings key if migrated
    let rawConfig: string | null = event.certConfig ?? null;
    if (!rawConfig) {
      const legacyConfig = await prisma.settings.findUnique({
        where: { key: `cert_config_${id}` },
        select: { value: true },
      });
      rawConfig = legacyConfig?.value ?? null;
    }

    return NextResponse.json({
      event: {
        id: event.id,
        eventId: event.eventId,
        name: event.name,
        date: event.date,
        venue: event.venue,
      },
      presentCount: attendance.length,
      attendees: attendance.map(a => ({
        ...a.participant,
        attendanceId: a.id,
        teamName: teamMap.get(a.participant.id) ?? null,
      })),
      certConfig: rawConfig ? JSON.parse(rawConfig) : null
    });

  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}

// POST: save certificate config directly on this Event (1 certificate config per 1 event)
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const config = await request.json();

    const updated = await prisma.event.update({
      where: { id },
      data: { certConfig: JSON.stringify(config) },
      select: { name: true, eventId: true },
    });

    // Clean up any legacy Settings key for this event so event.certConfig is single source of truth
    await prisma.settings.deleteMany({ where: { key: `cert_config_${id}` } });

    await recordAuditLog({
      userId: auth.user.id,
      action: 'CERTIFICATE_CONFIG_SAVED',
      eventId: id,
      details: `Saved certificate template & layout for "${updated.name}" (${updated.eventId})`,
      request,
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}

// DELETE: remove/reset certificate config for this single event only
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;

    const updated = await prisma.event.update({
      where: { id },
      data: { certConfig: null },
      select: { name: true, eventId: true },
    });
    await prisma.settings.deleteMany({ where: { key: `cert_config_${id}` } });

    await recordAuditLog({
      userId: auth.user.id,
      action: 'CERTIFICATE_CONFIG_REMOVED',
      eventId: id,
      details: `Removed certificate template for "${updated.name}" (${updated.eventId})`,
      request,
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}
