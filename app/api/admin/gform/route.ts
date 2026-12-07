import { NextResponse } from 'next/server';
import { formFollowupMail } from '@/lib/form-mail';
import { mailConfigured, sendMail } from '@/lib/mail';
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
  const mailed: Record<string, string[]> = JSON.parse((await getSetting(db, 'form_followups')) || '{}');
  const hidden = new Set<number>(JSON.parse((await getSetting(db, 'gform_dismissed')) || '[]'));
  const lost = new Set<number>(JSON.parse((await getSetting(db, 'gform_lost')) || '[]'));
  const rows = f.rows.filter(r => !hidden.has(r.ts)).slice(0, 40);
  const emails = Array.from(new Set(rows.map(r => r.email).filter(Boolean)));
  const { data: people } = emails.length
    ? await db.from('line_users').select('line_user_id, email, full_name, display_name, status').in('email', emails)
    : { data: [] as { line_user_id: string; email: string; full_name: string; display_name: string; status: string }[] };
  const who = new Map((people || []).map(p => [p.email, { id: p.line_user_id, name: p.full_name || p.display_name, status: p.status }]));
  return NextResponse.json({
    configured: f.configured, ok: f.ok, error: f.error || '', url, script: APPS_SCRIPT(key, SITE + '/api/gform/hook'),
    rows: rows.map(r => ({ ...r, matched: who.get(r.email) || null, mailed: (mailed[String(r.ts)] || []).length, lost: lost.has(r.ts) }))
  });
}

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const { url, dismiss, followup } = await req.json().catch(() => ({})) as { url?: string; dismiss?: number; followup?: number };
  if (typeof followup === 'number') {
    // "Follow up": e-mail the applicant now and move the card to "Lead เสีย" (no more automatic e-mails).
    const db = sbAdmin();
    const f = await formRows(db);
    const r = f.ok ? f.rows.find(x => x.ts === followup) : undefined;
    if (!r) return NextResponse.json({ error: 'ไม่พบใบสมัครนี้' }, { status: 404 });
    let mailed = false; let mailError = '';
    if (!mailConfigured()) mailError = 'ยังไม่ได้ตั้งค่าอีเมล';
    else if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(r.email)) mailError = 'ไม่มีอีเมลในฟอร์ม';
    else {
      try { const m = formFollowupMail(r, false); await sendMail(r.email, m.subject, m.html, m.text); mailed = true; }
      catch (e) { mailError = (e as Error).message; }
    }
    if (mailed) {
      const sent: Record<string, string[]> = JSON.parse((await getSetting(db, 'form_followups')) || '{}');
      sent[String(r.ts)] = [...(sent[String(r.ts)] || []), 'manual'];
      await setSetting(db, 'form_followups', JSON.stringify(sent));
    }
    const lost: number[] = JSON.parse((await getSetting(db, 'gform_lost')) || '[]');
    if (!lost.includes(r.ts)) lost.push(r.ts);
    await setSetting(db, 'gform_lost', JSON.stringify(lost.slice(-500)));
    return NextResponse.json({ ok: true, mailed, mailError });
  }
  if (typeof dismiss === 'number') {
    // "ปฏิเสธ" on a form-only card: hide this response from the pipeline (the sheet itself is not touched).
    const db = sbAdmin();
    const list: number[] = JSON.parse((await getSetting(db, 'gform_dismissed')) || '[]');
    if (!list.includes(dismiss)) list.push(dismiss);
    await setSetting(db, 'gform_dismissed', JSON.stringify(list.slice(-500)));
    return NextResponse.json({ ok: true });
  }
  const u = (url || '').trim();
  if (u && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u)) return NextResponse.json({ error: 'ลิงก์ต้องเป็น Web app URL ของ Apps Script (https://script.google.com/macros/s/…/exec)' }, { status: 400 });
  const db = sbAdmin();
  await setSetting(db, 'gform_url', u);
  const f = await formRows(db);
  return NextResponse.json({ ok: f.ok || !u, error: f.error || '', count: f.rows.length });
}
