import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCachedRollNumberConfig } from '@/lib/rollNumberCache';
import {
  getPublicEventWithCoalescing,
  invalidatePublicEventCache,
  withEventCapacityLock,
} from '@/lib/publicEventCache';
import {
  findPublicEvent,
  getRegistrationClosedReason,
  validateAndPrepareMember,
  upsertParticipantRecord,
  generateUniqueJoinCode,
  isUniqueConstraintError,
  type PreparedMember,
  type SafeParticipant,
} from '@/lib/registrationHelpers';

type Params = { params: Promise<{ eventId: string }> };

function toPublicMemberResponse(p: SafeParticipant, teamRole?: string | null) {
  return {
    rollNumber: p.rollNumber,
    name: p.name,
    branch: p.branch,
    section: p.section,
    academicYear: p.academicYear,
    ...(teamRole ? { teamRole } : {}),
  };
}

/** GET — public event details and registration status */
export async function GET(_request: Request, { params }: Params) {
  try {
    const { eventId } = await params;
    const [event, rollNumberConfig] = await Promise.all([
      getPublicEventWithCoalescing(eventId, () => findPublicEvent(eventId)),
      getCachedRollNumberConfig(),
    ]);

    if (!event) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 });
    }

    const closedReason = getRegistrationClosedReason(event);

    return NextResponse.json({
      event: {
        id: event.id,
        eventId: event.eventId,
        name: event.name,
        description: event.description,
        date: event.date,
        startTime: event.startTime,
        endTime: event.endTime,
        venue: event.venue,
        status: event.status,
        registrationOpen: event.registrationOpen,
        registrationMode: event.registrationMode,
        minTeamSize: event.minTeamSize,
        maxTeamSize: event.maxTeamSize,
        maxParticipants: event.maxParticipants,
        maxTeams: event.maxTeams,
        allowedBranches: event.allowedBranches,
        registrationDeadline: event.registrationDeadline,
        registeredCount: event._count.participants,
        teamCount: event._count.teams,
        closedReason,
      },
      rollNumberConfig,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

/** POST — individual registration, create team (Option A/B), or join team (Option B) */
export async function POST(request: Request, { params }: Params) {
  try {
    const { eventId } = await params;
    const body = await request.json();
    const action: 'individual' | 'create_team' | 'join_team' =
      body.action === 'create_team' || body.action === 'join_team'
        ? body.action
        : 'individual';

    const [event, rollConfig] = await Promise.all([
      findPublicEvent(eventId),
      getCachedRollNumberConfig(),
    ]);

    if (!event) {
      return NextResponse.json({ error: 'Event not found.' }, { status: 404 });
    }

    // ─── Mode / event status checks ───────────────────────────────
    if (event.status === 'CANCELLED') {
      return NextResponse.json({ error: 'This event has been cancelled.' }, { status: 400 });
    }
    if (event.status === 'COMPLETED') {
      return NextResponse.json({ error: 'This event has already ended.' }, { status: 400 });
    }
    if (!event.registrationOpen) {
      return NextResponse.json(
        { error: 'Self-registration is currently closed for this event.' },
        { status: 403 }
      );
    }
    if (event.registrationDeadline && new Date() > event.registrationDeadline) {
      return NextResponse.json(
        { error: 'The registration deadline has passed.' },
        { status: 400 }
      );
    }

    // ═════════════════════════════════════════════════════════════
    // 1. INDIVIDUAL REGISTRATION
    // ═════════════════════════════════════════════════════════════
    if (action === 'individual') {
      if (event.registrationMode === 'TEAM') {
        return NextResponse.json(
          { error: 'This event only accepts team registrations.' },
          { status: 400 }
        );
      }

      const prep = validateAndPrepareMember(body, rollConfig, event.allowedBranches);
      if (!prep.ok) {
        return NextResponse.json({ error: prep.error }, { status: 400 });
      }
      const member = prep.member;

      const existing = await prisma.participant.findUnique({
        where: { rollNumber: member.rollNumber },
        include: {
          events: { where: { eventId: event.id }, select: { id: true } },
        },
      });

      if (existing && existing.events.length > 0) {
        return NextResponse.json({
          success: true,
          alreadyRegistered: true,
          message: 'You are already registered for this event.',
          participant: toPublicMemberResponse(existing),
        });
      }

      const participant = existing || (await upsertParticipantRecord(member));

      const createLink = async (): Promise<'created' | 'duplicate' | 'full'> => {
        if (event.maxParticipants !== null) {
          const count = await prisma.eventParticipant.count({
            where: { eventId: event.id },
          });
          if (count >= event.maxParticipants) return 'full';
        }

        let createdId: string;
        try {
          const created = await prisma.eventParticipant.create({
            data: { eventId: event.id, participantId: participant.id },
            select: { id: true },
          });
          createdId = created.id;
        } catch (err) {
          if (isUniqueConstraintError(err)) return 'duplicate';
          throw err;
        }

        if (event.maxParticipants !== null) {
          const allowed = await prisma.eventParticipant.findMany({
            where: { eventId: event.id },
            orderBy: { id: 'asc' },
            take: event.maxParticipants,
            select: { id: true },
          });
          if (
            allowed.length >= event.maxParticipants &&
            !allowed.some((r) => r.id === createdId)
          ) {
            await prisma.eventParticipant.deleteMany({ where: { id: createdId } });
            return 'full';
          }
        }
        return 'created';
      };

      const outcome =
        event.maxParticipants !== null
          ? await withEventCapacityLock(event.id, createLink)
          : await createLink();

      if (outcome === 'full') {
        return NextResponse.json(
          { error: 'Sorry, this event has reached full capacity.' },
          { status: 409 }
        );
      }
      if (outcome === 'duplicate') {
        return NextResponse.json({
          success: true,
          alreadyRegistered: true,
          message: 'You are already registered for this event.',
          participant: toPublicMemberResponse(participant),
        });
      }

      invalidatePublicEventCache(event.eventId, event.id, eventId);
      return NextResponse.json(
        {
          success: true,
          alreadyRegistered: false,
          message: 'Registration confirmed!',
          participant: toPublicMemberResponse(participant),
        },
        { status: 201 }
      );
    }

    // ═════════════════════════════════════════════════════════════
    // 2. CREATE TEAM (Option A: full roster, or Option B: leader opens team)
    // ═════════════════════════════════════════════════════════════
    if (action === 'create_team') {
      if (event.registrationMode === 'INDIVIDUAL') {
        return NextResponse.json(
          { error: 'Team registration is not enabled for this event.' },
          { status: 400 }
        );
      }

      const teamName = typeof body.teamName === 'string' ? body.teamName.trim() : '';
      const createOpenTeam = Boolean(body.createOpenTeam);
      const rawMembers = Array.isArray(body.members) ? body.members : [];

      if (!teamName) {
        return NextResponse.json({ error: 'Team name is required.' }, { status: 400 });
      }
      if (teamName.length > 60) {
        return NextResponse.json(
          { error: 'Team name must be 60 characters or fewer.' },
          { status: 400 }
        );
      }

      if (createOpenTeam) {
        if (rawMembers.length !== 1) {
          return NextResponse.json(
            { error: 'Creating an invite-code team requires the team leader details.' },
            { status: 400 }
          );
        }
      } else {
        if (
          rawMembers.length < event.minTeamSize ||
          rawMembers.length > event.maxTeamSize
        ) {
          return NextResponse.json(
            {
              error: `Team must have between ${event.minTeamSize} and ${event.maxTeamSize} members.`,
            },
            { status: 400 }
          );
        }
      }

      const preparedMembers: PreparedMember[] = [];
      const seenRolls = new Set<string>();

      for (let i = 0; i < rawMembers.length; i++) {
        const label = i === 0 ? 'Team Leader' : `Member ${i + 1}`;
        const prep = validateAndPrepareMember(
          rawMembers[i],
          rollConfig,
          event.allowedBranches,
          label
        );
        if (!prep.ok) {
          return NextResponse.json({ error: prep.error }, { status: 400 });
        }
        if (seenRolls.has(prep.member.rollNumber)) {
          return NextResponse.json(
            { error: `Duplicate roll number in team: ${prep.member.rollNumber}.` },
            { status: 400 }
          );
        }
        seenRolls.add(prep.member.rollNumber);
        preparedMembers.push(prep.member);
      }

      // Check if any member is already registered for this event
      const existingParticipants = await prisma.participant.findMany({
        where: { rollNumber: { in: preparedMembers.map((m) => m.rollNumber) } },
        include: {
          events: {
            where: { eventId: event.id },
            include: { team: { select: { name: true } } },
          },
        },
      });

      for (const p of existingParticipants) {
        if (p.events.length > 0) {
          const existingTeam = p.events[0].team?.name;
          return NextResponse.json(
            {
              error: existingTeam
                ? `${p.rollNumber} is already registered in team "${existingTeam}".`
                : `${p.rollNumber} is already registered for this event.`,
            },
            { status: 409 }
          );
        }
      }

      const teamResult = await withEventCapacityLock(event.id, async () => {
        if (event.maxTeams !== null) {
          const teamCount = await prisma.team.count({ where: { eventId: event.id } });
          if (teamCount >= event.maxTeams) {
            return { error: 'This event has reached its maximum number of teams.', status: 409 as const };
          }
        }
        if (event.maxParticipants !== null) {
          const seatCount = await prisma.eventParticipant.count({
            where: { eventId: event.id },
          });
          if (seatCount + preparedMembers.length > event.maxParticipants) {
            const seatsLeft = Math.max(0, event.maxParticipants - seatCount);
            return {
              error: `Not enough seats left for a team of ${preparedMembers.length} (${seatsLeft} seats remaining).`,
              status: 409 as const,
            };
          }
        }

        const joinCode = await generateUniqueJoinCode(event.id);
        let createdTeam: { id: string; name: string; joinCode: string; leaderRollNumber: string };
        try {
          createdTeam = await prisma.team.create({
            data: {
              eventId: event.id,
              name: teamName,
              joinCode,
              leaderRollNumber: preparedMembers[0].rollNumber,
            },
            select: { id: true, name: true, joinCode: true, leaderRollNumber: true },
          });
        } catch (err) {
          if (isUniqueConstraintError(err)) {
            return {
              error: `Team name "${teamName}" is already taken for this event.`,
              status: 409 as const,
            };
          }
          throw err;
        }

        const createdLinkIds: string[] = [];
        const savedMembers: Array<ReturnType<typeof toPublicMemberResponse>> = [];

        try {
          for (let i = 0; i < preparedMembers.length; i++) {
            const participant = await upsertParticipantRecord(preparedMembers[i]);
            const role = i === 0 ? 'LEADER' : 'MEMBER';
            const link = await prisma.eventParticipant.create({
              data: {
                eventId: event.id,
                participantId: participant.id,
                teamId: createdTeam.id,
                teamRole: role,
              },
              select: { id: true },
            });
            createdLinkIds.push(link.id);
            savedMembers.push(toPublicMemberResponse(participant, role));
          }
        } catch (err) {
          // Roll back partial team registration
          if (createdLinkIds.length > 0) {
            await prisma.eventParticipant.deleteMany({
              where: { id: { in: createdLinkIds } },
            });
          }
          await prisma.team.deleteMany({ where: { id: createdTeam.id } });
          if (isUniqueConstraintError(err)) {
            return {
              error: 'One of the teammates was registered concurrently. Please try again.',
              status: 409 as const,
            };
          }
          throw err;
        }

        return { ok: true as const, team: createdTeam, members: savedMembers };
      });

      if ('error' in teamResult) {
        return NextResponse.json({ error: teamResult.error }, { status: teamResult.status });
      }

      invalidatePublicEventCache(event.eventId, event.id, eventId);
      return NextResponse.json(
        {
          success: true,
          mode: 'team',
          createOpenTeam,
          message: createOpenTeam
            ? 'Team created! Share the invite code or link with your teammates.'
            : 'Team registration confirmed!',
          team: {
            ...teamResult.team,
            minTeamSize: event.minTeamSize,
            maxTeamSize: event.maxTeamSize,
          },
          members: teamResult.members,
        },
        { status: 201 }
      );
    }

    // ═════════════════════════════════════════════════════════════
    // 3. JOIN EXISTING TEAM VIA CODE (Option B)
    // ═════════════════════════════════════════════════════════════
    if (event.registrationMode === 'INDIVIDUAL') {
      return NextResponse.json(
        { error: 'Team registration is not enabled for this event.' },
        { status: 400 }
      );
    }

    const joinCode =
      typeof body.joinCode === 'string' ? body.joinCode.trim().toUpperCase() : '';
    if (!joinCode) {
      return NextResponse.json(
        { error: 'Team invite code is required.' },
        { status: 400 }
      );
    }

    const prep = validateAndPrepareMember(body, rollConfig, event.allowedBranches);
    if (!prep.ok) {
      return NextResponse.json({ error: prep.error }, { status: 400 });
    }
    const member = prep.member;

    const targetTeam = await prisma.team.findUnique({
      where: { eventId_joinCode: { eventId: event.id, joinCode } },
      select: { id: true, name: true, joinCode: true, leaderRollNumber: true },
    });

    if (!targetTeam) {
      return NextResponse.json(
        { error: 'Invalid team invite code for this event.' },
        { status: 404 }
      );
    }

    const existing = await prisma.participant.findUnique({
      where: { rollNumber: member.rollNumber },
      include: {
        events: {
          where: { eventId: event.id },
          include: { team: { select: { id: true, name: true } } },
        },
      },
    });

    if (existing && existing.events.length > 0) {
      const existingLink = existing.events[0];
      if (existingLink.teamId === targetTeam.id) {
        return NextResponse.json({
          success: true,
          alreadyRegistered: true,
          mode: 'join_team',
          message: `You are already a member of team "${targetTeam.name}".`,
          team: {
            ...targetTeam,
            minTeamSize: event.minTeamSize,
            maxTeamSize: event.maxTeamSize,
          },
          participant: toPublicMemberResponse(existing, existingLink.teamRole || 'MEMBER'),
        });
      }
      return NextResponse.json(
        {
          error: existingLink.team?.name
            ? `You are already registered in team "${existingLink.team.name}".`
            : 'You are already registered for this event.',
        },
        { status: 409 }
      );
    }

    const participant = existing || (await upsertParticipantRecord(member));

    const joinResult = await withEventCapacityLock(event.id, async () => {
      const teamMemberCount = await prisma.eventParticipant.count({
        where: { teamId: targetTeam.id },
      });
      if (teamMemberCount >= event.maxTeamSize) {
        return {
          error: `Team "${targetTeam.name}" is already full (${event.maxTeamSize}/${event.maxTeamSize} members).`,
          status: 409 as const,
        };
      }

      if (event.maxParticipants !== null) {
        const seatCount = await prisma.eventParticipant.count({
          where: { eventId: event.id },
        });
        if (seatCount >= event.maxParticipants) {
          return {
            error: 'Sorry, this event has reached full capacity.',
            status: 409 as const,
          };
        }
      }

      try {
        await prisma.eventParticipant.create({
          data: {
            eventId: event.id,
            participantId: participant.id,
            teamId: targetTeam.id,
            teamRole: 'MEMBER',
          },
        });
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          return { already: true as const };
        }
        throw err;
      }

      return { ok: true as const };
    });

    if ('error' in joinResult) {
      return NextResponse.json({ error: joinResult.error }, { status: joinResult.status });
    }

    invalidatePublicEventCache(event.eventId, event.id, eventId);
    return NextResponse.json(
      {
        success: true,
        alreadyRegistered: Boolean('already' in joinResult && joinResult.already),
        mode: 'join_team',
        message: `Joined team "${targetTeam.name}"!`,
        team: {
          ...targetTeam,
          minTeamSize: event.minTeamSize,
          maxTeamSize: event.maxTeamSize,
        },
        participant: toPublicMemberResponse(participant, 'MEMBER'),
      },
      { status: 'already' in joinResult ? 200 : 201 }
    );
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
