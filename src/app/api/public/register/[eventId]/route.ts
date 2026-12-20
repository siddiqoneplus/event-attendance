import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { calculateStudentYear } from '@/lib/rollNumber';
import { getCachedRollNumberConfig } from '@/lib/rollNumberCache';
import {
  getPublicEventWithCoalescing,
  invalidatePublicEventCache,
  withEventCapacityLock,
} from '@/lib/publicEventCache';

type Params = { params: Promise<{ eventId: string }> };

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

async function findPublicEvent(rawParam: string) {
  const decoded = decodeURIComponent(rawParam).trim();
  const upper = decoded.toUpperCase();

  return prisma.event.findFirst({
    where: {
      OR: [{ eventId: upper }, { eventId: decoded }, { id: decoded }],
    },
    select: {
      id: true,
      eventId: true,
      name: true,
      description: true,
      date: true,
      startTime: true,
      endTime: true,
      venue: true,
      status: true,
      registrationOpen: true,
      maxParticipants: true,
      allowedBranches: true,
      registrationDeadline: true,
      _count: {
        select: { participants: true },
      },
    },
  });
}

function getRegistrationClosedReason(event: {
  status: string;
  registrationOpen: boolean;
  registrationDeadline: Date | null;
  maxParticipants: number | null;
  _count: { participants: number };
}): string | null {
  if (event.status === 'CANCELLED') {
    return 'This event has been cancelled.';
  }
  if (event.status === 'COMPLETED') {
    return 'This event has already ended.';
  }
  if (!event.registrationOpen) {
    return 'Self-registration is not open for this event.';
  }
  if (event.registrationDeadline && new Date() > event.registrationDeadline) {
    return 'The registration deadline for this event has passed.';
  }
  if (
    event.maxParticipants !== null &&
    event._count.participants >= event.maxParticipants
  ) {
    return 'This event has reached full capacity.';
  }
  return null;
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
        maxParticipants: event.maxParticipants,
        allowedBranches: event.allowedBranches,
        registrationDeadline: event.registrationDeadline,
        registeredCount: event._count.participants,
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

/** POST — self-register a student for an event */
export async function POST(request: Request, { params }: Params) {
  try {
    const { eventId } = await params;
    const body = await request.json();

    const rollNumber =
      typeof body.rollNumber === 'string'
        ? body.rollNumber.trim().toUpperCase()
        : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const branch =
      typeof body.branch === 'string' && body.branch.trim()
        ? body.branch.trim().toUpperCase()
        : null;
    const section =
      typeof body.section === 'string' && body.section.trim()
        ? body.section.trim().toUpperCase()
        : null;

    if (!rollNumber || !name) {
      return NextResponse.json(
        { error: 'Roll number and full name are required.' },
        { status: 400 }
      );
    }

    const [event, rollConfig] = await Promise.all([
      findPublicEvent(eventId),
      getCachedRollNumberConfig(),
    ]);

    if (!event) {
      return NextResponse.json({ error: 'Event not found.' }, { status: 404 });
    }

    const yearResult = calculateStudentYear(rollNumber, rollConfig);
    if (!yearResult.valid) {
      return NextResponse.json(
        { error: yearResult.error || 'Invalid roll number format.' },
        { status: 400 }
      );
    }

    // Fetch participant + existing event link in a single query
    const existingParticipant = await prisma.participant.findUnique({
      where: { rollNumber },
      include: {
        events: {
          where: { eventId: event.id },
          select: { id: true },
        },
      },
    });

    if (existingParticipant && existingParticipant.events.length > 0) {
      return NextResponse.json({
        success: true,
        alreadyRegistered: true,
        message: 'You are already registered for this event.',
        participant: {
          rollNumber: existingParticipant.rollNumber,
          name: existingParticipant.name,
          branch: existingParticipant.branch,
          section: existingParticipant.section,
          academicYear: existingParticipant.academicYear,
        },
      });
    }

    // Enforce registration rules before allocating a seat
    if (event.status === 'CANCELLED') {
      return NextResponse.json(
        { error: 'This event has been cancelled.' },
        { status: 400 }
      );
    }
    if (event.status === 'COMPLETED') {
      return NextResponse.json(
        { error: 'This event has already ended.' },
        { status: 400 }
      );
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

    if (event.allowedBranches.length > 0) {
      const allowedSet = new Set(
        event.allowedBranches.map((b) => b.toUpperCase())
      );
      if (!branch || !allowedSet.has(branch)) {
        return NextResponse.json(
          {
            error: `Registration is restricted to: ${event.allowedBranches.join(', ')}.`,
          },
          { status: 403 }
        );
      }
    }

    // Ensure Participant exists (handle concurrent duplicate rollNumber creates)
    let participant = existingParticipant
      ? {
          id: existingParticipant.id,
          rollNumber: existingParticipant.rollNumber,
          name: existingParticipant.name,
          branch: existingParticipant.branch,
          section: existingParticipant.section,
          academicYear: existingParticipant.academicYear,
        }
      : null;

    if (!participant) {
      try {
        participant = await prisma.participant.create({
          data: {
            rollNumber,
            name,
            branch,
            section,
            admissionYear: yearResult.admissionYear,
            academicYear: yearResult.label !== '-' ? yearResult.label : null,
            qrToken: crypto.randomBytes(16).toString('hex'),
          },
          select: {
            id: true,
            rollNumber: true,
            name: true,
            branch: true,
            section: true,
            academicYear: true,
          },
        });
      } catch (err) {
        if (!isUniqueConstraintError(err)) throw err;
        participant = await prisma.participant.findUnique({
          where: { rollNumber },
          select: {
            id: true,
            rollNumber: true,
            name: true,
            branch: true,
            section: true,
            academicYear: true,
          },
        });
        if (!participant) throw err;
      }
    }

    const createLinkSafely = async (): Promise<'created' | 'duplicate' | 'full'> => {
      if (event.maxParticipants !== null) {
        const currentCount = await prisma.eventParticipant.count({
          where: { eventId: event.id },
        });
        if (currentCount >= event.maxParticipants) {
          return 'full';
        }
      }

      let createdLinkId: string;
      try {
        const created = await prisma.eventParticipant.create({
          data: {
            eventId: event.id,
            participantId: participant.id,
          },
          select: { id: true },
        });
        createdLinkId = created.id;
      } catch (err) {
        if (isUniqueConstraintError(err)) return 'duplicate';
        throw err;
      }

      // Multi-instance safeguard: verify our link falls within the allowed cap
      if (event.maxParticipants !== null) {
        const allowedRows = await prisma.eventParticipant.findMany({
          where: { eventId: event.id },
          orderBy: { id: 'asc' },
          take: event.maxParticipants,
          select: { id: true },
        });
        if (
          allowedRows.length >= event.maxParticipants &&
          !allowedRows.some((r) => r.id === createdLinkId)
        ) {
          await prisma.eventParticipant.deleteMany({
            where: { id: createdLinkId },
          });
          return 'full';
        }
      }

      return 'created';
    };

    const outcome =
      event.maxParticipants !== null
        ? await withEventCapacityLock(event.id, createLinkSafely)
        : await createLinkSafely();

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
        participant: {
          rollNumber: participant.rollNumber,
          name: participant.name,
          branch: participant.branch,
          section: participant.section,
          academicYear: participant.academicYear,
        },
      });
    }

    invalidatePublicEventCache(event.eventId, event.id, eventId);

    return NextResponse.json(
      {
        success: true,
        alreadyRegistered: false,
        message: 'Registration confirmed!',
        participant: {
          rollNumber: participant.rollNumber,
          name: participant.name,
          branch: participant.branch,
          section: participant.section,
          academicYear: participant.academicYear,
        },
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
