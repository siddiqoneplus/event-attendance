import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import { invalidateRollNumberConfigCache } from '@/lib/rollNumberCache';
import { recordAuditLog } from '@/lib/auditLog';

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const settings = await prisma.settings.findMany();
    const settingsObj = settings.reduce((acc: Record<string, unknown>, s: { key: string; value: string }) => {
      try { acc[s.key] = JSON.parse(s.value); } catch { acc[s.key] = s.value; }
      return acc;
    }, {});
    
    return NextResponse.json({ settings: settingsObj.rollNumberConfig || null });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const { settings } = await request.json();
    
    await prisma.settings.upsert({
      where: { key: 'rollNumberConfig' },
      update: { value: JSON.stringify(settings) },
      create: { key: 'rollNumberConfig', value: JSON.stringify(settings) }
    });

    invalidateRollNumberConfigCache();

    await recordAuditLog({
      userId: auth.user.id,
      action: 'SETTINGS_UPDATED',
      details: 'Updated roll number validation & academic year settings',
      request,
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}
