import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { calculateStudentYear, type RollNumberConfig } from '@/lib/rollNumber';

export interface MemberInput {
  rollNumber: string;
  name: string;
  branch: string | null;
  section: string | null;
}

export interface PreparedMember extends MemberInput {
  admissionYear: number | null;
  academicYear: string | null;
}

export interface SafeParticipant {
  id: string;
  rollNumber: string;
  name: string;
  branch: string | null;
  section: string | null;
  academicYear: string | null;
}

export function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

export async function findPublicEvent(rawParam: string) {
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
      registrationMode: true,
      minTeamSize: true,
      maxTeamSize: true,
      maxParticipants: true,
      maxTeams: true,
      allowedBranches: true,
      registrationDeadline: true,
      _count: {
        select: { participants: true, teams: true },
      },
    },
  });
}

export function getRegistrationClosedReason(event: {
  status: string;
  registrationOpen: boolean;
  registrationMode: string;
  registrationDeadline: Date | null;
  maxParticipants: number | null;
  maxTeams: number | null;
  _count: { participants: number; teams: number };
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
  if (
    event.registrationMode === 'TEAM' &&
    event.maxTeams !== null &&
    event._count.teams >= event.maxTeams
  ) {
    return 'This event has reached its maximum number of teams.';
  }
  return null;
}

export function validateAndPrepareMember(
  raw: {
    rollNumber?: unknown;
    name?: unknown;
    branch?: unknown;
    section?: unknown;
  },
  rollConfig: RollNumberConfig,
  allowedBranches: string[],
  labelPrefix = ''
): { ok: true; member: PreparedMember } | { ok: false; error: string } {
  const prefix = labelPrefix ? `${labelPrefix}: ` : '';
  const rollNumber =
    typeof raw.rollNumber === 'string' ? raw.rollNumber.trim().toUpperCase() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const branch =
    typeof raw.branch === 'string' && raw.branch.trim()
      ? raw.branch.trim().toUpperCase()
      : null;
  const section =
    typeof raw.section === 'string' && raw.section.trim()
      ? raw.section.trim().toUpperCase()
      : null;

  if (!rollNumber || !name) {
    return { ok: false, error: `${prefix}Roll number and full name are required.` };
  }

  const yearResult = calculateStudentYear(rollNumber, rollConfig);
  if (!yearResult.valid) {
    return {
      ok: false,
      error: `${prefix}${yearResult.error || 'Invalid roll number format.'}`,
    };
  }

  if (allowedBranches.length > 0) {
    const allowedSet = new Set(allowedBranches.map((b) => b.toUpperCase()));
    if (!branch || !allowedSet.has(branch)) {
      return {
        ok: false,
        error: `${prefix}Registration is restricted to: ${allowedBranches.join(', ')}.`,
      };
    }
  }

  return {
    ok: true,
    member: {
      rollNumber,
      name,
      branch,
      section,
      admissionYear: yearResult.admissionYear,
      academicYear: yearResult.label !== '-' ? yearResult.label : null,
    },
  };
}

export async function upsertParticipantRecord(
  member: PreparedMember
): Promise<SafeParticipant> {
  const existing = await prisma.participant.findUnique({
    where: { rollNumber: member.rollNumber },
    select: {
      id: true,
      rollNumber: true,
      name: true,
      branch: true,
      section: true,
      academicYear: true,
    },
  });
  if (existing) return existing;

  try {
    return await prisma.participant.create({
      data: {
        rollNumber: member.rollNumber,
        name: member.name,
        branch: member.branch,
        section: member.section,
        admissionYear: member.admissionYear,
        academicYear: member.academicYear,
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
    const recovered = await prisma.participant.findUnique({
      where: { rollNumber: member.rollNumber },
      select: {
        id: true,
        rollNumber: true,
        name: true,
        branch: true,
        section: true,
        academicYear: true,
      },
    });
    if (!recovered) throw err;
    return recovered;
  }
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export async function generateUniqueJoinCode(eventId: string): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += CODE_CHARS[bytes[i] % CODE_CHARS.length];
    }
    const existing = await prisma.team.findUnique({
      where: { eventId_joinCode: { eventId, joinCode: code } },
      select: { id: true },
    });
    if (!existing) return code;
  }
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}
