import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import { recordAuditLog } from '@/lib/auditLog';

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const events = await prisma.event.findMany({
      orderBy: { createdAt: 'desc' },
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
        registrationMode: true,
        createdAt: true,
        _count: {
          select: { participants: true, attendance: true }
        }
      }
    });
    return NextResponse.json({ events });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const user = auth.user;

    const data = await request.json();
    
    // Generate unique Event ID robust to deletions
    const year = new Date().getFullYear();
    const lastEvent = await prisma.event.findFirst({
      where: { eventId: { startsWith: `EVENT-${year}-` } },
      orderBy: { eventId: 'desc' }
    });
    
    let nextNum = 1;
    if (lastEvent && lastEvent.eventId) {
      const parts = lastEvent.eventId.split('-');
      if (parts.length === 3) {
        const lastNum = parseInt(parts[2], 10);
        if (!isNaN(lastNum)) nextNum = lastNum + 1;
      }
    }
    const eventId = `EVENT-${year}-${nextNum.toString().padStart(3, '0')}`;

    const newEvent = await prisma.event.create({
      data: {
        eventId,
        name: data.name,
        description: data.description,
        date: data.date,
        startTime: data.startTime,
        endTime: data.endTime,
        venue: data.venue,
        status: data.status || 'DRAFT',
        createdBy: user.id,
      }
    });

    await recordAuditLog({
      userId: user.id,
      action: 'EVENT_CREATED',
      eventId: newEvent.id,
      details: `Created event "${newEvent.name}" (${newEvent.eventId}) with status ${newEvent.status}`,
      request,
    });

    return NextResponse.json({ event: newEvent });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}
