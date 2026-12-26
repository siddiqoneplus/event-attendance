import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import { invalidatePublicEventCache } from '@/lib/publicEventCache';
import { recordAuditLog } from '@/lib/auditLog';

type Params = { params: Promise<{ id: string }> };

function isUniqueError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

/** GET /api/admin/events/[id]/teams — lists all teams and their members */
export async function GET(_request: Request, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id: eventId } = await params;

    const [teams, attendances] = await Promise.all([
      prisma.team.findMany({
        where: { eventId },
        orderBy: { createdAt: 'desc' },
        include: {
          members: {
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
            },
          },
        },
      }),
      prisma.attendance.findMany({
        where: { eventId, scanStatus: 'PRESENT' },
        select: { participantId: true },
      }),
    ]);

    const presentSet = new Set(attendances.map((a) => a.participantId));

    return NextResponse.json({
      teams: teams.map((t) => ({
        id: t.id,
        name: t.name,
        joinCode: t.joinCode,
        leaderRollNumber: t.leaderRollNumber,
        createdAt: t.createdAt,
        members: t.members.map((m) => ({
          linkId: m.id,
          id: m.participant.id,
          rollNumber: m.participant.rollNumber,
          name: m.participant.name,
          branch: m.participant.branch,
          section: m.participant.section,
          teamRole: m.teamRole || 'MEMBER',
          attended: presentSet.has(m.participant.id),
        })),
      })),
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/admin/events/[id]/teams
 * Body: { teamId: string, name?: string, leaderParticipantId?: string, removeParticipantId?: string, addParticipantId?: string }
 */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id: eventId } = await params;
    const body = await request.json();
    const teamId = typeof body.teamId === 'string' ? body.teamId.trim() : '';

    if (!teamId) {
      return NextResponse.json({ error: 'teamId is required.' }, { status: 400 });
    }

    const team = await prisma.team.findFirst({
      where: { id: teamId, eventId },
      select: { id: true, name: true },
    });

    if (!team) {
      return NextResponse.json({ error: 'Team not found for this event.' }, { status: 404 });
    }

    const changeNotes: string[] = [];

    // 1. Rename team
    if (typeof body.name === 'string') {
      const trimmedName = body.name.trim();
      if (!trimmedName || trimmedName.length > 60) {
        return NextResponse.json(
          { error: 'Team name must be between 1 and 60 characters.' },
          { status: 400 }
        );
      }
      try {
        await prisma.team.update({
          where: { id: teamId },
          data: { name: trimmedName },
        });
        changeNotes.push(`renamed "${team.name}" → "${trimmedName}"`);
      } catch (err) {
        if (isUniqueError(err)) {
          return NextResponse.json(
            { error: `Team name "${trimmedName}" already exists for this event.` },
            { status: 409 }
          );
        }
        throw err;
      }
    }

    // 2. Promote a member to Leader
    if (typeof body.leaderParticipantId === 'string' && body.leaderParticipantId.trim()) {
      const leaderId = body.leaderParticipantId.trim();
      const targetLink = await prisma.eventParticipant.findFirst({
        where: { eventId, teamId, participantId: leaderId },
        include: { participant: { select: { rollNumber: true, name: true } } },
      });

      if (!targetLink) {
        return NextResponse.json(
          { error: 'Selected student is not a member of this team.' },
          { status: 404 }
        );
      }

      await prisma.eventParticipant.updateMany({
        where: { teamId },
        data: { teamRole: 'MEMBER' },
      });
      await prisma.eventParticipant.update({
        where: { id: targetLink.id },
        data: { teamRole: 'LEADER' },
      });
      await prisma.team.update({
        where: { id: teamId },
        data: { leaderRollNumber: targetLink.participant.rollNumber },
      });
      changeNotes.push(`promoted ${targetLink.participant.name} (${targetLink.participant.rollNumber}) to leader`);
    }

    // 3. Remove a member from this team (keep in event as individual)
    if (typeof body.removeParticipantId === 'string' && body.removeParticipantId.trim()) {
      const removeId = body.removeParticipantId.trim();
      const targetLink = await prisma.eventParticipant.findFirst({
        where: { eventId, teamId, participantId: removeId },
        select: { id: true, teamRole: true, participant: { select: { rollNumber: true } } },
      });

      if (!targetLink) {
        return NextResponse.json(
          { error: 'Member not found in this team.' },
          { status: 404 }
        );
      }

      await prisma.eventParticipant.update({
        where: { id: targetLink.id },
        data: { teamId: null, teamRole: null },
      });
      changeNotes.push(`removed ${targetLink.participant.rollNumber} from team`);

      const remaining = await prisma.eventParticipant.findMany({
        where: { teamId },
        include: { participant: { select: { rollNumber: true } } },
        orderBy: { id: 'asc' },
      });

      if (remaining.length === 0) {
        await prisma.team.deleteMany({ where: { id: teamId } });
      } else if (targetLink.teamRole === 'LEADER') {
        const nextLeader = remaining[0];
        await prisma.eventParticipant.update({
          where: { id: nextLeader.id },
          data: { teamRole: 'LEADER' },
        });
        await prisma.team.update({
          where: { id: teamId },
          data: { leaderRollNumber: nextLeader.participant.rollNumber },
        });
      }
    }

    // 4. Add an existing event participant into this team
    if (typeof body.addParticipantId === 'string' && body.addParticipantId.trim()) {
      const addId = body.addParticipantId.trim();
      const targetLink = await prisma.eventParticipant.findUnique({
        where: { eventId_participantId: { eventId, participantId: addId } },
        select: { id: true, teamId: true, participant: { select: { rollNumber: true } } },
      });

      if (!targetLink) {
        return NextResponse.json(
          { error: 'Participant is not registered for this event.' },
          { status: 404 }
        );
      }
      if (targetLink.teamId && targetLink.teamId !== teamId) {
        return NextResponse.json(
          { error: 'Participant already belongs to another team.' },
          { status: 409 }
        );
      }

      await prisma.eventParticipant.update({
        where: { id: targetLink.id },
        data: { teamId, teamRole: 'MEMBER' },
      });
      changeNotes.push(`added ${targetLink.participant.rollNumber} to team`);
    }

    invalidatePublicEventCache(eventId);
    if (changeNotes.length > 0) {
      await recordAuditLog({
        userId: auth.user.id,
        action: 'TEAM_UPDATED',
        eventId,
        details: `Team "${team.name}": ${changeNotes.join('; ')}`,
        request,
      });
    }
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/admin/events/[id]/teams?teamId=...&mode=dissolve|remove_all
 * - dissolve: unlinks members so they remain registered individually, then deletes the team.
 * - remove_all: removes all members & their attendance from this event, then deletes the team.
 */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id: eventId } = await params;
    const { searchParams } = new URL(request.url);
    const teamId = searchParams.get('teamId')?.trim() || '';
    const mode = searchParams.get('mode') === 'remove_all' ? 'remove_all' : 'dissolve';

    if (!teamId) {
      return NextResponse.json({ error: 'teamId is required.' }, { status: 400 });
    }

    const team = await prisma.team.findFirst({
      where: { id: teamId, eventId },
      select: { id: true, name: true },
    });

    if (!team) {
      return NextResponse.json({ error: 'Team not found for this event.' }, { status: 404 });
    }

    if (mode === 'remove_all') {
      const members = await prisma.eventParticipant.findMany({
        where: { eventId, teamId },
        select: { participantId: true },
      });
      const memberIds = members.map((m) => m.participantId);
      if (memberIds.length > 0) {
        await prisma.attendance.deleteMany({
          where: { eventId, participantId: { in: memberIds } },
        });
        await prisma.eventParticipant.deleteMany({
          where: { eventId, teamId },
        });
      }
    } else {
      await prisma.eventParticipant.updateMany({
        where: { eventId, teamId },
        data: { teamId: null, teamRole: null },
      });
    }

    await prisma.team.delete({ where: { id: teamId } });

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { eventId: true },
    });
    invalidatePublicEventCache(eventId, event?.eventId);

    await recordAuditLog({
      userId: auth.user.id,
      action: mode === 'remove_all' ? 'TEAM_DELETED' : 'TEAM_DISSOLVED',
      eventId,
      details:
        mode === 'remove_all'
          ? `Deleted team "${team.name}" and removed all its members from event`
          : `Dissolved team "${team.name}" (members kept individually)`,
      request,
    });

    return NextResponse.json({ success: true, mode });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
