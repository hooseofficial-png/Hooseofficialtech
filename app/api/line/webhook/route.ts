import { NextResponse } from 'next/server';
import { logEvent, recruitLinks } from '@/lib/recruit-server';
import { GROUP_HELLO } from '@/lib/line-groups';
import { LEAVE_RE, leaveItems, leaveLine, releaseLeave, type LeaveItem } from '@/lib/leave';
import { docLinks } from '@/lib/line-docs';
import { sbAdmin } from '@/lib/supabase/server';
import { getProfile, groupName, lineConfigured, reply, signLink, splitReply, startLoading, text, verifySignature, type LineMessage } from '@/lib/line';
import { leaveCard, ACCOUNT_DONE_TEXTS, DONE_RE, DONE_TEXTS, FINISH_HINT, applyRoleCard, filesCard, nextStepCard, resultCard, staffLoginCard, statusCard, welcomeCard, withQuickMenu } from '@/lib/line-cards';
import { claimProject } from '@/lib/editing-engine';
import { formRows, rowPatch, findFormRow } from '@/lib/gform';
import { answer, fallbackFor, isMember, type LineUser } from '@/lib/line-agent';

// HOOSE Official LINE OA webhook.
// LINE Developers → Messaging API → Webhook URL: https://app.hooseofficial.site/api/line/webhook
//  follow          → save the person, send the welcome card (3 role buttons)
//  postback role   → save the role, send the next recruiting step
//  postback oc     → Open Call answer (accept / decline) saved to open_call_responses
//  text message    → "เมนู" welcome card · "สมัคร" next application step · applicants still applying are
//                    walked through name → position → best work without AI · everything else goes to the AI
//                    (typing dots; long answers split into 2 bubbles)
// Always answers 200 so LINE does not retry; failures are logged.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type LineEvent = {
  type: string; replyToken?: string;
  source?: { type: string; userId?: string; groupId?: string; roomId?: string };
  message?: { type: string; text?: string };
  postback?: { data?: string };
};

const MENU = /^(เมนู|menu|เริ่มใหม่|start)$/i;
const USER_COLS = 'line_user_id, display_name, full_name, phone, email, role, status, position, portfolio_url, memory, survey, survey_done_at, profile_id, interview_booked_at, bot_paused, editor_type, interview_at, trial_url, trial_sent_at, trial_submitted_at, offer_sent_at, offer_answer, docs_submitted_at, rate';
const VIP_APPLY = /^สมัครนักตัดต่อพิเศษ\s*(ค่ะ|คะ|ครับ|นะคะ|นะครับ)?[!！.]*$/;
const LOGIN = /^(เข้าสู่ระบบ|ล็อกอิน|login|sign ?in|ทีมงาน|ทีมงาน hoose)$/i;
const APPLY = /^(สมัคร|ใบสมัคร|apply|liff|ฟอร์ม|ฟอร์มสมัคร)$/i;
const STATUS = /^(สถานะ|สถานะของฉัน|สถานะงาน|status|เช็กสถานะ|เช็คสถานะ)$/i;
const URL_RE = /https?:\/\/[^\s]+/i;
const FORM_DONE = DONE_RE;
const DONE_WORD = DONE_RE;
/** "นัดมีทติ้งเรียบร้อย", "จองเวลาแล้ว" … after the interview card. */
const BOOKED = /(นัด|จอง|เลือกเวลา|มีท|meeting|calendly).*(แล้ว|เรียบร้อย|เสร็จ|done)/i;
const QUESTION = /[?？]|ไหม|มั้ย|อะไร|ยังไง|อย่างไร|เท่าไหร่|เท่าไร|ทำไม|เมื่อไหร่|กี่/;

export async function POST(req: Request) {
  const raw = await req.text();
  if (!lineConfigured()) return NextResponse.json({ error: 'LINE is not configured' }, { status: 503 });
  if (!verifySignature(raw, req.headers.get('x-line-signature'))) return NextResponse.json({ error: 'bad signature' }, { status: 401 });

  let events: LineEvent[] = [];
  try { events = JSON.parse(raw).events || []; } catch { return NextResponse.json({ ok: true }); }

  const db = sbAdmin();
  for (const ev of events) {
    try { await handle(db, ev); } catch (e) { console.error('line event failed', ev.type, (e as Error).message); }
  }
  return NextResponse.json({ ok: true });
}

async function upsertUser(db: ReturnType<typeof sbAdmin>, userId: string, following = true): Promise<LineUser> {
  const { data: found } = await db.from('line_users').select(USER_COLS).eq('line_user_id', userId).maybeSingle();
  if (found) {
    await db.from('line_users').update({ last_seen_at: new Date().toISOString(), following }).eq('line_user_id', userId);
    return found as LineUser;
  }
  const p = await getProfile(userId);
  const { data, error } = await db.from('line_users')
    .upsert({ line_user_id: userId, display_name: p?.displayName || '', picture_url: p?.pictureUrl || '', following }, { onConflict: 'line_user_id' })
    .select(USER_COLS).single();
  if (error) throw error;
  return data as LineUser;
}

async function handle(db: ReturnType<typeof sbAdmin>, ev: LineEvent) {
  // Groups: the bot only posts the daily summary there — it records join/leave and never answers chat.
  if (ev.source?.type === 'group' && ev.source.groupId) {
    const gid = ev.source.groupId;
    if (ev.type === 'join') {
      await db.from('line_groups').upsert({ group_id: gid, name: await groupName(gid), active: true, joined_at: new Date().toISOString() }, { onConflict: 'group_id' });
      await reply(ev.replyToken || '', [text(GROUP_HELLO)]); // a reply costs no message quota
    }
    if (ev.type === 'leave') await db.from('line_groups').update({ active: false }).eq('group_id', gid);
    return;
  }
  const userId = ev.source?.userId;
  if (!userId || ev.source?.type !== 'user') return;

  if (ev.type === 'unfollow') { await db.from('line_users').update({ following: false }).eq('line_user_id', userId); return; }

  // Show the "typing…" animation straight away (before any lookup), for every message and button tap.
  // LINE only shows it while the person has the chat open; it stops as soon as our reply arrives.
  const loading = ev.type === 'message' || ev.type === 'postback' ? startLoading(userId, 20) : Promise.resolve();
  const u = await upsertUser(db, userId);
  await loading;
  if (!ev.replyToken) return;

  // An admin took over this chat: น้องฮูส stays quiet, messages are still logged for the admin page.
  if (u.bot_paused && (ev.type === 'message' || ev.type === 'postback')) {
    const said = ev.type === 'message' ? (ev.message?.type === 'text' ? (ev.message.text || '').slice(0, 4000) : `[ส่ง${ev.message?.type || 'ไฟล์'}]`) : '[กดปุ่ม]';
    await db.from('line_messages').insert({ line_user_id: userId, role: 'user', content: said });
    await db.from('line_users').update({ needs_attention: true, attention_at: new Date().toISOString(), attention_note: 'แอดมินคุยเอง · มีข้อความใหม่: ' + said.slice(0, 120) }).eq('line_user_id', userId);
    return;
  }

  if (ev.type === 'follow') { await reply(ev.replyToken, [welcomeCard(u.display_name)]); return; }

  if (ev.type === 'postback') {
    const q = new URLSearchParams(ev.postback?.data || '');
    // First question on the welcome card: HOOSE team member, or here to apply?
    if (q.get('action') === 'who') {
      const staff = q.get('v') === 'staff';
      await db.from('line_messages').insert({ line_user_id: userId, role: 'user', content: staff ? 'เข้าสู่ระบบ HOOSE' : 'สมัครนักตัดต่อ' });
      if (staff) { await staffStart(db, u, ev.replyToken); return; }
      await pickRole(db, u, 'editor', ev.replyToken);
      return;
    }
    if (q.get('action') === 'role' && ['editor', 'crew', 'manager'].includes(q.get('v') || '')) {
      await pickRole(db, u, q.get('v')!, ev.replyToken);
    }
    if (q.get('action') === 'oc') await openCallAnswer(db, u, q, ev.replyToken);
    if (q.get('action') === 'ed') await claimEditing(db, u, q.get('c') || '', ev.replyToken);
    if (q.get('action') === 'offer') await offerAnswer(db, u, q.get('a') || '', ev.replyToken);
    if (q.get('action') === 'leave') await leaveAnswer(db, u, Number(q.get('id')), q.get('a') === 'yes', ev.replyToken || '');
    return;
  }

  if (ev.type === 'message') {
    // Pictures, stickers, files…: no reply (keeps the chat quiet); logged so the team sees it on the person's page.
    if (ev.message?.type !== 'text') {
      const kind: Record<string, string> = { image: 'รูปภาพ', video: 'วิดีโอ', audio: 'เสียง', file: 'ไฟล์', sticker: 'สติกเกอร์', location: 'ตำแหน่ง' };
      await db.from('line_messages').insert({ line_user_id: userId, role: 'user', content: `[ส่ง${kind[ev.message?.type || ''] || 'ไฟล์'}]` });
      return;
    }
    const msg = (ev.message.text || '').trim();
    const quick = (m: LineMessage) => withQuickMenu(m, u);
    if (MENU.test(msg)) { await reply(ev.replyToken, [welcomeCard(u.display_name)]); return; }
    // Hand-picked editors (the owner's own picks): "สมัครนักตัดต่อพิเศษ" skips portfolio, interview, trial and offer → stage 5 documents.
    if (VIP_APPLY.test(msg)) { await vipStart(db, u, msg, ev.replyToken); return; }
    if (LOGIN.test(msg)) { await reply(ev.replyToken, [staffLoginCard(signLink(userId))]); return; }
    if (APPLY.test(msg)) { await reply(ev.replyToken, [u.role === 'crew' && ['new', 'applying'].includes(u.status) ? text(crewPrompt(u)) : u.role ? nextStepCard(u.role) : applyRoleCard()]); return; }
    if (STATUS.test(msg) && ['approved', 'active'].includes(u.status)) { await reply(ev.replyToken, [quick(statusCard(u))]); return; }
    // Typed "รับงานนี้": take the newest Open Call still open for this editor.
    if (/^รับงาน(นี้)?\s*(ค่ะ|ครับ|คะ|นะคะ)?[!！.]*$/.test(msg) && u.role === 'editor') {
      const { data: calls } = await db.from('editing_calls').select('id, exclude_line_user_id').eq('status', 'open')
        .gte('created_at', new Date(Date.now() - 14 * 864e5).toISOString()).order('created_at', { ascending: false }).limit(10);
      const c = (calls || []).find(x => !(x.exclude_line_user_id || '').split(',').includes(userId));
      if (c) { await claimEditing(db, u, c.id, ev.replyToken); return; }
      await reply(ev.replyToken, [text('ตอนนี้ยังไม่มีงานที่เปิดรับอยู่ค่ะ 🙏 มีงานใหม่เมื่อไหร่ น้องฮูสจะส่งมาให้ก่อนเลยนะคะ')]);
      return;
    }

    // Interview: they booked a time on the card → "เสร็จสิ้น".
    if (u.status === 'interview' && (DONE_WORD.test(msg) || BOOKED.test(msg))) {
      const now = new Date().toISOString(); const name = u.full_name || u.display_name || '';
      await db.from('line_users').update({ interview_booked_at: now, needs_attention: true, attention_note: 'แจ้งว่านัดเวลาคุยแล้ว', attention_at: now }).eq('line_user_id', userId);
      await logEvent(db, userId, 'ผู้สมัครแจ้งว่านัดเวลาแล้ว', msg, 'ผู้สมัคร', 'candidate');
      const out = [`รับทราบการนัดหมายของคุณ${name} แล้วค่ะ น้องฮูสจะแจ้งเตือนในแชทนี้ 1 ชั่วโมงก่อนเวลานัด และหลังสัมภาษณ์ทีมจะแจ้งขั้นตอนถัดไปค่ะ`];
      await db.from('line_messages').insert([{ line_user_id: userId, role: 'user', content: msg }, { line_user_id: userId, role: 'assistant', content: out.join('\n') }]);
      await reply(ev.replyToken, out.map(t => text(t)));
      return;
    }
    // Trial work: they send the link, then "เสร็จสิ้น" (or both at once).
    if (u.status === 'trial' && u.trial_sent_at && !u.trial_submitted_at && (URL_RE.test(msg) || DONE_WORD.test(msg))) {
      const link = msg.match(URL_RE)?.[0] || u.trial_url || '';
      const now = new Date().toISOString(); const name = u.full_name || u.display_name || '';
      let out: string;
      const saysDone = DONE_WORD.test(msg.replace(URL_RE, '').trim());
      if (link && saysDone) {
        await db.from('line_users').update({ trial_url: link, trial_submitted_at: now, needs_attention: true, attention_note: 'ส่งผลงานทดลองแล้ว · รอทีมตรวจ', attention_at: now }).eq('line_user_id', userId);
        await logEvent(db, userId, 'ส่งผลงานทดลองแล้ว', link, 'ผู้สมัคร', 'candidate');
        out = `ได้รับผลงานทดลองของคุณ${name} เรียบร้อยแล้วค่ะ ทีม HOOSE จะตรวจและแจ้งผลในแชทนี้ค่ะ`;
      } else if (link) {
        await db.from('line_users').update({ trial_url: link }).eq('line_user_id', userId);
        out = 'ได้รับลิงก์แล้วค่ะ หากส่งครบแล้ว กรุณาพิมพ์ "เสร็จสิ้น" ในแชทนี้ค่ะ';
      } else out = 'กรุณาส่งลิงก์ผลงานทดลอง (Google Drive / YouTube) ในแชทนี้ก่อน แล้วพิมพ์ "เสร็จสิ้น" ค่ะ';
      await db.from('line_messages').insert([{ line_user_id: userId, role: 'user', content: msg }, { line_user_id: userId, role: 'assistant', content: out }]);
      await reply(ev.replyToken, [text(out)]);
      return;
    }
    // Account step: they say they're done; check the link actually happened.
    if (u.status === 'approved' && DONE_WORD.test(msg)) {
      const name = u.full_name || u.display_name || '';
      const out = u.profile_id
        ? [u.role === 'editor' ? text(`บัญชี HOOSE ของคุณ${name} พร้อมแล้วค่ะ ขั้นสุดท้าย ทีมจะเพิ่มคุณเข้า ClickUp Workspace และแจ้งในแชทนี้เมื่อพร้อมเริ่มรับงานค่ะ`) : resultCard('active', u.role, ACCOUNT_DONE_TEXTS.join(' '))!]
        : [text(`ยังไม่พบบัญชี HOOSE ที่ผูกกับ LINE ของคุณ${name} ค่ะ กรุณากดปุ่มด้านล่างเพื่อสร้างบัญชีหรือเข้าสู่ระบบ แล้วพิมพ์ "เสร็จสิ้น" อีกครั้งค่ะ`),
           resultCard('approved', u.role, 'สร้างบัญชี / เข้าสู่ระบบ HOOSE', '', signLink(userId), [], u.editor_type ?? null, { links: await recruitLinks(db) })!];
      await db.from('line_messages').insert([{ line_user_id: userId, role: 'user', content: msg }, { line_user_id: userId, role: 'assistant', content: u.profile_id ? '[บัญชีพร้อมแล้ว]' : '[ส่งลิงก์สร้างบัญชีอีกครั้ง]' }]);
      await reply(ev.replyToken, out);
      return;
    }

    // Onboarding: documents read + data form sent → "เสร็จสิ้น" → create a HOOSE account.
    // Documents: personal data form + signed documents → "เสร็จสิ้น" → the team checks and verifies identity (within 3 days).
    if (u.status === 'onboarding' && FORM_DONE.test(msg) && !u.docs_submitted_at) {
      const now = new Date().toISOString();
      await db.from('line_users').update({ docs_submitted_at: now, needs_attention: true, attention_note: 'ส่งเอกสารแล้ว · รอทีมตรวจและยืนยันตัวตน (ภายใน 3 วัน)', attention_at: now }).eq('line_user_id', userId);
      await logEvent(db, userId, 'ส่งข้อมูลส่วนตัวและเอกสารแล้ว', '', 'ผู้สมัคร', 'candidate');
      const name = u.full_name || u.display_name || '';
      const out = `ได้รับข้อมูลและเอกสารของคุณ${name} แล้วค่ะ ทีม HOOSE จะตรวจเอกสารและยืนยันตัวตนภายใน 3 วัน แล้วแจ้งผลในแชทนี้ค่ะ`;
      await db.from('line_messages').insert([{ line_user_id: userId, role: 'user', content: msg }, { line_user_id: userId, role: 'assistant', content: out }]);
      await reply(ev.replyToken, [text(out)]);
      return;
    }

    // Editor applicants: contact details, then the form; matched by their own email.
    if (u.role === 'editor' && ['new', 'applying'].includes(u.status)) {
      const ed = await editorIntake(db, u, msg);
      if (ed) {
        await db.from('line_messages').insert([{ line_user_id: userId, role: 'user', content: msg.slice(0, 4000) },
          { line_user_id: userId, role: 'assistant', content: ed.map(m => m.type === 'text' ? (m as { text: string }).text : '[การ์ดแบบสอบถาม]').join('\n') }]);
        await reply(ev.replyToken, ed);
        return;
      }
    }

    // Production crew / general route: name, email, phone first, then sign up and start a project.
    const st = await staffIntake(db, u, msg);
    if (st) {
      await db.from('line_messages').insert([{ line_user_id: userId, role: 'user', content: msg.slice(0, 4000) }, { line_user_id: userId, role: 'assistant', content: st.log }]);
      await reply(ev.replyToken, st.msgs);
      return;
    }

    // Application intake: fixed steps, no AI needed.
    const out = await intake(db, u, msg);
    if (out) {
      await db.from('line_messages').insert([{ line_user_id: userId, role: 'user', content: msg.slice(0, 4000) }, { line_user_id: userId, role: 'assistant', content: out.join('\n') }]);
      await reply(ev.replyToken, out.map(t => text(t)));
      return;
    }

    // Team member sick / on leave: list their jobs due within 14 days and ask to release them.
    if (isMember(u) && (u.role === 'editor' || u.role === 'crew') && LEAVE_RE.test(msg)) {
      await leaveStart(db, u, msg, ev.replyToken || '');
      return;
    }
    // Stage 4 reply by text: "ตอบรับ" / "ขอคุยเพิ่ม" after the work-detail message.
    // A test Official Letter (sent from the settings) is answered the same way, without touching the pipeline.
    if (u.status !== 'offer' && (OFFER_YES.test(msg) || OFFER_NO.test(msg))) {
      const { data: t } = await db.from('offer_letters').select('code').eq('line_user_id', userId).eq('test', true).is('answer', null)
        .gte('sent_at', new Date(Date.now() - 2 * 864e5).toISOString()).order('sent_at', { ascending: false }).limit(1).maybeSingle();
      if (t) {
        await db.from('offer_letters').update({ answer: OFFER_NO.test(msg) ? 'declined' : 'accepted', answered_at: new Date().toISOString() }).eq('code', t.code);
        const out = OFFER_NO.test(msg) ? DECLINE_REPLY : 'เราได้คำตอบของคุณแล้ว ทีมงานจะเข้ามาตอบในแชทนี้ ขอบคุณค่ะ';
        await db.from('line_messages').insert([{ line_user_id: userId, role: 'user', content: msg }, { line_user_id: userId, role: 'assistant', content: out }]);
        await reply(ev.replyToken || '', [text(out)]);
        return;
      }
    }
    if (u.status === 'offer' && u.offer_sent_at && !u.offer_answer && (OFFER_YES.test(msg) || OFFER_NO.test(msg) || OFFER_TALK.test(msg))) {
      await offerAnswer(db, u, OFFER_NO.test(msg) ? 'no' : OFFER_YES.test(msg) ? 'yes' : 'talk', ev.replyToken, msg);
      return;
    }
    // Applicants after the application: anything that isn't a question (or a step reply handled above) gets no
    // automatic answer — it is tagged "รอแอดมินตอบ" for the team, so the bot never repeats itself or guesses.
    if (u.role && !isMember(u) && WAITING_STAGES.includes(u.status) && !isQuestion(msg)) {
      await db.from('line_messages').insert({ line_user_id: userId, role: 'user', content: msg.slice(0, 4000) });
      await waitAdmin(db, userId, msg);
      return;
    }

    await startLoading(userId, 40); // AI answers take longer: extend the animation
    // Two messages in a row (e.g. two questions): the newest one answers all unanswered messages, in order.
    // Not for editor applicants (recruiting chat stays exactly as it is).
    let input = msg; let logged = false;
    if (u.role !== 'editor' || isMember(u)) {
      const { data: mine } = await db.from('line_messages').insert({ line_user_id: userId, role: 'user', content: msg.slice(0, 4000) }).select('id').single();
      logged = true;
      await new Promise(r => setTimeout(r, 1500));
      const { data: recent } = await db.from('line_messages').select('id, role, content').eq('line_user_id', userId).order('id', { ascending: false }).limit(6);
      if (mine && (recent || []).some(m => m.role === 'user' && m.id > mine.id)) return; // a newer message will answer this one too
      const pending: string[] = [];
      for (const m of recent || []) { if (m.role !== 'user') break; pending.unshift(m.content); }
      if (pending.length > 1) input = pending.map((t, i) => `${i + 1}) ${t}`).join('\n');
    }
    const fb = fallbackFor(u);
    let ans: { text: string; card: string | null; fallback?: boolean; files?: { name: string; url: string; category: string }[] } = { text: fb.text, card: fb.card, fallback: true };
    try { ans = await answer(db, u, input, { logged }); }
    catch (e) {
      // Logged for the team (Vercel logs + admin page); the user only sees a friendly line.
      const why = (e as Error).message;
      console.error('line agent failed', why);
      await db.from('line_users').update({ needs_attention: true, attention_note: 'มีปัญหา · ผู้ช่วยตอบไม่ได้: ' + why.slice(0, 300), attention_at: new Date().toISOString() }).eq('line_user_id', userId);
    }
    // No real answer (or only "the team will reply"): don't guess — tag "รอแอดมินตอบ"; applicants get no auto text at all.
    const holding = ans.fallback || /จะ(ช่วย)?ตรวจสอบและตอบกลับ|จะตอบกลับในแชทนี้/.test(ans.text);
    if (holding && !!u.role) {
      await waitAdmin(db, userId, msg);
      if (!isMember(u) && WAITING_STAGES.includes(u.status)) return;
    }
    // One bubble per answer when the assistant answered several questions (separated by a "---" line).
    const parts = ans.text.split(/\n\s*-{3,}\s*\n/).map(x => x.trim()).filter(Boolean);
    let msgs: LineMessage[] = (parts.length > 1 ? parts : splitReply(ans.text)).map(t => text(t));
    msgs = await noRepeat(db, u, msg, msgs, 1); // the answer itself is already logged
    if (ans.files?.length) msgs.push(filesCard(ans.files));
    msgs = msgs.slice(-5);
    if (!msgs.length) return;
    if (ans.card === 'welcome') msgs.push(welcomeCard(u.display_name));
    if (ans.card === 'form' && u.role === 'editor' && !(await lastBotTextBefore(db, userId)).includes('แบบสอบถาม')) msgs.push(nextStepCard('editor'));
    if (ans.card === 'status' && ['approved', 'active'].includes(u.status)) msgs.push(statusCard(u));
    if (!msgs.length) return;
    msgs[msgs.length - 1] = quick(msgs[msgs.length - 1]);
    await reply(ev.replyToken, msgs);
  }
}

/** Role chosen (welcome "สมัครนักตัดต่อ", or the position card): start that application. */
async function pickRole(db: ReturnType<typeof sbAdmin>, u: LineUser, role: string, replyToken: string) {
  const fresh = ['new', 'applying'].includes(u.status);
  const status = fresh ? 'applying' : u.status;
  await db.from('line_users').update({ role, status, ...(fresh ? { status_changed_at: new Date().toISOString() } : {}) }).eq('line_user_id', u.line_user_id);
  const nu = { ...u, role, status };
  if (role === 'editor' && fresh) {
    const q = editorNext(nu);
    const out: LineMessage[] = q ? [text(EDITOR_INTRO), text(q)] : [nextStepCard('editor')];
    await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: q ? EDITOR_INTRO + '\n' + q : '[การ์ดแบบสอบถาม]' });
    await reply(replyToken, out);
    return;
  }
  await reply(replyToken, [role === 'crew' && fresh ? text(crewPrompt(nu)) : nextStepCard(role)]);
}

// ---------- Production crew / general: name → email → phone in chat, then account + project ----------
const STAFF_INTRO = 'ทีมงานโปรดักชันมาแล้ว 🎬 ยินดีต้อนรับเข้ากองค่ะ! ก่อนเริ่ม ขอข้อมูลติดต่อ 3 ข้อสั้นๆ นะคะ';
const STAFF_FOUND = 'เจอบัญชี HOOSE ของคุณแล้วค่ะ 🎉 กดปุ่มด้านล่างเพื่อเข้าสู่ระบบ แล้วน้องฮูสจะดึงโปรเจกต์ของคุณมาให้เลย';
const STAFF_READY = 'ขอบคุณค่ะ 🙏 ข้อมูลครบแล้ว ขั้นต่อไป กดปุ่มด้านล่างเพื่อสร้างบัญชีหรือเข้าสู่ระบบ HOOSE แล้วสร้างโปรเจกต์ใหม่ หรือเข้าร่วมด้วย Party Code ได้เลยค่ะ';
const staffRoute = (u: LineUser) => u.role === 'crew' && !u.profile_id && ['new', 'applying'].includes(u.status);

/** "เข้าสู่ระบบ HOOSE": contact details first (if missing), then the sign-in / sign-up card. */
async function staffStart(db: ReturnType<typeof sbAdmin>, u: LineUser, replyToken: string) {
  if (u.profile_id && ['approved', 'active'].includes(u.status)) {
    const t = 'เชื่อมบัญชี HOOSE ไว้แล้วค่ะ 💙 ถามน้องฮูสได้เลย เช่น "สรุปโปรเจกต์" "ตำแหน่งในกอง" "ขอ call sheet" "เช็กสถานะงาน"';
    await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: t });
    await reply(replyToken, [text(t)]); return;
  }
  // Editor applicants keep their recruiting flow; only the sign-in card.
  if (u.role === 'editor') { await reply(replyToken, [staffLoginCard(signLink(u.line_user_id))]); return; }
  const fresh = u.status === 'new';
  await db.from('line_users').update({ role: 'crew', ...(fresh ? { status: 'applying', status_changed_at: new Date().toISOString() } : {}) }).eq('line_user_id', u.line_user_id);
  const nu = { ...u, role: 'crew', status: fresh ? 'applying' : u.status } as LineUser;
  const q = editorNext(nu);
  const out: LineMessage[] = q ? [text(STAFF_INTRO), text(q)] : [text(STAFF_READY), staffLoginCard(signLink(u.line_user_id))];
  await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: q ? STAFF_INTRO + '\n' + q : STAFF_READY + '\n[การ์ดเข้าสู่ระบบ]' });
  await reply(replyToken, out);
}

/** Production crew route: read name / email / phone from any message; when complete, the sign-in card. */
async function staffIntake(db: ReturnType<typeof sbAdmin>, u: LineUser, msg: string): Promise<{ msgs: LineMessage[]; log: string } | null> {
  if (!staffRoute(u) || !editorNext(u)) return null;
  const last = await lastBotText(db, u.line_user_id);
  const got = contactBits(msg, u);
  if (got.email) {
    const { data: other } = await db.from('line_users').select('line_user_id').eq('email', got.email).neq('line_user_id', u.line_user_id).limit(1);
    if (other?.length) { const t = 'อีเมลนี้ถูกใช้กับบัญชี LINE อื่นแล้วค่ะ กรุณาพิมพ์อีเมลอื่น หรือติดต่อทีม HOOSE ค่ะ'; return { msgs: [text(t)], log: t }; }
  }
  let found = false;
  if (got.email) {
    // Already has a HOOSE account with this email: fill what's missing from it, go straight to sign-in.
    const { data: acct } = await db.from('profiles').select('full_name, phone').eq('email', got.email).maybeSingle();
    if (acct) {
      found = true;
      if (!u.full_name && !got.full_name && acct.full_name) got.full_name = acct.full_name;
      const ph = phoneDigits(acct.phone || '');
      if (!u.phone && !got.phone && ph) got.phone = ph;
    }
  }
  if (Object.keys(got).length) {
    await db.from('line_users').update(got).eq('line_user_id', u.line_user_id);
    Object.assign(u, got);
  } else if (QUESTION.test(msg)) return null; // a question: the assistant answers it
  const q = editorNext(u);
  if (!q || found) {
    const head = found ? STAFF_FOUND : STAFF_READY;
    return { msgs: [text(head), staffLoginCard(signLink(u.line_user_id))], log: head + '\n[การ์ดเข้าสู่ระบบ]' };
  }
  const t = !Object.keys(got).length && (q === last || last.endsWith(q)) ? (ASK_AGAIN[q] || q) : q;
  return { msgs: [text(t)], log: t };
}

// ---------- Editor applicants: name → email → phone in chat, then the Google Form ----------
const EDITOR_INTRO = 'ก่อนตอบแบบสอบถาม ขอข้อมูลติดต่อ 3 ข้อสั้นๆ นะคะ 😊';
const ASK_NAME = 'กรุณาพิมพ์ชื่อ-นามสกุลจริงของคุณค่ะ';
const ASK_EMAIL_FIRST = 'กรุณาพิมพ์อีเมลส่วนตัวของคุณค่ะ (ใช้อีเมลเดียวกันตอนตอบแบบสอบถามนะคะ)';
const ASK_PHONE = 'กรุณาพิมพ์เบอร์โทรศัพท์ที่ติดต่อได้ค่ะ';
const ASK_EMAIL = 'ขอบคุณค่ะ 🙏 กรุณาพิมพ์อีเมลที่คุณใช้ตอบแบบสอบถาม ในแชทนี้ เพื่อยืนยันว่าเป็นของคุณค่ะ';
/** "ส่งแล้วครับ", "กรอกไปแล้วค่ะ", "ตอบแบบสอบถามเรียบร้อย"… = done (once name, email and phone are given). */
const EDITOR_DONE = /^(?:(?:ส่ง|กรอก|ตอบ|ทำ)(?:แบบสอบถาม|ฟอร์ม|ใบสมัคร)?\s*(?:ไป)?\s*(?:แล้ว|เรียบร้อย(?:แล้ว)?|เสร็จ(?:แล้ว)?)|เสร็จสิ้น(?:แล้ว)?|เรียบร้อย(?:แล้ว)?|เสร็จแล้ว|done)\s*(?:นะ)?\s*(?:ค่ะ|ครับ|คะ|นะคะ|จ้า|จ้ะ|คับ|ค่า|ฮะ|ครับผม)?[!！.\s]*$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const cleanEmail = (x: string) => x.trim().toLowerCase().replace(/[\u200b\s]/g, '');
const phoneDigits = (x: string) => { const d = x.replace(/\D/g, '').replace(/^66/, '0'); return /^0\d{8,9}$/.test(d) ? d : ''; };
const NOT_FOUND = (e: string) => `ยังไม่พบใบสมัครที่ใช้อีเมล ${e} ค่ะ ถ้าเพิ่งกดส่ง เดี๋ยวน้องฮูสเช็กให้อีกครั้งและแจ้งในแชทนี้นะคะ 🙏 ถ้าในแบบสอบถามใช้อีเมลอื่น พิมพ์อีเมลนั้นมาได้เลยค่ะ`;

/** The next contact detail to ask an editor applicant for ('' = all given). Never asks twice. */
function editorNext(u: LineUser) {
  if (!u.full_name) return ASK_NAME;
  if (!u.email) return ASK_EMAIL_FIRST;
  if (!u.phone) return ASK_PHONE;
  return '';
}

/** The same question in other words, when the bot would otherwise repeat itself word for word. */
const ASK_AGAIN: Record<string, string> = {
  [ASK_NAME]: 'ขอชื่อ-นามสกุลจริงอีกครั้งนะคะ พิมพ์มาได้เลย เช่น สมชาย ใจดี 😊',
  [ASK_EMAIL_FIRST]: 'ขออีเมลส่วนตัวอีกครั้งนะคะ เช่น name@gmail.com (ใช้อีเมลเดียวกับตอนตอบแบบสอบถาม)',
  [ASK_PHONE]: 'ขอเบอร์โทรที่ติดต่อได้อีกครั้งนะคะ เช่น 0812345678'
};
const CHAT_WORDS = /ครับ|ค่ะ|ขอบคุณ|ได้เลย|โอเค|ok|สวัสดี|สนใจ|สมัคร|งาน|ตัดต่อ|ฟอร์ม|แบบสอบถาม|เสร็จ|เรียบร้อย|ส่งแล้ว|ยังไม่|รอ|ไม่ได้|ทำไม|เฟส|ติดต่อ/i;
const POLITE = /\s*(ครับผม|ครับ|คับ|ค่ะ|คะ|ค่า|นะคะ|นะครับ|จ้า|จ้ะ|ฮะ)\s*$/;
/** Name / email / phone found anywhere in one message (only fields still missing). */
function contactBits(msg: string, u: LineUser): Record<string, string> {
  const out: Record<string, string> = {};
  let rest = ' ' + msg.replace(/\n+/g, ' ') + ' ';
  const em = rest.match(/[^\s@]+@[^\s@]+\.[a-z]{2,}/i);
  if (em) { if (!u.email) out.email = cleanEmail(em[0]); rest = rest.replace(em[0], ' '); }
  const pm = rest.match(/(?:\+?66|0)[\d\s-]{8,13}\d/);
  if (pm && phoneDigits(pm[0])) { if (!u.phone) out.phone = phoneDigits(pm[0]); rest = rest.replace(pm[0], ' '); }
  if (!u.full_name && !URL_RE.test(rest) && !QUESTION.test(rest) && !DONE_WORD.test(rest.trim())) {
    let name = rest.replace(/[,:;|/]+/g, ' ').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < 2; i++) name = name.replace(POLITE, '').replace(/^(ชื่อ(?:จริง)?|ผม|ฉัน|ดิฉัน|หนู|เรา|นางสาว|นาง|นาย|น\.ส\.|คุณ)\s*/, '').trim();
    // First name + surname (two words), letters only, short.
    // First name + surname (two words), letters only, short; asked for now or typed with the email / phone; not chat words.
    const askedName = editorNext(u) === ASK_NAME || !!out.email || !!out.phone;
    if (askedName && /^[ก-๙a-z.'-]{2,}(\s+[ก-๙a-z.'-]{2,}){1,3}$/i.test(name) && name.length <= 80 && !CHAT_WORDS.test(name)) out.full_name = name.slice(0, 120);
  }
  return out;
}

const HOLD = 'รับทราบค่ะ 🙏 ทีม HOOSE จะช่วยตรวจสอบและตอบกลับในแชทนี้นะคะ';
/**
 * Never send the same text twice: a text the bot already sent in the last 2 days is dropped, the chat is tagged
 * "มีปัญหา" for the team, and the person gets one short holding line instead (or nothing if they already had it).
 * skip = how many of the newest bot messages to ignore (1 when this reply is already logged).
 */
async function noRepeat(db: ReturnType<typeof sbAdmin>, u: LineUser, userMsg: string, msgs: LineMessage[], skip: number): Promise<LineMessage[]> {
  const since = new Date(Date.now() - 2 * 864e5).toISOString();
  const { data } = await db.from('line_messages').select('content').eq('line_user_id', u.line_user_id).eq('role', 'assistant')
    .gte('created_at', since).order('id', { ascending: false }).range(skip, skip + 11);
  const said = new Set<string>();
  for (const r of data || []) for (const part of (r.content || '').split('\n')) if (part.trim().length > 25) said.add(part.trim());
  const isText = (m: LineMessage) => m.type === 'text' && said.has(((m as { text: string }).text || '').trim());
  if (!msgs.some(isText)) return msgs;
  const dup = msgs.filter(isText).map(m => (m as { text: string }).text.slice(0, 80)).join(' / ');
  await db.from('line_users').update({ needs_attention: true, attention_at: new Date().toISOString(),
    attention_note: `มีปัญหา · น้องฮูสเกือบส่งข้อความซ้ำ ("${dup}") หลังผู้ใช้พิมพ์ "${userMsg.slice(0, 80)}"` }).eq('line_user_id', u.line_user_id);
  // Drop the repeat; the team answers instead (tagged "รอแอดมินตอบ"). One holding line at most per 2 days.
  await waitAdmin(db, u.line_user_id, userMsg);
  const rest = msgs.filter(m => !isText(m));
  if (rest.some(m => m.type === 'text')) return rest;
  return said.has(HOLD) || /จะ(ช่วย)?ตรวจสอบและตอบกลับ/.test([...said].join(' ')) ? rest : [text(HOLD), ...rest];
}

const DECLINE_REPLY = 'ขอบคุณในความร่วมมือค่ะ ทีม HOOSE หวังว่าจะมีโอกาสได้ร่วมงานกันในอนาคตนะคะ 🙏';
const WAITING_STAGES = ['applied', 'interview', 'trial', 'offer', 'onboarding', 'approved'];
const OFFER_YES = /^\s*(ตอบรับ|ตกลง|รับ(ค่ะ|ครับ)?$|ยืนยัน|โอเค|ok\b|okay)/i;
const OFFER_TALK = /ขอคุย|คุยเพิ่ม|ต่อรอง|ขอสอบถามเรื่องราคา/;
const OFFER_NO = /^\s*(ปฏิเสธ|ไม่รับ|ขอปฏิเสธ)/;
/** A real question (vs. "รับทราบครับ", stickers, thanks, chit-chat). */
function isQuestion(m: string) {
  return /[?？]|ไหม|มั้ย|มั๊ย|หรือเปล่า|รึเปล่า|หรือยัง|ยังไง|อย่างไร|เมื่อไร|เมื่อไหร่|กี่โมง|กี่วัน|ทำไม|อะไร|ที่ไหน|ตรงไหน|ใคร|ได้ไหม|ได้มั้ย|สอบถาม|ขอถาม|อยากทราบ|อยากรู้|ช่วย.*หน่อย|how|what|when|why|where/i.test(m);
}
/** Tag the chat "รอแอดมินตอบ" (shown on the Pipeline and in "ต้องทำตอนนี้"). */
async function waitAdmin(db: ReturnType<typeof sbAdmin>, userId: string, msg: string) {
  await db.from('line_users').update({ needs_attention: true, attention_at: new Date().toISOString(),
    attention_note: `รอแอดมินตอบ: "${msg.slice(0, 120)}"` }).eq('line_user_id', userId);
}

/** The bot's message before the one the assistant just stored (the assistant logs its own turn first). */
async function lastBotTextBefore(db: ReturnType<typeof sbAdmin>, id: string) {
  const { data } = await db.from('line_messages').select('content').eq('line_user_id', id).eq('role', 'assistant').order('id', { ascending: false }).range(1, 1);
  return data?.[0]?.content || '';
}

async function lastBotText(db: ReturnType<typeof sbAdmin>, id: string) {
  const { data } = await db.from('line_messages').select('content').eq('line_user_id', id).eq('role', 'assistant').order('id', { ascending: false }).limit(1).maybeSingle();
  return data?.content || '';
}

/**
 * Editor applicants while applying. Returns the reply, or null to let the AI answer (questions, small talk).
 * Their own name / email / phone are kept from the chat; the Google Form response is matched ONLY by
 * that email (or phone), never by timing, so one person's data can never land on another person.
 */
async function editorIntake(db: ReturnType<typeof sbAdmin>, u: LineUser, msg: string): Promise<LineMessage[] | null> {
  const last = await lastBotText(db, u.line_user_id);
  const save = async (patch: Record<string, string>) => {
    await db.from('line_users').update({ ...patch, status: 'applying' }).eq('line_user_id', u.line_user_id);
    Object.assign(u, patch);
  };
  const next = async (): Promise<LineMessage[]> => {
    const q = editorNext(u);
    // Same question as the bot's last message (their answer wasn't understood): ask in other words, never go silent.
    if (q) return [text(q === last || last.endsWith(q) ? (ASK_AGAIN[q] || q) : q)];
    return [text(`ขอบคุณค่ะคุณ${u.full_name} 😊 ขั้นตอนถัดไป ตอบแบบสอบถามสั้นๆ ใช้เวลาไม่เกิน 5 นาที เพื่อเก็บข้อมูลไว้ประเมินผลงานและการว่าจ้างในอนาคตนะคะ`), nextStepCard('editor')];
  };

  if (DONE_WORD.test(msg) || (!editorNext(u) && EDITOR_DONE.test(msg.trim()))) {
    if (!u.email) return [text(ASK_EMAIL)];
    return (await matchEditorForm(db, u, u.email)).map(t => text(t));
  }
  // Contact details (name, email, phone): taken from ANY message, in any order, several at once —
  // not only right after the bot asked (a re-ask / follow-up in between used to lose the answer).
  if (editorNext(u)) {
    const got = contactBits(msg, u);
    if (got.email) {
      const { data: other } = await db.from('line_users').select('line_user_id').eq('email', got.email).neq('line_user_id', u.line_user_id).limit(1);
      if (other?.length) return [text('อีเมลนี้ถูกใช้สมัครกับบัญชี LINE อื่นแล้วค่ะ กรุณาพิมพ์อีเมลอื่น หรือติดต่อทีม HOOSE ค่ะ')];
    }
    if (Object.keys(got).length) { await save(got); return next(); }
    const asked = editorNext(u);
    if (asked === ASK_NAME && !QUESTION.test(msg) && !URL_RE.test(msg) && /[ก-๙a-z]{2,}/i.test(msg) && msg.length <= 80)
      return [text('ขอชื่อและนามสกุลจริงด้วยนะคะ เว้นวรรคระหว่างชื่อกับนามสกุล เช่น สมชาย ใจดี 😊')];
    if (asked === ASK_EMAIL_FIRST && /@/.test(msg)) return [text('รูปแบบอีเมลยังไม่ถูกต้องค่ะ ลองพิมพ์ใหม่อีกครั้ง เช่น name@gmail.com')];
    if (asked === ASK_PHONE && /\d{5,}/.test(msg.replace(/[\s-]/g, ''))) return [text('เบอร์โทรต้องมี 10 หลักนะคะ เช่น 0812345678')];
    if (QUESTION.test(msg)) return null; // a question: let the assistant answer it
    return next();
  }
  if (EMAIL_RE.test(cleanEmail(msg))) {
    // After the form: an email typed here is the one used in the form → match with it.
    return (await matchEditorForm(db, u, cleanEmail(msg))).map(t => text(t));
  }
  if (URL_RE.test(msg)) return [text(editorNext(u) || 'รับทราบค่ะ กรุณาใส่ลิงก์ผลงานในใบสมัคร (Google Form) เมื่อกดส่งฟอร์มแล้ว พิมพ์ "เสร็จสิ้น" ในแชทนี้ค่ะ')];
  return null;
}

/** "เสร็จสิ้น": find this person's Google Form response by their email (or phone) and move them to review. */
async function matchEditorForm(db: ReturnType<typeof sbAdmin>, u: LineUser, emailRaw: string): Promise<string[]> {
  const email = cleanEmail(emailRaw);
  const now = new Date().toISOString();
  const done = (extra: Record<string, unknown>) => db.from('line_users').update({ status: 'applied', applied_at: now, status_changed_at: now, ...extra }).eq('line_user_id', u.line_user_id);
  const f = await formRows(db);
  if (!f.ok) {
    await done({ needs_attention: true, attention_at: now, attention_note: `อ่าน Google Sheets ไม่ได้ · ตรวจใบสมัครของ ${email} เอง` });
    u.status = 'applied';
    return ['ได้รับข้อมูลแล้วค่ะ 🙏 กรุณารอการยืนยันจากทีม HOOSE ภายใน 1-3 วัน ในแชทนี้นะคะ ขอบคุณค่า'];
  }
  const ph = phoneDigits(u.phone || '');
  // Email first, then the phone and full name given in the chat (name only when unique), so nothing gets lost.
  const find = (rows: typeof f.rows) => findFormRow(rows, { email, phone: ph, full_name: u.full_name }).row;
  let row = find(f.rows);
  // Google Sheets can take a few seconds to show a just-sent form: look again before answering.
  for (const wait of [5000, 8000]) {
    if (row) break;
    await new Promise(r => setTimeout(r, wait));
    const again = await formRows(db);
    if (again.ok) row = find(again.rows);
  }
  if (!row) {
    // Second miss in a row: let it through for the team to check, so no one gets stuck.
    // Told once already (any time before, not only the last message): never send the same "not found" again.
    const { data: told } = await db.from('line_messages').select('id').eq('line_user_id', u.line_user_id).eq('role', 'assistant')
      .like('content', 'ยังไม่พบใบสมัครที่ใช้อีเมล%').limit(1);
    if (!told?.length) return [NOT_FOUND(email)];
    await done({ needs_attention: true, attention_at: now, attention_note: `มีปัญหา · ไม่พบใบสมัครใน Google Form ด้วยอีเมล ${email}${ph ? ' หรือเบอร์ ' + ph : ''} · กด “ยืนยันผลงาน” ที่การ์ดเส้นประใน Pipeline` });
    u.status = 'applied';
    return ['ทีม HOOSE จะตรวจใบสมัครของคุณให้ค่ะ 🙏 กรุณารอการยืนยันภายใน 1-3 วัน ในแชทนี้นะคะ ขอบคุณค่า'];
  }
  const { data: other } = await db.from('line_users').select('line_user_id').eq('email', row.email).neq('line_user_id', u.line_user_id).limit(1);
  if (other?.length && row.email) {
    await db.from('line_users').update({ needs_attention: true, attention_at: now, attention_note: `ใบสมัครอีเมล ${row.email} ถูกผูกกับบัญชี LINE อื่นแล้ว` }).eq('line_user_id', u.line_user_id);
    return ['ใบสมัครนี้ถูกยืนยันกับบัญชีอื่นไปแล้วค่ะ ทีม HOOSE จะตรวจสอบและติดต่อกลับในแชทนี้นะคะ 🙏'];
  }
  // Keep what they typed in the chat; take only what's missing (portfolio, and any empty field) from the form.
  const fill: Record<string, string> = {};
  if (/^https?:\/\//.test(row.portfolio)) fill.portfolio_url = row.portfolio.slice(0, 500);
  if (!u.full_name && row.name) fill.full_name = row.name.slice(0, 120);
  if (!u.email && row.email) fill.email = row.email;
  if (!u.phone && row.phone) fill.phone = row.phone.slice(0, 40);
  await done(fill);
  u.status = 'applied';
  return [`ได้รับใบสมัครของคุณ${u.full_name || row.name || ''}เรียบร้อยแล้วค่ะ 🙏 กรุณารอการยืนยันจากทีม HOOSE ภายใน 1-3 วัน ในแชทนี้นะคะ ขอบคุณค่า`];
}

const BEST_WORK_CREW = 'กรุณาส่งลิงก์ผลงานในกองถ่ายที่ดีที่สุดของคุณ (Google Drive, YouTube, Vimeo หรือ Portfolio) ค่ะ ' + FINISH_HINT;

/** What to ask a crew applicant next (never asks again for something already given). */
function crewPrompt(u: LineUser) {
  if (!u.full_name) return 'กรุณาพิมพ์ชื่อ-นามสกุลของคุณค่ะ';
  if (!u.position) return `ขอบคุณค่ะคุณ${u.full_name} กรุณาพิมพ์ตำแหน่งที่คุณทำในกองถ่าย (เช่น Camera Assistant, Gaffer, Art, PA) ค่ะ`;
  if (!u.portfolio_url) return BEST_WORK_CREW;
  return 'ได้รับลิงก์แล้วค่ะ ' + FINISH_HINT;
}

/**
 * Applicants still applying: editors finish by sending their best work; crew answer name → position → best work.
 * Returns the reply bubbles, or null to let the AI answer (questions and small talk).
 */
async function intake(db: ReturnType<typeof sbAdmin>, u: LineUser, msg: string): Promise<string[] | null> {
  if (!['editor', 'crew'].includes(u.role || '') || !['new', 'applying'].includes(u.status)) return null;
  const ready = (x: LineUser) => !!x.portfolio_url && (u.role === 'editor' || (!!x.full_name && !!x.position));

  // Editors apply in the Google Form (portfolio link included); "เสร็จสิ้น" picks it up from the sheet.
  if (u.role === 'editor') return null; // handled by editorIntake
  if (u.role === 'crew') return null; // production crew: staffIntake (contact details, then account + project)

  // "เสร็จสิ้น" (or เรียบร้อย): the applicant says they have sent everything.
  if (DONE_WORD.test(msg)) {
    if (!ready(u)) return [u.role === 'crew' ? crewPrompt(u) : 'ยังไม่ได้รับลิงก์ผลงานค่ะ กรุณาส่งลิงก์ก่อน แล้วพิมพ์ "เสร็จสิ้น" อีกครั้งค่ะ'];
    const now = new Date().toISOString();
    await db.from('line_users').update({ status: 'applied', applied_at: now, status_changed_at: now }).eq('line_user_id', u.line_user_id);
    u.status = 'applied';
    return DONE_TEXTS;
  }

  const url = msg.match(URL_RE)?.[0].replace(/[)\]>"']+$/, '') || '';
  const patch: Record<string, string> = {};
  if (url) { if (!u.portfolio_url) patch.portfolio_url = url.slice(0, 500); }
  else if (QUESTION.test(msg)) return null;
  else if (u.role === 'crew' && !u.full_name && msg.length <= 60) patch.full_name = msg.replace(/^(ชื่อ|ผม|ฉัน|ดิฉัน|หนู)\s*/, '').trim();
  else if (u.role === 'crew' && u.full_name && !u.position && msg.length <= 120) patch.position = msg.replace(/^(ได้หมด(เลย)?(ครับ|ค่ะ)?\s*)?(ส่วนใหญ่|ปกติ|หลัก ๆ)?\s*(ทำ|เป็น)?\s*/, '').trim() || msg;
  else return null;

  const next = { ...u, ...patch } as LineUser;
  if (Object.keys(patch).length || u.status === 'new') await db.from('line_users').update({ ...patch, status: 'applying' }).eq('line_user_id', u.line_user_id);
  Object.assign(u, patch);
  if (url && ready(next)) return [u.portfolio_url && !patch.portfolio_url
    ? 'ได้รับลิงก์เพิ่มแล้วค่ะ ' + FINISH_HINT
    : 'ได้รับลิงก์ผลงานแล้วค่ะ ส่งเพิ่มได้ เมื่อครบแล้วกรุณาพิมพ์ "เสร็จสิ้น" ค่ะ'];
  if (u.role === 'crew') return [crewPrompt(next)];
  return null;
}

/** Open Call button: save the answer. The HOOSE team confirms from the dashboard, then the party code is sent. */
async function openCallAnswer(db: ReturnType<typeof sbAdmin>, u: LineUser, q: URLSearchParams, replyToken: string) {
  const pos = q.get('pos') || ''; const ann = q.get('ann') || ''; const a = q.get('a') === 'accept' ? 'accept' : 'decline';
  if (!/^[0-9a-f-]{36}$/.test(pos) || !/^[0-9a-f-]{36}$/.test(ann)) return;
  const { data: cp } = await db.from('crew_positions').select('status, position').eq('id', pos).maybeSingle();
  if (!cp) { await reply(replyToken, [text('ประกาศนี้ปิดไปแล้วค่ะ 🙏 มีงานใหม่เมื่อไหร่ น้องฮูสจะส่งมาให้ทันทีนะคะ')]); return; }
  if (a === 'accept' && cp.status !== 'open') { await reply(replyToken, [text(`ตำแหน่ง ${cp.position} ได้คนครบแล้วค่ะ 🙏 ขอบคุณที่สนใจมาก ๆ นะคะ งานหน้าจะรีบส่งมาให้เลยค่ะ`)]); return; }
  await db.from('open_call_responses').upsert({ announcement_id: ann, position_id: pos, line_user_id: u.line_user_id, answer: a }, { onConflict: 'position_id,line_user_id' });
  await reply(replyToken, [text(a === 'accept'
    ? `รับทราบค่ะ ✋ ส่งชื่อคุณให้ทีมงานพิจารณาตำแหน่ง ${cp.position} แล้วนะคะ ถ้าได้รับเลือก น้องฮูสจะส่ง Party Code และรายละเอียดกองถ่ายให้ทันทีค่ะ 💙`
    : 'ไม่เป็นไรเลยค่ะ 😊 ขอบคุณที่แจ้งนะคะ งานหน้าจะส่งมาให้อีกค่ะ')]);
}

/** Editing project: the first approved editor to tap gets it (assigned in ClickUp to the project and its open clips). */
async function claimEditing(db: ReturnType<typeof sbAdmin>, u: LineUser, callId: string, replyToken: string) {
  if (!/^[0-9a-f-]{36}$/.test(callId)) return;
  if (!['approved', 'active'].includes(u.status) || u.role !== 'editor') { await reply(replyToken, [text('โปรเจกต์นี้สำหรับทีมตัดต่อ HOOSE ที่ผ่านการคัดเลือกแล้วนะคะ 🙏')]); return; }
  const r = await claimProject(db, u.line_user_id, callId);
  if (r.taken) { await reply(replyToken, [text('โปรเจกต์นี้มีคนรับไปแล้วค่ะ 🙏 ขอบคุณที่ไวมากนะคะ โปรเจกต์หน้าน้องฮูสจะรีบส่งมาให้เลยค่ะ ✨')]); return; }
  await reply(replyToken, [r.card]);
}

/** Stage 4 answer ("ตอบรับ" text or the old card buttons): accepted → the team contacts them directly · "ขอคุยเพิ่ม" → flag. */
async function offerAnswer(db: ReturnType<typeof sbAdmin>, u: LineUser, a: string, replyToken = '', said = '') {
  const name = u.full_name || u.display_name || '';
  const now = new Date().toISOString();
  if (u.status !== 'offer' || !u.offer_sent_at) { await waitAdmin(db, u.line_user_id, said || a); return; }
  const yes = a === 'yes', no = a === 'no';
  await db.from('line_users').update({ offer_answer: yes ? 'accepted' : no ? 'declined' : 'talk', offer_answered_at: now, needs_attention: true, attention_at: now,
    attention_note: yes ? 'ตอบรับรายละเอียดงานแล้ว · ทีมติดต่อผู้สมัครโดยตรง' : no ? 'รอแอดมินตอบ: ผู้สมัครปฏิเสธข้อเสนอ' : 'รอแอดมินตอบ: ผู้สมัครขอคุยรายละเอียดงานเพิ่ม' }).eq('line_user_id', u.line_user_id);
  // Keep the answer on the latest Official Letter too.
  const { data: last } = await db.from('offer_letters').select('code').eq('line_user_id', u.line_user_id).eq('test', false).order('sent_at', { ascending: false }).limit(1).maybeSingle();
  if (last) await db.from('offer_letters').update({ answer: yes ? 'accepted' : no ? 'declined' : 'talk', answered_at: now }).eq('code', last.code);
  await logEvent(db, u.line_user_id, yes ? 'ตอบรับรายละเอียดงาน' : no ? 'ปฏิเสธข้อเสนอ' : 'ขอคุยรายละเอียดเพิ่ม', u.rate ? `${u.rate} บาท/ชิ้น` : '', 'ผู้สมัคร', 'candidate');
  const out = no ? DECLINE_REPLY : 'เราได้คำตอบของคุณแล้ว ทีมงานจะเข้ามาตอบในแชทนี้ ขอบคุณค่ะ';
  await db.from('line_messages').insert([{ line_user_id: u.line_user_id, role: 'user', content: said || (yes ? 'ตอบรับ' : no ? 'ปฏิเสธ' : 'ขอคุยเพิ่ม') }, { line_user_id: u.line_user_id, role: 'assistant', content: out }]);
  await reply(replyToken, [text(out)]);
}

/** "ป่วย / ลา": show the jobs due within 14 days and ask to release them (nothing changes until they confirm). */
async function leaveStart(db: ReturnType<typeof sbAdmin>, u: LineUser, msg: string, replyToken: string) {
  const name = u.full_name || u.display_name || '';
  await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'user', content: msg.slice(0, 4000) });
  let items: LeaveItem[] = [];
  try { items = await leaveItems(db, u.line_user_id); } catch (e) { console.error('leave items', (e as Error).message); }
  const now = new Date().toISOString();
  if (!items.length) {
    const out = `ขอให้หายไว ๆ นะคะคุณ${name} 💙 ตอนนี้ไม่มีงานที่ครบกำหนดภายใน 2 สัปดาห์ค่ะ น้องฮูสแจ้งทีมให้ทราบแล้วนะคะ`;
    await db.from('line_users').update({ needs_attention: true, attention_at: now, attention_note: `แจ้งป่วย/ลา: "${msg.slice(0, 100)}" · ไม่มีงานใน 2 สัปดาห์` }).eq('line_user_id', u.line_user_id);
    await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: out });
    await reply(replyToken, [text(out)]);
    return;
  }
  const { data: lv } = await db.from('line_leaves').insert({ line_user_id: u.line_user_id, reason: msg.slice(0, 300), items }).select('id').single();
  const lines = items.map(leaveLine);
  await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: '[แจ้งลา] ขอยืนยันปล่อยงาน:\n' + lines.join('\n') });
  await reply(replyToken, [leaveCard(name, lines, lv?.id || 0)]);
}

/** Confirm / cancel the release. Confirm → jobs released and re-announced; the team is told. */
async function leaveAnswer(db: ReturnType<typeof sbAdmin>, u: LineUser, id: number, yes: boolean, replyToken: string) {
  const { data: lv } = await db.from('line_leaves').select('id, items, status, reason').eq('id', id).eq('line_user_id', u.line_user_id).maybeSingle();
  if (!lv || lv.status !== 'pending') { await reply(replyToken, [text('รายการนี้ดำเนินการไปแล้วค่ะ')]); return; }
  const now = new Date().toISOString();
  if (!yes) {
    await db.from('line_leaves').update({ status: 'cancelled', done_at: now }).eq('id', id);
    await db.from('line_users').update({ needs_attention: true, attention_at: now, attention_note: `แจ้งป่วย/ลา: "${lv.reason.slice(0, 80)}" · ยังไม่ปล่อยงาน` }).eq('line_user_id', u.line_user_id);
    await reply(replyToken, [text('รับทราบค่ะ ยังไม่ปล่อยงานนะคะ ถ้าต้องการปล่อยงานภายหลัง พิมพ์แจ้งลาได้อีกครั้งค่ะ 💙')]);
    return;
  }
  const r = await releaseLeave(db, u.line_user_id, lv.items as LeaveItem[]);
  await db.from('line_leaves').update({ status: 'done', done_at: now }).eq('id', id);
  await db.from('line_users').update({ needs_attention: true, attention_at: now,
    attention_note: `แจ้งป่วย/ลา · ปล่อยงาน ${r.done.length} งาน และประกาศหาคนใหม่แล้ว${r.errors.length ? ' · มีปัญหา: ' + r.errors.join(' / ').slice(0, 200) : ''}` }).eq('line_user_id', u.line_user_id);
  const out = r.done.length
    ? `ปล่อยงานเรียบร้อยแล้ว ${r.done.length} งานค่ะ ทีมกำลังหาคนรับแทน พักผ่อนให้เต็มที่นะคะ 💙`
    : 'ยังปล่อยงานไม่สำเร็จค่ะ น้องฮูสแจ้งทีมให้ช่วยดำเนินการแล้วนะคะ';
  await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: out });
  await reply(replyToken, [text(out)]);
}

/** "สมัครนักตัดต่อพิเศษ": editor picked by the owner — straight to stage 5 (documents to sign + data form). */
async function vipStart(db: ReturnType<typeof sbAdmin>, u: LineUser, msg: string, replyToken: string) {
  const name = u.full_name || u.display_name || '';
  const now = new Date().toISOString();
  await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'user', content: msg });
  // Already in documents or further along: don't move them back.
  if (['onboarding', 'approved', 'active', 'blocked'].includes(u.status)) {
    const out = u.status === 'onboarding' ? 'ขั้นตอนตอนนี้: อ่านและเซ็นเอกสาร กรอกแบบฟอร์มข้อมูลส่วนตัวจากการ์ดด้านบน เสร็จแล้วพิมพ์ "เสร็จสิ้น" ในแชทนี้ค่ะ'
      : u.status === 'blocked' ? 'ขอบคุณค่ะ ทีมงานจะติดต่อกลับในแชทนี้ค่ะ' : `คุณ${name} อยู่ในทีม HOOSE แล้วค่ะ 😊`;
    if (u.status === 'blocked') await waitAdmin(db, u.line_user_id, msg);
    await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: out });
    await reply(replyToken, [text(out)]);
    return;
  }
  await db.from('line_users').update({ role: 'editor', status: 'onboarding', status_changed_at: now, applied_at: now, docs_sent_at: now, docs_submitted_at: null, docs_verified_at: null,
    needs_attention: true, attention_at: now, attention_note: 'นักตัดต่อพิเศษ (ข้ามขั้น 1–4) · ส่งเอกสารให้เซ็นแล้ว' }).eq('line_user_id', u.line_user_id);
  await logEvent(db, u.line_user_id, 'นักตัดต่อพิเศษ · ข้ามขั้น 1–4 → เอกสาร + ยืนยันตัวตน', msg, 'ผู้สมัคร', 'stage');
  const docs = await docLinks(db, 'editor');
  const hello = `ยินดีต้อนรับคุณ${name} สู่ทีมตัดต่อ HOOSE ค่ะ 🎉 ขั้นตอนต่อไปคือเอกสารสำหรับเซ็นและข้อมูลส่วนตัวค่ะ`;
  const cardMsg = resultCard('onboarding', 'editor', hello, '', signLink(u.line_user_id), docs, u.editor_type ?? null);
  await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: hello + ' [การ์ดเอกสาร]' });
  await reply(replyToken, [cardMsg || text(hello)]);
}
