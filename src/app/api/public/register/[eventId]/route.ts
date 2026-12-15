import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import {
  DEFAULT_CONFIG,
  calculateStudentYear,
  type RollNumberConfig,
} from '@/lib/rollNumber';

type Params = { params: Promise<{ eventId: string }> };

async function getRollNumberConfig(): Promise<RollNumberConfig> {
  try {
    const setting = await prisma.settings.findUnique({
      where: { key: 'rollNumberConfig' },
    });
    if (!setting) return DEFAULT_CONFIG;
    return { ...DEFAULT_CONFIG, ...JSON.parse(setting.value) };
  } catch {
    return DEFAULT_CONFIG;
  }
}

async function findPublicEvent(rawParam: string) {
  const decoded = decodeURIComponent(rawParam).trim();
  const upper = decoded.toUpperCase();

  return prisma.event.findFirst({
    where: {
      OR: [
        { eventId: upper },
        { eventId: decoded },
        { id: decoded },
      ],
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
      findPublicEvent(eventId),
      getRollNumberConfig(),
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
    const event = await findPublicEvent(eventId);

    if (!event) {
      return NextResponse.json({ error: 'Event not found.' }, { status: 404 });
    }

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

    const rollConfig = await getRollNumberConfig();
    const yearResult = calculateStudentYear(rollNumber, rollConfig);
    if (!yearResult.valid) {
      return NextResponse.json(
        { error: yearResult.error || 'Invalid roll number format.' },
        { status: 400 }
      );
    }

    // Check if student already exists & is already registered (let them retrieve their pass)
    const existingParticipant = await prisma.participant.findUnique({
      where: { rollNumber },
    });

    if (existingParticipant) {
      const existingLink = await prisma.eventParticipant.findUnique({
        where: {
          eventId_participantId: {
            eventId: event.id,
            participantId: existingParticipant.id,
          },
        },
      });

      if (existingLink) {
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
    }

    // Enforce registration rules before adding a new seat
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

    if (event.allowedBranches.length > 0) {
      const allowedSet = new Set(event.allowedBranches.map((b) => b.toUpperCase()));
      if (!branch || !allowedSet.has(branch)) {
        return NextResponse.json(
          {
            error: `Registration is restricted to: ${event.allowedBranches.join(', ')}.`,
          },
          { status: 403 }
        );
      }
    }

    if (event.maxParticipants !== null) {
      const currentCount = await prisma.eventParticipant.count({
        where: { eventId: event.id },
      });
      if (currentCount >= event.maxParticipants) {
        return NextResponse.json(
          { error: 'Sorry, this event has reached full capacity.' },
          { status: 409 }
        );
      }
    }

    // Create participant if needed, then link to event
    let participant = existingParticipant;
    if (!participant) {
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
      });
    }

    await prisma.eventParticipant.create({
      data: {
        eventId: event.id,
        participantId: participant.id,
      },
    });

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
