import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin, STATUSES } from '@/lib/admin';
import { push, signLink, text, type LineMessage } from '@/lib/line';
import { OFFER_QUICK, createLetter, offerMessage } from '@/lib/letter-pdf';
import { MEETING_URL, resultCard, withQuickMenu } from '@/lib/line-cards';
import { docLinks } from '@/lib/line-docs';
import { formRows, rowPatch } from '@/lib/gform';
import { logEvent, recruitLinks } from '@/lib/recruit-server';
import { DOCS_BUCKET } from '@/lib/line-docs';
import { sbServer } from '@/lib/supabase/server';

const STAGE_TH: Record<string, string> = { applied: 'ตรวจผลงาน', interview: 'อนุมัติผลงาน → สัมภาษณ์', trial: 'สัมภาษณ์เสร็จสิ้น → ส่งผลงานทดลอง', offer: 'อนุมัติผลงานทดลอง → ตกลงรายละเอียดงาน',
  onboarding: 'ตกลงรายละเอียดงาน → ส่งเอกสาร', approved: 'ยืนยันตัวตนแล้ว → เสร็จสิ้น (ยินดีต้อนรับ)', active: 'เข้า ClickUp แล้ว → พร้อมรับงาน', rejected: 'ไม่ผ่าน', blocked: 'บล็อก' };
const STEP_TH: Record<string, string> = { interview_time: 'บันทึกเวลานัดสัมภาษณ์', interview_done: 'ยืนยัน: สัมภาษณ์แล้ว', no_show: 'ไม่มาตามนัด · ส่งลิงก์นัดใหม่',
  trial_resend: 'ส่งโจทย์ทดลองซ้ำ', offer_send: 'ส่งรายละเอียดงาน + เรทราคา', talked: 'คุยแล้ว → ผลงานทดลอง', trial_received: 'ได้รับผลงานทดลองแล้ว', offer_resend: 'ส่งรายละเอียดงานใหม่', move: 'ย้ายขั้น (ลากการ์ด)', docs_more: 'ขอเอกสารเพิ่ม', welcome_resend: 'ส่งการ์ดยินดีต้อนรับซ้ำ' };

// Admin · one applicant: profile + chat history (GET), change status / note and optionally message them on LINE (PATCH).
export const dynamic = 'force-dynamic';
export const maxDuration = 60; // Official Letter PDF (Chromium) can take ~10 s on a cold start

export async function GET(_: Request, { params }: { params: { id: string } }) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const db = sbAdmin();
  const [{ data: user }, { data: messages }, { data: events }] = await Promise.all([
    db.from('line_users').select('*').eq('line_user_id', params.id).maybeSingle(),
    db.from('line_messages').select('id, role, content, created_at').eq('line_user_id', params.id).order('id', { ascending: false }).limit(300),
    db.from('line_events').select('id, kind, label, detail, actor, created_at').eq('line_user_id', params.id).order('id', { ascending: true }).limit(300)
  ]);
  if (!user) return NextResponse.json({ error: 'not found' }, { status: 404 });
  return NextResponse.json({ user, messages: (messages || []).reverse(), events: events || [] });
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const b = await req.json().catch(() => ({})) as { step?: string; interview_at?: string | null; interview_join_url?: string; offer_scope?: string; trial_brief?: string; trial_due_at?: string | null; status?: string; note?: string; notify?: string; memory?: string; resolve?: boolean; interview_url?: string; clickup_user_id?: number | null; form_ts?: number; form_keep?: boolean; editor_type?: string | null; rate?: number | null; bank_name?: string; bank_account?: string; bot_paused?: boolean; delay_hours?: number };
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
  // ---- Journey v2: sub-steps inside a stage (each one is a human confirmation, logged) ----
  const nowIso = new Date().toISOString();
  if (b.interview_at !== undefined) {
    const at = b.interview_at ? new Date(b.interview_at) : null;
    if (at && isNaN(+at)) return NextResponse.json({ error: 'เวลานัดไม่ถูกต้อง' }, { status: 400 });
    patch.interview_at = at ? at.toISOString() : null; patch.interview_reminded_at = null;
    if (at) patch.interview_booked_at = nowIso;
  }
  if (typeof b.trial_brief === 'string') patch.trial_brief = b.trial_brief.trim().slice(0, 1500);
  if (b.trial_due_at !== undefined) {
    const d = b.trial_due_at ? new Date(b.trial_due_at) : null;
    if (d && isNaN(+d)) return NextResponse.json({ error: 'กำหนดส่งไม่ถูกต้อง' }, { status: 400 });
    patch.trial_due_at = d ? d.toISOString() : null;
  }
  if (b.step === 'interview_done') patch.interview_done_at = nowIso;
  if (b.step === 'no_show') { patch.interview_at = null; patch.interview_event = null; patch.interview_booked_at = null; patch.interview_reminded_at = null; }
  // "คุยแล้ว" moves to stage 3 without a brief (nothing sent); sending the brief (trial_resend / status+brief) starts the clock.
  const briefSent = (b.status === 'trial' && !!(b.trial_brief || '').trim()) || b.step === 'trial_resend';
  if (b.status === 'trial') { patch.interview_done_at = nowIso; patch.trial_submitted_at = null; patch.trial_reminded_at = null; patch.trial_sent_at = briefSent ? nowIso : null; }
  else if (briefSent) { patch.trial_sent_at = nowIso; patch.trial_submitted_at = null; patch.trial_reminded_at = null; }
  if (b.step === 'trial_received') patch.trial_submitted_at = nowIso;
  if (b.status === 'offer') { patch.offer_sent_at = null; patch.offer_answer = null; patch.offer_answered_at = null; }
  if (b.step === 'offer_send' || b.step === 'offer_resend') { patch.offer_sent_at = nowIso; patch.offer_answer = null; patch.offer_answered_at = null; }
  if (typeof b.offer_scope === 'string') patch.offer_scope = b.offer_scope.trim().slice(0, 2000);
  if (typeof b.interview_join_url === 'string') {
    const j = b.interview_join_url.trim();
    if (j && !/^https:\/\/\S+$/.test(j)) return NextResponse.json({ error: 'ลิงก์ Meet ต้องขึ้นต้นด้วย https://' }, { status: 400 });
    patch.interview_join_url = j || null;
  }
  if (b.status === 'onboarding') { patch.docs_sent_at = nowIso; patch.docs_submitted_at = null; patch.docs_verified_at = null; }
  if (b.step === 'docs_more') patch.docs_submitted_at = null;
  if (b.status === 'approved') { patch.docs_verified_at = nowIso; patch.welcome_sent_at = nowIso; }
  if (b.step === 'welcome_resend') patch.welcome_sent_at = nowIso;
  if (b.status === 'active') patch.clickup_joined_at = nowIso;
  if (b.clickup_user_id !== undefined) patch.clickup_user_id = b.clickup_user_id ? Number(b.clickup_user_id) : null;
  if (b.resolve) { patch.needs_attention = false; patch.attention_note = ''; }
  if (typeof b.bot_paused === 'boolean') patch.bot_paused = b.bot_paused;
  if (b.status === 'applied') patch.applied_at = new Date().toISOString();
  // Any stage move cancels a message still waiting to go out; "ไม่ผ่าน" at the interview queues its message instead (sent by the cron).
  const delayH = b.status === 'rejected' && b.delay_hours && b.delay_hours > 0 && b.delay_hours <= 72 ? b.delay_hours : 0;
  if (b.status) { patch.delayed_msg = null; patch.delayed_at = null; }
  if (delayH && (b.notify || '').trim()) { patch.delayed_msg = (b.notify || '').trim().slice(0, 2000); patch.delayed_at = new Date(Date.now() + delayH * 3600e3).toISOString(); }
  // Editor type + agreed price per piece; bank details (admin only, never sent to LINE or the assistant).
  if (b.editor_type !== undefined) {
    if (b.editor_type !== null && !['general', 'motion'].includes(b.editor_type)) return NextResponse.json({ error: 'bad editor_type' }, { status: 400 });
    patch.editor_type = b.editor_type;
  }
  if (b.rate !== undefined) {
    const n = b.rate === null ? null : Math.round(Number(b.rate));
    if (n !== null && !(n >= 0 && n <= 100000)) return NextResponse.json({ error: 'ราคาไม่ถูกต้อง' }, { status: 400 });
    patch.rate = n;
  }
  if (typeof b.bank_name === 'string') patch.bank_name = b.bank_name.trim().slice(0, 80);
  if (typeof b.bank_account === 'string') {
    const acc = b.bank_account.replace(/[^\d-]/g, '').slice(0, 30);
    patch.bank_account = acc;
  }
  const db = sbAdmin();
  if (b.step === 'offer_send' || b.step === 'offer_resend') {
    const { data: cur } = await db.from('line_users').select('rate, offer_scope, offer_scope_path').eq('line_user_id', params.id).single();
    if (!(b.rate ?? cur?.rate)) return NextResponse.json({ error: 'กรุณาใส่เรทราคาก่อนส่ง' }, { status: 400 });
    if (!cur?.offer_scope_path && !((b.offer_scope ?? cur?.offer_scope) || '').trim()) return NextResponse.json({ error: 'กรุณาใส่รูปแบบการทำงาน (หรือแนบ PDF) ก่อนส่ง' }, { status: 400 });
  }
  if (b.step === 'trial_resend' && !(b.trial_brief || '').trim()) return NextResponse.json({ error: 'กรุณาใส่โจทย์งานทดลอง' }, { status: 400 });
  // Attach a Google Form response to this person (when it wasn't matched automatically).
  if (b.form_ts) {
    const row = (await formRows(db)).rows.find(r => r.ts === Number(b.form_ts));
    if (!row) return NextResponse.json({ error: 'ไม่พบใบสมัครนี้ใน Google Sheets' }, { status: 404 });
    const all = rowPatch(row) as Record<string, string>;
    if (b.form_keep) {
      // Confirm from the pipeline: keep what the person typed in LINE, fill only what's missing + the portfolio.
      const { data: cur } = await db.from('line_users').select('full_name, email, phone').eq('line_user_id', params.id).maybeSingle();
      if (all.portfolio_url) patch.portfolio_url = all.portfolio_url;
      for (const k of ['full_name', 'email', 'phone'] as const) if (!cur?.[k] && all[k]) patch[k] = all[k];
    } else Object.assign(patch, all);
  }
  if (Object.keys(patch).length) {
    const { error } = await db.from('line_users').update(patch).eq('line_user_id', params.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (b.step === 'no_show') {
    const { data: c } = await db.from('line_users').select('no_show_count').eq('line_user_id', params.id).single();
    await db.from('line_users').update({ no_show_count: (c?.no_show_count || 0) + 1 }).eq('line_user_id', params.id);
  }
  // Timeline: who did what.
  const { data: { user: me } } = await sbServer().auth.getUser();
  const actor = me?.email || 'แอดมิน';
  if (b.status && STAGE_TH[b.status]) await logEvent(db, params.id, STAGE_TH[b.status], (b.notify || '').slice(0, 300), actor, 'stage');
  if (b.step && STEP_TH[b.step]) await logEvent(db, params.id, STEP_TH[b.step], b.step === 'interview_time' && patch.interview_at ? String(patch.interview_at) : '', actor);
  else if (b.interview_at !== undefined && !b.step) await logEvent(db, params.id, STEP_TH.interview_time, String(patch.interview_at || 'ล้างเวลา'), actor);
  let sent = false; let sendError = '';
  const msg = delayH ? '' : (b.notify || '').trim().slice(0, 2000);
  if (delayH) await logEvent(db, params.id, `ตั้งเวลาส่งข้อความ "ไม่ผ่าน" อีก ${delayH} ชม.`, String(patch.delayed_at), actor);
  if (msg) {
    try {
      const { data: u } = await db.from('line_users').select('role, status, survey_done_at, interview_url, profile_id, editor_type, rate, trial_brief, trial_due_at, offer_scope, offer_scope_path, full_name, display_name').eq('line_user_id', params.id).single();
      // Which card goes with this move: the new stage's card, or the current stage's card for a resend step.
      // Entering stage 4 is only a "passed" text; the work-scope card goes with offer_send.
      const cardStatus = (b.status === 'offer' ? '' : b.status) || ({ no_show: 'interview', trial_resend: 'trial', offer_send: 'offer', offer_resend: 'offer', docs_more: 'onboarding', welcome_resend: 'approved' } as Record<string, string>)[b.step || ''] || '';
      const docs = cardStatus === 'onboarding' ? await docLinks(db, u?.role ?? null) : [];
      const links = cardStatus === 'approved' ? await recruitLinks(db) : undefined;
      const scopeUrl = cardStatus === 'offer' && u?.offer_scope_path
        ? (await db.storage.from(DOCS_BUCKET).createSignedUrl(u.offer_scope_path, 60 * 24 * 3600)).data?.signedUrl || '' : '';
      const cardMsg = cardStatus ? resultCard(cardStatus, u?.role ?? null, msg, u?.interview_url || '', signLink(params.id), docs, u?.editor_type ?? null,
        { trialBrief: u?.trial_brief || '', trialDue: u?.trial_due_at, rate: u?.rate, scope: u?.offer_scope || '', scopeUrl, links }) : null;
      if (cardStatus === 'offer') {
        // Stage 4: the Official Letter as a PDF (short link) — answered by typing "ตอบรับ" / "ปฏิเสธ" in the chat.
        const letter = await createLetter(db, params.id);
        const body = offerMessage(u?.full_name || u?.display_name || '', letter.url, scopeUrl);
        await push(params.id, [{ type: 'text', text: body, quickReply: OFFER_QUICK } as unknown as LineMessage]);
        await db.from('line_messages').insert({ line_user_id: params.id, role: 'assistant', content: `[แอดมิน] ${body}` });
        await logEvent(db, params.id, 'ส่ง Official Letter (PDF)', letter.no, actor);
        sent = true;
      } else {
      await push(params.id, [withQuickMenu(cardMsg || text(msg), { role: u?.role ?? null, status: u?.status || '', profile_id: u?.profile_id ?? null, survey_done_at: u?.survey_done_at })]); sent = true;
      await db.from('line_messages').insert({ line_user_id: params.id, role: 'assistant', content: `[แอดมิน] ${msg}` });
      }
    } catch (e) { sendError = (e as Error).message; }
  }
  return NextResponse.json({ ok: true, sent, sendError });
}
