import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { setSetting } from '@/lib/settings';
import { LINK_KEYS, calendlyConfigured, recruitLinks, syncCalendly } from '@/lib/recruit-server';

// Admin · recruiting journey settings: the links sent in the welcome step, Calendly status, and a manual Calendly sync.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  return NextResponse.json({ links: await recruitLinks(sbAdmin()), calendly: calendlyConfigured() });
}

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const b = await req.json().catch(() => ({})) as { links?: Record<string, string>; sync?: boolean };
  const db = sbAdmin();
  if (b.sync) return NextResponse.json(await syncCalendly(db));
  for (const [k, key] of Object.entries(LINK_KEYS)) {
    const v = (b.links?.[k] ?? '').trim();
    if (v && !/^https:\/\/\S+$/.test(v)) return NextResponse.json({ error: 'ลิงก์ต้องขึ้นต้นด้วย https://' }, { status: 400 });
    if (b.links && k in b.links) await setSetting(db, key, v.slice(0, 500));
  }
  return NextResponse.json({ ok: true, links: await recruitLinks(db) });
}
