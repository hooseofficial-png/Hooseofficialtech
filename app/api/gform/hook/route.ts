import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { sbAdmin } from '@/lib/supabase/server';
import { getSetting } from '@/lib/settings';
import { autoLink, formRows, findFormRow } from '@/lib/gform';
import { push, text } from '@/lib/line';

// Called by the Apps Script onFormSubmit trigger on the editor questionnaire sheet:
// a new response arrived → fill in the person who gave that email in LINE, and if they already said
// they'd sent it ("ยังไม่พบ…" was the last reply), confirm it now in their chat.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const digits = (x: string) => { const d = (x || '').replace(/\D/g, '').replace(/^66/, '0'); return /^0\d{8,9}$/.test(d) ? d : ''; };

export async function POST(req: Request) {
  const { key } = await req.json().catch(() => ({})) as { key?: string };
  const db = sbAdmin();
  const want = await getSetting(db, 'gform_key');
  const ok = !!want && !!key && key.length === want.length && timingSafeEqual(Buffer.from(key), Buffer.from(want));
  if (!ok) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const f = await formRows(db);
  if (!f.ok) return NextResponse.json({ ok: false });
  const linked = await autoLink(db, f.rows);

  // People waiting on "ยังไม่พบใบสมัคร…": confirm them now that their questionnaire is in.
  let confirmed = 0;
  const { data: waiting } = await db.from('line_users').select('line_user_id, full_name, email, phone')
    .eq('role', 'editor').eq('status', 'applying').neq('email', '');
  for (const u of waiting || []) {
    // Only people who were already told "ยังไม่พบใบสมัคร" (they said they sent it).
    const { data: told } = await db.from('line_messages').select('id').eq('line_user_id', u.line_user_id).eq('role', 'assistant')
      .like('content', 'ยังไม่พบใบสมัครที่ใช้อีเมล%').limit(1);
    if (!told?.length) continue;
    const { row } = findFormRow(f.rows, { email: u.email, phone: digits(u.phone), full_name: u.full_name });
    if (!row) continue;
    if (row.email && row.email !== u.email) {
      const { data: other } = await db.from('line_users').select('line_user_id').eq('email', row.email).neq('line_user_id', u.line_user_id).limit(1);
      if (other?.length) continue; // that response belongs to someone else
    }
    const now = new Date().toISOString();
    await db.from('line_users').update({ status: 'applied', applied_at: now, status_changed_at: now,
      ...(/^https?:\/\//.test(row.portfolio) ? { portfolio_url: row.portfolio.slice(0, 500) } : {}) }).eq('line_user_id', u.line_user_id);
    const msg = `ได้รับใบสมัครของคุณ${u.full_name || row.name || ''}เรียบร้อยแล้วค่ะ 🙏 กรุณารอการยืนยันจากทีม HOOSE ภายใน 1-3 วัน ในแชทนี้นะคะ ขอบคุณค่า`;
    try { await push(u.line_user_id, [text(msg)]); } catch (e) { console.error('gform confirm push', (e as Error).message); }
    await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: msg });
    confirmed++;
  }
  return NextResponse.json({ ok: true, linked, confirmed });
}
