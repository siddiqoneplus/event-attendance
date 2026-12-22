import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { findPublicEvent } from '@/lib/registrationHelpers';

type Params = { params: Promise<{ eventId: string }> };

/** GET /api/public/register/[eventId]/team?code=ABC123 — look up team details by joinCode */
export async function GET(request: Request, { params }: Params) {
  try {
    const { eventId } = await params;
    const { searchParams } = new URL(request.url);
    const code = searchParams.get('code')?.trim().toUpperCase();

    if (!code) {
      return NextResponse.json(
        { error: 'Team join code is required.' },
        { status: 400 }
      );
    }

    const event = await findPublicEvent(eventId);
    if (!event) {
      return NextResponse.json({ error: 'Event not found.' }, { status: 404 });
    }

    const team = await prisma.team.findUnique({
      where: { eventId_joinCode: { eventId: event.id, joinCode: code } },
      include: {
        members: {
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
          },
        },
      },
    });

    if (!team) {
      return NextResponse.json(
        { error: 'No team found with that invite code for this event.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      team: {
        id: team.id,
        name: team.name,
        joinCode: team.joinCode,
        leaderRollNumber: team.leaderRollNumber,
        memberCount: team.members.length,
        maxTeamSize: event.maxTeamSize,
        isFull: team.members.length >= event.maxTeamSize,
        members: team.members.map((m) => ({
          ...m.participant,
          teamRole: m.teamRole || 'MEMBER',
        })),
      },
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
