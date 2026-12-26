import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import { invalidatePublicEventCache } from '@/lib/publicEventCache';
import { recordAuditLog } from '@/lib/auditLog';

type Params = { params: Promise<{ id: string }> };

const VALID_MODES = new Set(['INDIVIDUAL', 'TEAM', 'BOTH']);

function parsePositiveInt(val: unknown, label: string): { value: number | null; error?: string } {
  if (val === null || val === undefined || val === '') return { value: null };
  const n = Number(val);
  if (!Number.isInteger(n) || n < 1) {
    return { value: null, error: `${label} must be a positive whole number.` };
  }
  return { value: n };
}

/** PATCH — update public self-registration settings for an event (Admin only) */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await params;
  try {

    const body = await request.json();
    const {
      registrationOpen,
      registrationMode,
      minTeamSize,
      maxTeamSize,
      maxParticipants,
      maxTeams,
      allowedBranches,
      registrationDeadline,
    } = body;

    const mode =
      typeof registrationMode === 'string' && VALID_MODES.has(registrationMode)
        ? registrationMode
        : 'INDIVIDUAL';

    const maxP = parsePositiveInt(maxParticipants, 'Max participants');
    if (maxP.error) return NextResponse.json({ error: maxP.error }, { status: 400 });

    const maxT = parsePositiveInt(maxTeams, 'Max teams');
    if (maxT.error) return NextResponse.json({ error: maxT.error }, { status: 400 });

    const minSize = minTeamSize !== undefined ? Number(minTeamSize) : 2;
    const maxSize = maxTeamSize !== undefined ? Number(maxTeamSize) : 4;
    if (!Number.isInteger(minSize) || minSize < 1) {
      return NextResponse.json({ error: 'Min team size must be at least 1.' }, { status: 400 });
    }
    if (!Number.isInteger(maxSize) || maxSize < minSize || maxSize > 20) {
      return NextResponse.json(
        { error: 'Max team size must be between min team size and 20.' },
        { status: 400 }
      );
    }

    const normalizedBranches: string[] = Array.isArray(allowedBranches)
      ? Array.from(
          new Set(
            allowedBranches
              .map((b: unknown) => (typeof b === 'string' ? b.trim().toUpperCase() : ''))
              .filter(Boolean)
          )
        )
      : [];

    let parsedDeadline: Date | null = null;
    if (registrationDeadline) {
      const d = new Date(registrationDeadline);
      if (isNaN(d.getTime())) {
        return NextResponse.json(
          { error: 'Invalid registration deadline date.' },
          { status: 400 }
        );
      }
      parsedDeadline = d;
    }

    const event = await prisma.event.update({
      where: { id },
      data: {
        registrationOpen: Boolean(registrationOpen),
        registrationMode: mode,
        minTeamSize: minSize,
        maxTeamSize: maxSize,
        maxParticipants: maxP.value,
        maxTeams: maxT.value,
        allowedBranches: normalizedBranches,
        registrationDeadline: parsedDeadline,
      },
      select: {
        id: true,
        eventId: true,
        name: true,
        registrationOpen: true,
        registrationMode: true,
        minTeamSize: true,
        maxTeamSize: true,
        maxParticipants: true,
        maxTeams: true,
        allowedBranches: true,
        registrationDeadline: true,
      },
    });

    invalidatePublicEventCache(event.eventId, event.id);

    await recordAuditLog({
      userId: auth.user.id,
      action: 'EVENT_REGISTRATION_UPDATED',
      eventId: id,
      details: `${event.registrationOpen ? 'Opened' : 'Closed'} self-registration for "${event.name}" (mode: ${event.registrationMode})`,
      request,
    });

    return NextResponse.json({ event });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
