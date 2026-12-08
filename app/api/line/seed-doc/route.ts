import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { getSetting, setSetting } from '@/lib/settings';
import { DOCS_BUCKET } from '@/lib/line-docs';
import { SEED_PDF } from '@/lib/seed-doc-b64';

// TEMPORARY (x-cron-key): store the "S1 แนะนำการทำงานนักตัดต่อในระบบ" PDF as an editor document. Removed after use.
export const runtime = 'nodejs';
export async function GET(req: Request) {
  const db = sbAdmin();
  const key = await getSetting(db, 'cron_key');
  if (!key || req.headers.get('x-cron-key') !== key) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const { data: has } = await db.from('line_documents').select('id').eq('name', 'S1 แนะนำการทำงานนักตัดต่อในระบบ').maybeSingle();
  if (has) return NextResponse.json({ ok: true, already: true });
  const path = `${Date.now()}-s1-editor-guide.pdf`;
  const { error: up } = await db.storage.from(DOCS_BUCKET).upload(path, Buffer.from(SEED_PDF, 'base64'), { contentType: 'application/pdf' });
  if (up) return NextResponse.json({ error: up.message }, { status: 500 });
  const { error } = await db.from('line_documents').insert({ name: 'S1 แนะนำการทำงานนักตัดต่อในระบบ', path, audience: 'editor' });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await setSetting(db, 'recruit_guide_canva', 'https://canva.link/9rc3rrok53t57xb');
  return NextResponse.json({ ok: true, path });
}
