import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin, STATUSES } from '@/lib/admin';
import { push, signLink, text } from '@/lib/line';
import { MEETING_URL, resultCard, withQuickMenu } from '@/lib/line-cards';
import { docLinks } from '@/lib/line-docs';
import { formRows, rowPatch } from '@/lib/gform';

// Admin · one applicant: profile + chat history (GET), change status / note and optionally message them on LINE (PATCH).
export const dynamic = 'force-dynamic';

export async function GET(_: Request, { params }: { params: { id: string } }) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const db = sbAdmin();
  const [{ data: user }, { data: messages }] = await Promise.all([
    db.from('line_users').select('*').eq('line_user_id', params.id).maybeSingle(),
    db.from('line_messages').select('id, role, content, created_at').eq('line_user_id', params.id).order('id', { ascending: false }).limit(300)
  ]);
  if (!user) return NextResponse.json({ error: 'not found' }, { status: 404 });
  return NextResponse.json({ user, messages: (messages || []).reverse() });
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const b = await req.json().catch(() => ({})) as { status?: string; note?: string; notify?: string; memory?: string; resolve?: boolean; interview_url?: string; clickup_user_id?: number | null; form_ts?: number };
  const patch: Record<string, unknown> = {};
  if (b.status !== undefined) {
    if (!(STATUSES as readonly string[]).includes(b.status)) return NextResponse.json({ error: 'bad status' }, { status: 400 });
    patch.status = b.status; patch.status_changed_at = new Date().toISOString();
  }
  if (typeof b.note === 'string') patch.note = b.note.slice(0, 4000);
  if (typeof b.memory === 'string') patch.memory = b.memory.slice(0, 1500);
  if (typeof b.interview_url === 'string') {
    const url = b.interview_url.trim();
    if (url && !/^https:\/\/\S+$/.test(url)) return NextResponse.json({ error: 'ลิงก์สัมภาษณ์ต้องขึ้นต้นด้วย https://' }, { status: 400 });
    patch.interview_url = url.slice(0, 500);
  }
  if (b.status === 'interview' && !patch.interview_url) patch.interview_url = MEETING_URL;
  if (b.status === 'interview') patch.interview_booked_at = null; // they still need to book (and type "เสร็จสิ้น")
  if (b.clickup_user_id !== undefined) patch.clickup_user_id = b.clickup_user_id ? Number(b.clickup_user_id) : null;
  if (b.resolve) { patch.needs_attention = false; patch.attention_note = ''; }
  const db = sbAdmin();
  // Attach a Google Form response to this person (when it wasn't matched automatically).
  if (b.form_ts) {
    const row = (await formRows(db)).rows.find(r => r.ts === Number(b.form_ts));
    if (!row) return NextResponse.json({ error: 'ไม่พบใบสมัครนี้ใน Google Sheets' }, { status: 404 });
    Object.assign(patch, rowPatch(row));
  }
  if (Object.keys(patch).length) {
    const { error } = await db.from('line_users').update(patch).eq('line_user_id', params.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }
  let sent = false; let sendError = '';
  const msg = (b.notify || '').trim().slice(0, 2000);
  if (msg) {
    try {
      const { data: u } = await db.from('line_users').select('role, status, survey_done_at, interview_url, profile_id').eq('line_user_id', params.id).single();
      const docs = b.status === 'onboarding' ? await docLinks(db, u?.role ?? null) : [];
      const cardMsg = b.status ? resultCard(b.status, u?.role ?? null, msg, u?.interview_url || '', signLink(params.id), docs) : null;
      await push(params.id, [withQuickMenu(cardMsg || text(msg), { role: u?.role ?? null, status: u?.status || '', profile_id: u?.profile_id ?? null, survey_done_at: u?.survey_done_at })]); sent = true;
      await db.from('line_messages').insert({ line_user_id: params.id, role: 'assistant', content: `[แอดมิน] ${msg}` });
    } catch (e) { sendError = (e as Error).message; }
  }
  return NextResponse.json({ ok: true, sent, sendError });
}
