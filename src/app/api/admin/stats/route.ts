import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [
      totalEvents,
      activeEvents,
      totalParticipants,
      todaysAttendance,
      totalExpected,
      totalAttended,
      recentEventsRaw,
      allParticipantsBranch,
    ] = await Promise.all([
      prisma.event.count(),
      prisma.event.count({ where: { status: 'ACTIVE' } }),
      prisma.participant.count(),
      prisma.attendance.count({
        where: { attendanceTime: { gte: today } },
      }),
      prisma.eventParticipant.count(),
      prisma.attendance.count({ where: { scanStatus: 'PRESENT' } }),
      prisma.event.findMany({
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: {
          id: true,
          eventId: true,
          name: true,
          date: true,
          startTime: true,
          endTime: true,
          venue: true,
          status: true,
          registrationOpen: true,
          _count: {
            select: { participants: true, attendance: true, teams: true },
          },
        },
      }),
      prisma.participant.findMany({
        select: { branch: true },
      }),
    ]);

    const attendancePercentage =
      totalExpected > 0 ? Math.round((totalAttended / totalExpected) * 100) : 0;

    const recentEvents = recentEventsRaw.slice(0, 6).map((ev) => {
      const registered = ev._count.participants;
      const attended = ev._count.attendance;
      return {
        id: ev.id,
        eventId: ev.eventId,
        name: ev.name,
        date: ev.date,
        startTime: ev.startTime,
        endTime: ev.endTime,
        venue: ev.venue,
        status: ev.status,
        registrationOpen: ev.registrationOpen,
        registered,
        attended,
        teams: ev._count.teams,
        rate: registered > 0 ? Math.round((attended / registered) * 100) : 0,
      };
    });

    // Chronological order for left-to-right chart readability
    const eventChartData = [...recentEventsRaw].reverse().map((ev) => {
      const registered = ev._count.participants;
      const attended = ev._count.attendance;
      const shortName =
        ev.name.length > 16 ? `${ev.name.slice(0, 14)}…` : ev.name;
      return {
        label: shortName,
        fullName: ev.name,
        eventId: ev.eventId,
        registered,
        attended,
        rate: registered > 0 ? Math.round((attended / registered) * 100) : 0,
      };
    });

    const branchMap = new Map<string, number>();
    for (const p of allParticipantsBranch) {
      const key = p.branch?.trim().toUpperCase() || 'Unspecified';
      branchMap.set(key, (branchMap.get(key) || 0) + 1);
    }
    const branchBreakdown = Array.from(branchMap.entries())
      .map(([branch, count]) => ({ branch, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 7);

    return NextResponse.json({
      totalEvents,
      activeEvents,
      totalParticipants,
      todaysAttendance,
      attendancePercentage,
      recentEvents,
      eventChartData,
      branchBreakdown,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
