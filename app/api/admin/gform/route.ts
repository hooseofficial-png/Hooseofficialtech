import { NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { getSetting, setSetting } from '@/lib/settings';
import { APPS_SCRIPT, autoLink, formRows } from '@/lib/gform';
import { SITE } from '@/lib/line-cards';

// Admin · editor applications from the Google Form responses sheet (read only).
// GET: setup state + recent responses (and who on LINE each one belongs to). POST { url }: save the web app URL.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const db = sbAdmin();
  let key = await getSetting(db, 'gform_key');
  if (!key) { key = randomBytes(18).toString('base64url'); await setSetting(db, 'gform_key', key); }
  const url = await getSetting(db, 'gform_url');
  const f = await formRows(db);
  if (f.ok) await autoLink(db, f.rows);
  const rows = f.rows.slice(0, 40);
  const emails = Array.from(new Set(rows.map(r => r.email).filter(Boolean)));
  const { data: people } = emails.length
    ? await db.from('line_users').select('line_user_id, email, full_name, display_name, status').in('email', emails)
    : { data: [] as { line_user_id: string; email: string; full_name: string; display_name: string; status: string }[] };
  const who = new Map((people || []).map(p => [p.email, { id: p.line_user_id, name: p.full_name || p.display_name, status: p.status }]));
  return NextResponse.json({
    configured: f.configured, ok: f.ok, error: f.error || '', url, script: APPS_SCRIPT(key, SITE + '/api/gform/hook'),
    rows: rows.map(r => ({ ...r, matched: who.get(r.email) || null }))
  });
}

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const { url } = await req.json().catch(() => ({})) as { url?: string };
  const u = (url || '').trim();
  if (u && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u)) return NextResponse.json({ error: 'ลิงก์ต้องเป็น Web app URL ของ Apps Script (https://script.google.com/macros/s/…/exec)' }, { status: 400 });
  const db = sbAdmin();
  await setSetting(db, 'gform_url', u);
  const f = await formRows(db);
  return NextResponse.json({ ok: f.ok || !u, error: f.error || '', count: f.rows.length });
}
