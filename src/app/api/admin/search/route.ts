import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {

    const { searchParams } = new URL(request.url);
    const q = searchParams.get('q')?.trim() ?? '';

    if (q.length < 1) {
      return NextResponse.json({ events: [], participants: [], users: [] });
    }

    const [events, participants, users] = await Promise.all([
      prisma.event.findMany({
        where: {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { eventId: { contains: q, mode: 'insensitive' } },
            { venue: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          eventId: true,
          name: true,
          venue: true,
          status: true,
          date: true,
        },
        take: 5,
      }),

      prisma.participant.findMany({
        where: {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { rollNumber: { contains: q, mode: 'insensitive' } },
            { branch: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          name: true,
          rollNumber: true,
          branch: true,
          section: true,
        },
        take: 5,
      }),

      prisma.user.findMany({
        where: {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { username: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          name: true,
          username: true,
          role: true,
          status: true,
        },
        take: 5,
      }),
    ]);

    return NextResponse.json({ events, participants, users });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
