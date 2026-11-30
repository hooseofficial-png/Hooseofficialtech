import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { sbAdmin } from '@/lib/supabase/server';
import { getSetting } from '@/lib/settings';
import { autoLink } from '@/lib/gform';

// Called by the Apps Script onFormSubmit trigger on the editor application sheet:
// a new response arrived → link it to the LINE person applying now, so the admin page shows their portfolio straight away.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const { key } = await req.json().catch(() => ({})) as { key?: string };
  const db = sbAdmin();
  const want = await getSetting(db, 'gform_key');
  const ok = !!want && !!key && key.length === want.length && timingSafeEqual(Buffer.from(key), Buffer.from(want));
  if (!ok) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const linked = await autoLink(db);
  return NextResponse.json({ ok: true, linked });
}
