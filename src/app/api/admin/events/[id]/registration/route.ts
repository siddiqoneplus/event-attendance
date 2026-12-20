import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyToken } from '@/lib/jwt';
import { cookies } from 'next/headers';
import { invalidatePublicEventCache } from '@/lib/publicEventCache';

type Params = { params: Promise<{ id: string }> };

/** PATCH — update public self-registration settings for an event (Admin only) */
export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;
    const user = token ? verifyToken(token) : null;
    if (!user || user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const {
      registrationOpen,
      maxParticipants,
      allowedBranches,
      registrationDeadline,
    } = body;

    let parsedMax: number | null = null;
    if (maxParticipants !== null && maxParticipants !== undefined && maxParticipants !== '') {
      const n = Number(maxParticipants);
      if (!Number.isInteger(n) || n < 1) {
        return NextResponse.json(
          { error: 'Max capacity must be a positive whole number.' },
          { status: 400 }
        );
      }
      parsedMax = n;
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
        maxParticipants: parsedMax,
        allowedBranches: normalizedBranches,
        registrationDeadline: parsedDeadline,
      },
      select: {
        id: true,
        eventId: true,
        registrationOpen: true,
        maxParticipants: true,
        allowedBranches: true,
        registrationDeadline: true,
      },
    });

    invalidatePublicEventCache(event.eventId, event.id);

    return NextResponse.json({ event });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
