import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import { invalidatePublicEventCache } from '@/lib/publicEventCache';
import { recordAuditLog } from '@/lib/auditLog';

import crypto from 'crypto';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const [participants, attendances] = await Promise.all([
      prisma.eventParticipant.findMany({
        where: { eventId: id },
        include: {
          participant: true,
          team: { select: { id: true, name: true, joinCode: true } },
        }
      }),
      prisma.attendance.findMany({
        where: { eventId: id, scanStatus: 'PRESENT' },
        select: { participantId: true, attendanceTime: true },
      }),
    ]);

    const attMap = new Map(
      attendances.map((a) => [a.participantId, a.attendanceTime])
    );

    return NextResponse.json({
      participants: participants.map((p) => ({
        ...p.participant,
        teamId: p.teamId,
        teamName: p.team?.name ?? null,
        teamRole: p.teamRole ?? null,
        teamJoinCode: p.team?.joinCode ?? null,
        attended: attMap.has(p.participantId),
        attendanceTime: attMap.get(p.participantId) ?? null,
      })),
    });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}

interface CsvParticipant {
  rollNumber: string;
  name: string;
  branch: string | null;
  section: string | null;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const body = await request.json();
    const rawParticipants: CsvParticipant[] = body.participants;
    
    // Sanitize and normalize all incoming participants
    const participants = rawParticipants.map(p => ({
      rollNumber: p.rollNumber.trim().toUpperCase(),
      name: p.name.trim(),
      branch: p.branch?.trim() || null,
      section: p.section?.trim() || null
    })).filter(p => p.rollNumber && p.name);

    let addedCount = 0;
    
    const rollNumbers = participants.map((p: CsvParticipant) => p.rollNumber);

    // 1. Fetch existing participants
    const existingParticipants = await prisma.participant.findMany({
      where: { rollNumber: { in: rollNumbers } }
    });

    const existingRolls = new Set(existingParticipants.map((p: { rollNumber: string }) => p.rollNumber));

    // 2. Identify new participants
    const newParticipantsData = participants
      .filter((p: CsvParticipant) => !existingRolls.has(p.rollNumber))
      .map((p: CsvParticipant) => ({
        rollNumber: p.rollNumber,
        name: p.name,
        branch: p.branch,
        section: p.section,
        qrToken: crypto.randomBytes(16).toString('hex')
      }));

    // 3. Bulk insert new participants
    if (newParticipantsData.length > 0) {
      await prisma.participant.createMany({
        data: newParticipantsData
      });
    }

    // 4. Fetch all participants to get their IDs
    const allParticipants = await prisma.participant.findMany({
      where: { rollNumber: { in: rollNumbers } },
      select: { id: true, rollNumber: true }
    });

    // 5. Fetch existing event links
    const existingLinks = await prisma.eventParticipant.findMany({
      where: {
        eventId: id,
        participantId: { in: allParticipants.map((p: { id: string }) => p.id) }
      },
      select: { participantId: true }
    });

    const existingLinkSet = new Set(existingLinks.map((l: { participantId: string }) => l.participantId));

    // 6. Bulk insert missing event links
    const newLinksData = allParticipants
      .filter((p: { id: string }) => !existingLinkSet.has(p.id))
      .map((p: { id: string }) => ({
        eventId: id,
        participantId: p.id
      }));

    if (newLinksData.length > 0) {
      await prisma.eventParticipant.createMany({
        data: newLinksData
      });
    }
    
    addedCount = newLinksData.length;

    if (addedCount > 0) {
      await recordAuditLog({
        userId: auth.user.id,
        action: 'PARTICIPANTS_ADDED',
        eventId: id,
        details: `Added ${addedCount} participant${addedCount === 1 ? '' : 's'} to event`,
        request,
      });
    }

    return NextResponse.json({ success: true, addedCount });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}

/**
 * DELETE /api/admin/events/[id]/participants?participantId=...
 * Removes a participant from this event (and cleans up their attendance / team membership).
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id: eventId } = await params;
    const { searchParams } = new URL(request.url);
    const participantId = searchParams.get('participantId')?.trim() || '';

    if (!participantId) {
      return NextResponse.json({ error: 'participantId is required.' }, { status: 400 });
    }

    const link = await prisma.eventParticipant.findUnique({
      where: { eventId_participantId: { eventId, participantId } },
      select: {
        id: true,
        teamId: true,
        teamRole: true,
        participant: { select: { name: true, rollNumber: true } },
      },
    });

    if (!link) {
      return NextResponse.json({ error: 'Participant is not in this event.' }, { status: 404 });
    }

    await prisma.attendance.deleteMany({ where: { eventId, participantId } });
    await prisma.eventParticipant.delete({ where: { id: link.id } });

    // Clean up or reassign team leadership if they belonged to a team
    if (link.teamId) {
      const remaining = await prisma.eventParticipant.findMany({
        where: { teamId: link.teamId },
        include: { participant: { select: { rollNumber: true } } },
        orderBy: { id: 'asc' },
      });

      if (remaining.length === 0) {
        await prisma.team.deleteMany({ where: { id: link.teamId } });
      } else if (link.teamRole === 'LEADER') {
        const nextLeader = remaining[0];
        await prisma.eventParticipant.update({
          where: { id: nextLeader.id },
          data: { teamRole: 'LEADER' },
        });
        await prisma.team.update({
          where: { id: link.teamId },
          data: { leaderRollNumber: nextLeader.participant.rollNumber },
        });
      }
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { eventId: true },
    });
    invalidatePublicEventCache(eventId, event?.eventId);

    await recordAuditLog({
      userId: auth.user.id,
      action: 'PARTICIPANT_REMOVED',
      eventId,
      details: `Removed ${link.participant.name} (${link.participant.rollNumber}) from event`,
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
