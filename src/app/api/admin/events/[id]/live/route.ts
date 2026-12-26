import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;

    const event = await prisma.event.findUnique({
      where: { id },
      include: {
        _count: {
          select: { participants: true, attendance: true }
        }
      }
    });

    if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 });

    const [recentScansRaw, allScans, assignedVolunteers] = await Promise.all([
      prisma.attendance.findMany({
        where: { eventId: id },
        orderBy: { attendanceTime: 'desc' },
        take: 10,
        include: {
          participant: true,
        },
      }),
      prisma.attendance.findMany({
        where: { eventId: id, scanStatus: 'PRESENT' },
        select: {
          scannedBy: true,
          attendanceTime: true,
          deviceInfo: true,
        },
      }),
      prisma.eventVolunteer.findMany({
        where: { eventId: id },
        include: {
          user: {
            select: { id: true, name: true, username: true, role: true },
          },
        },
      }),
    ]);

    // Aggregate counts by scannedBy userId
    const scanCounts = new Map<
      string,
      { count: number; lastScanAt: Date | null; manualCount: number }
    >();
    const userIdsToFetch = new Set<string>();

    for (const v of assignedVolunteers) {
      userIdsToFetch.add(v.userId);
    }

    for (const s of allScans) {
      const key = s.scannedBy || '__SYSTEM__';
      if (s.scannedBy) userIdsToFetch.add(s.scannedBy);
      const prev = scanCounts.get(key) || { count: 0, lastScanAt: null, manualCount: 0 };
      prev.count += 1;
      if (s.deviceInfo === 'Admin Manual Override') prev.manualCount += 1;
      if (!prev.lastScanAt || s.attendanceTime > prev.lastScanAt) {
        prev.lastScanAt = s.attendanceTime;
      }
      scanCounts.set(key, prev);
    }

    const users =
      userIdsToFetch.size > 0
        ? await prisma.user.findMany({
            where: { id: { in: Array.from(userIdsToFetch) } },
            select: { id: true, name: true, username: true, role: true },
          })
        : [];

    const userMap = new Map(users.map((u) => [u.id, u]));
    const gateMap = new Map(assignedVolunteers.map((v) => [v.userId, v.gateName]));

    const volunteerStatsMap = new Map<
      string,
      {
        userId: string;
        name: string;
        username: string;
        role: string;
        gateName: string | null;
        assigned: boolean;
        scanCount: number;
        manualCount: number;
        lastScanAt: Date | null;
      }
    >();

    // Seed assigned volunteers first (even if 0 scans so far)
    for (const v of assignedVolunteers) {
      const counts = scanCounts.get(v.userId);
      volunteerStatsMap.set(v.userId, {
        userId: v.userId,
        name: v.user.name,
        username: v.user.username,
        role: v.user.role,
        gateName: v.gateName,
        assigned: true,
        scanCount: counts?.count ?? 0,
        manualCount: counts?.manualCount ?? 0,
        lastScanAt: counts?.lastScanAt ?? null,
      });
    }

    // Add anyone else who scanned (e.g. unassigned admins/employees when unrestricted)
    for (const [key, counts] of scanCounts.entries()) {
      if (volunteerStatsMap.has(key)) continue;
      if (key === '__SYSTEM__') {
        volunteerStatsMap.set(key, {
          userId: key,
          name: 'System / Unknown',
          username: 'system',
          role: 'SYSTEM',
          gateName: null,
          assigned: false,
          scanCount: counts.count,
          manualCount: counts.manualCount,
          lastScanAt: counts.lastScanAt,
        });
      } else {
        const u = userMap.get(key);
        volunteerStatsMap.set(key, {
          userId: key,
          name: u?.name || 'Former Staff',
          username: u?.username || 'unknown',
          role: u?.role || 'EMPLOYEE',
          gateName: gateMap.get(key) ?? null,
          assigned: false,
          scanCount: counts.count,
          manualCount: counts.manualCount,
          lastScanAt: counts.lastScanAt,
        });
      }
    }

    const volunteerStats = Array.from(volunteerStatsMap.values()).sort(
      (a, b) => b.scanCount - a.scanCount
    );

    const recentScans = recentScansRaw.map((scan) => {
      const scanner = scan.scannedBy ? userMap.get(scan.scannedBy) : null;
      return {
        ...scan,
        scannedByName: scanner?.name ?? null,
        gateName: scan.scannedBy ? gateMap.get(scan.scannedBy) ?? null : null,
      };
    });

    return NextResponse.json({
      event,
      registered: event._count.participants,
      present: event._count.attendance,
      absent: event._count.participants - event._count.attendance,
      recentScans,
      volunteerStats,
    });

  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}
