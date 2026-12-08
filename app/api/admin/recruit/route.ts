import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { getSetting, setSetting } from '@/lib/settings';
import { DEFAULT_LETTER, LETTER_KEY } from '@/lib/offer-letter';
import { LINK_KEYS, calendlyConfigured, recruitLinks, syncCalendly } from '@/lib/recruit-server';

// Admin · recruiting journey settings: the links sent in the welcome step, Calendly status, and a manual Calendly sync.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const db = sbAdmin();
  return NextResponse.json({ links: await recruitLinks(db), calendly: calendlyConfigured(), letter: (await getSetting(db, LETTER_KEY)) || DEFAULT_LETTER, defaultLetter: DEFAULT_LETTER });
}

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const b = await req.json().catch(() => ({})) as { links?: Record<string, string>; sync?: boolean; letter?: string };
  const db = sbAdmin();
  if (b.sync) return NextResponse.json(await syncCalendly(db));
  if (typeof b.letter === 'string') {
    if (!b.letter.includes('{{ชื่อ}}') || !b.letter.includes('{{เรท}}')) return NextResponse.json({ error: 'ต้องมี {{ชื่อ}} และ {{เรท}} ในจดหมาย' }, { status: 400 });
    await setSetting(db, LETTER_KEY, b.letter.slice(0, 8000));
    return NextResponse.json({ ok: true });
  }
  for (const [k, key] of Object.entries(LINK_KEYS)) {
    const v = (b.links?.[k] ?? '').trim();
    if (v && !/^https:\/\/\S+$/.test(v)) return NextResponse.json({ error: 'ลิงก์ต้องขึ้นต้นด้วย https://' }, { status: 400 });
    if (b.links && k in b.links) await setSetting(db, key, v.slice(0, 500));
  }
  return NextResponse.json({ ok: true, links: await recruitLinks(db) });
}
