import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import { recordAuditLog } from '@/lib/auditLog';
import bcrypt from 'bcryptjs';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const data = await request.json();
    const { name, username, email, role, status, password } = data;

    const updateData: Record<string, unknown> = {};
    if (name) updateData.name = name;
    if (username) updateData.username = username;
    if (email !== undefined) updateData.email = email;
    if (role) updateData.role = role;
    if (status) updateData.status = status;
    
    if (password) {
      updateData.password_hash = await bcrypt.hash(password, 10);
    }

    if (username) {
      const existingUser = await prisma.user.findFirst({
        where: { username, NOT: { id } },
      });
      if (existingUser) {
        return NextResponse.json({ error: 'Username already exists' }, { status: 400 });
      }
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        role: true,
        status: true,
        createdAt: true,
      }
    });

    const changed: string[] = [];
    if (role) changed.push(`role=${role}`);
    if (status) changed.push(`status=${status}`);
    if (password) changed.push('password reset');
    if (name) changed.push('name');
    if (username) changed.push('username');

    await recordAuditLog({
      userId: auth.user.id,
      action: 'USER_UPDATED',
      details: `Updated user ${updatedUser.name} (@${updatedUser.username})${changed.length ? ` [${changed.join(', ')}]` : ''}`,
      request,
    });

    return NextResponse.json({ user: updatedUser });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    if (auth.user.id === id) {
      return NextResponse.json({ error: 'You cannot delete your own admin account' }, { status: 400 });
    }
    const target = await prisma.user.findUnique({
      where: { id },
      select: { name: true, username: true, role: true },
    });
    await prisma.eventVolunteer.deleteMany({ where: { userId: id } });
    await prisma.user.delete({ where: { id } });

    await recordAuditLog({
      userId: auth.user.id,
      action: 'USER_DELETED',
      details: target
        ? `Deleted ${target.role} user ${target.name} (@${target.username})`
        : `Deleted user ${id}`,
      request,
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}
