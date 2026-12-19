import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { getSetting, setSetting } from '@/lib/settings';
import { mailConfigured, sendMail } from '@/lib/mail';
import { push, text } from '@/lib/line';
import { formRows, nameKey, type FormRow } from '@/lib/gform';
import { formFollowupMail } from '@/lib/form-mail';
import { SITE, interviewReminderText, resultCard } from '@/lib/line-cards';
import { calendlyConfigured, logEvent, syncCalendly } from '@/lib/recruit-server';
import { alerts, JOURNEY, subStep, type RU } from '@/lib/recruit';
import { sendGroupSummaries } from '@/lib/line-groups';

// Called every minute by Supabase pg_cron (x-cron-key = app_settings.cron_key).
// People who started applying but have not finished get a short nudge:
//  • 15 minutes and again 1 h 30 min after they went quiet in the middle of a step: ask once more each time
//    (portfolio link, book the interview, read documents + data form, create the HOOSE account),
//    always ending with: เสร็จแล้วพิมพ์ "เสร็จสิ้น"
//  • 1, 3 and 5 days after their last message, with their progress (applicants only)
// Each nudge is sent once (line_reminders kind 'nudge'); a nudge never triggers another nudge.
// At most MAX_NUDGES follow-ups per silence: after 2 unanswered follow-ups the bot stops until the person writes again.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60; // Google Sheets reads can be slow; 30 s timed out a few times

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const MAX_NUDGES = 2;
/** 15 min / 1 h 30 min nudges only for silences that start after this change went live (no burst to older chats). */
const NEW_NUDGES_FROM = Date.parse('2026-11-30T14:30:00Z');
type U = { line_user_id: string; display_name: string; full_name: string; email: string; phone: string; role: string | null; status: string; position: string; portfolio_url: string; created_at: string; profile_id: string | null; interview_booked_at: string | null; status_changed_at: string | null;
  trial_sent_at?: string | null; trial_submitted_at?: string | null; offer_sent_at?: string | null; offer_answer?: string | null; docs_submitted_at?: string | null; trial_due_at?: string | null; interview_at?: string | null };

function progress(u: U) {
  const tick = (ok: boolean, label: string) => `${ok ? '[เรียบร้อย]' : '[ยังไม่ครบ]'} ${label}`;
  const steps = [tick(!!u.role, 'เลือกบทบาท')];
  if (u.role === 'crew') steps.push(tick(!!u.full_name, 'ชื่อ'), tick(!!u.position, 'ตำแหน่ง'));
  if (u.role === 'editor') steps.push(tick(!!u.full_name, 'ชื่อจริง'), tick(!!u.email, 'อีเมล'), tick(!!u.phone, 'เบอร์โทร'), '- กรอกและส่งใบสมัคร (Google Form)');
  else steps.push(tick(!!u.portfolio_url, 'ลิงก์ผลงาน'));
  steps.push('- พิมพ์ "เสร็จสิ้น"');
  return steps.join('\n');
}

function nextStep(u: U) {
  if (!u.role) return 'กรุณาพิมพ์ "เมนู" เพื่อเลือกบทบาทค่ะ';
  if (u.role === 'crew' && !u.full_name) return 'กรุณาพิมพ์ชื่อ-นามสกุลในแชทนี้ค่ะ';
  if (u.role === 'crew' && !u.position) return 'กรุณาพิมพ์ตำแหน่งที่ทำในกองถ่ายค่ะ';
  if (u.role === 'editor' && !u.full_name) return 'กรุณาพิมพ์ชื่อ-นามสกุลจริงของคุณในแชทนี้ค่ะ';
  if (u.role === 'editor' && !u.email) return 'กรุณาพิมพ์อีเมลส่วนตัวของคุณในแชทนี้ค่ะ';
  if (u.role === 'editor' && !u.phone) return 'กรุณาพิมพ์เบอร์โทรศัพท์ที่ติดต่อได้ในแชทนี้ค่ะ';
  if (u.role === 'editor') return 'กดปุ่ม "ตอบแบบสอบถาม" ในการ์ดด้านบน (ไม่เกิน 5 นาที) ส่งแล้วพิมพ์ "เสร็จสิ้น" ในแชทนี้ค่ะ';
  if (!u.portfolio_url) return 'กรุณาส่งลิงก์ผลงานในแชทนี้ แล้วพิมพ์ "เสร็จสิ้น" ค่ะ';
  return 'หากส่งครบแล้ว กรุณาพิมพ์ "เสร็จสิ้น" ค่ะ';
}

/** Production crew route: contact details, then sign in / sign up and start a project. */
function crewNudge(u: U, name: string, later = false) {
  const you = name ? `คุณ${name}` : 'คุณ';
  const hi = later ? `สวัสดีค่ะ${you} 😊 ` : '';
  if (!u.full_name) return `${hi}ขอชื่อ-นามสกุลของ${you}หน่อยนะคะ พิมพ์มาในแชทนี้ได้เลย จะได้เริ่มใช้งาน HOOSE กันค่ะ`;
  if (!u.email) return `${hi}เหลืออีกนิดค่ะ ขออีเมลของ${you}หน่อยนะคะ (ใช้อีเมลเดียวกับตอนสร้างบัญชี HOOSE)`;
  if (!u.phone) return `${hi}ขอเบอร์โทรที่ติดต่อได้อีกข้อเดียวนะคะ`;
  return `${hi}อีกขั้นเดียวค่ะ กดปุ่ม "เข้าสู่ระบบ / สร้างบัญชี" ในการ์ดด้านบน แล้วสร้างโปรเจกต์ใหม่ หรือเข้าร่วมด้วย Party Code ได้เลยค่ะ 🎬`;
}

/** Friendly, human nudge for editor applicants: contact details first, then the questionnaire. */
function editorNudge(u: U, name: string, lastBot = '', formSeen: boolean | null = null, later = false) {
  const you = name ? `คุณ${name}` : 'คุณ';
  const hi = later ? `สวัสดีค่ะ${you} 😊 ` : '';
  if (!u.full_name) return `${hi}ตอนนี้ทีมยังไม่ได้ข้อมูลของ${you}เลยค่ะ ยังสนใจสมัครอยู่ไหมคะ ถ้าสนใจ พิมพ์ชื่อ-นามสกุลจริงมาได้เลยนะคะ`;
  if (!u.email) return `${hi}เหลืออีกนิดเดียวค่ะ ขออีเมลส่วนตัวของ${you}หน่อยนะคะ พิมพ์มาในแชทนี้ได้เลยค่ะ`;
  if (!u.phone) return `${hi}ใกล้ครบแล้วค่ะ ขอเบอร์โทรที่ติดต่อได้อีกข้อเดียวนะคะ`;
  if (lastBot.startsWith('ขอบคุณค่ะ 🙏 กรุณาพิมพ์อีเมล') || lastBot.startsWith('ยังไม่พบใบสมัครที่ใช้อีเมล'))
    return 'ขอเช็กอีกนิดนะคะ พิมพ์อีเมลที่ใช้ตอบแบบสอบถามมาได้เลยค่ะ 😊';
  if (formSeen === true) return `เห็นว่ามีแบบสอบถามส่งเข้ามาแล้วค่ะ ถ้าเป็นของ${you} พิมพ์ "เสร็จสิ้น" มาได้เลยนะคะ 😊`;
  return `${hi}ทีมยังไม่ได้รับแบบสอบถามของ${you}เลยค่ะ ยังสนใจอยู่ไหมคะ ใช้เวลาไม่เกิน 5 นาทีเท่านั้น กดปุ่ม "ตอบแบบสอบถาม" ด้านบนได้เลย ส่งแล้วพิมพ์ "เสร็จสิ้น" นะคะ 😊`;
}

/** The re-ask sent 10 minutes after the bot's last request, or '' when nothing is waiting on them. */
function reAsk(u: U, name: string, lastBot = '', formSeen: boolean | null = null) {
  const who = name ? `คุณ${name} ` : '';
  if (['new', 'applying'].includes(u.status)) {
    if (!u.role) return '';
    if (u.role === 'editor') return editorNudge(u, name, lastBot, formSeen);
    if (u.role === 'crew' && !u.profile_id) return crewNudge(u, name);
    return u.portfolio_url ? `หาก${who}ส่งผลงานครบแล้ว กรุณาพิมพ์ "เสร็จสิ้น" ในแชทนี้ค่ะ` : nextStep(u);
  }
  if (u.status === 'interview' && !u.interview_booked_at) return `กรุณากดปุ่ม "เลือกเวลานัดสัมภาษณ์" ในการ์ดด้านบน เมื่อนัดแล้วกรุณาพิมพ์ "เสร็จสิ้น" ในแชทนี้ค่ะ`;
  if (u.status === 'trial' && u.trial_sent_at && !u.trial_submitted_at) return `กรุณาส่งลิงก์ผลงานทดลองในแชทนี้ เมื่อส่งครบแล้วกรุณาพิมพ์ "เสร็จสิ้น" ค่ะ`;
  if (u.status === 'offer' && u.offer_sent_at && !u.offer_answer) return `กรุณาตอบกลับในแชทนี้ว่า "ตกลง" หรือ "ปฏิเสธ" ค่ะ`;
  if (u.status === 'onboarding' && !u.docs_submitted_at) return `กรุณาอ่านและเซ็นเอกสาร กรอกแบบฟอร์มข้อมูลส่วนตัว เมื่อเสร็จแล้วกรุณาพิมพ์ "เสร็จสิ้น" ในแชทนี้ค่ะ`;
  if (u.status === 'approved' && !u.profile_id) return `กรุณากดปุ่ม "สร้างบัญชี / เข้าสู่ระบบ HOOSE" ในการ์ดด้านบน เมื่อเสร็จแล้วกรุณาพิมพ์ "เสร็จสิ้น" ในแชทนี้ค่ะ`;
  return '';
}

export async function POST(req: Request) {
  const db = sbAdmin();
  const key = await getSetting(db, 'cron_key');
  if (!key || req.headers.get('x-cron-key') !== key) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const now = Date.now();
  const journey = await journeyTick(db, now);
  const { data: people } = await db.from('line_users').select('line_user_id, display_name, full_name, email, phone, role, status, position, portfolio_url, created_at, profile_id, interview_booked_at, status_changed_at, trial_sent_at, trial_submitted_at, trial_due_at, interview_at, offer_sent_at, offer_answer, docs_submitted_at')
    .in('status', ['new', 'applying', 'interview', 'trial', 'offer', 'onboarding', 'approved']).eq('following', true).gte('created_at', new Date(now - 60 * DAY).toISOString());
  if (!people?.length) return NextResponse.json({ ok: true, sent: 0, journey });
  const ids = people.map(p => p.line_user_id);
  const [{ data: msgs }, { data: sent }] = await Promise.all([
    db.from('line_messages').select('id, line_user_id, role, content, created_at').in('line_user_id', ids).gte('created_at', new Date(now - 8 * DAY).toISOString()).order('id', { ascending: false }),
    db.from('line_reminders').select('line_user_id, clickup_task_id').eq('kind', 'nudge').in('line_user_id', ids)
  ]);
  const done = new Set((sent || []).map(r => `${r.line_user_id}|${r.clickup_task_id}`));
  // How many follow-ups each person already got since their last message (keys look like '15m@<anchor>', '1d@<anchor>').
  const sentFor = (who: string, anchor: string) => (sent || []).filter(r => r.line_user_id === who && !r.clickup_task_id.startsWith('nudge@') && r.clickup_task_id.endsWith(`@${anchor}`)).length;
  let count = 0;
  let sheet: { ok: boolean; rows: FormRow[]; taken: Set<string> } | null = null;

  for (const u of people as U[]) {
    const mine = (msgs || []).filter(m => m.line_user_id === u.line_user_id); // newest first
    const lastUser = mine.find(m => m.role === 'user');
    const last = mine[0];
    const anchorId = lastUser ? String(lastUser.id) : 'follow';
    const anchorAt = lastUser ? +new Date(lastUser.created_at) : +new Date(u.created_at);
    const name = u.full_name || u.display_name || '';
    let keyName = ''; let body = '';
    if (sentFor(u.line_user_id, anchorId) >= MAX_NUDGES) continue; // 2 unanswered follow-ups: stop

    // 15 min, then 1 h 30 min, after they went quiet mid-step (the bot spoke last): ask again so the application starts for real.
    const quiet = now - anchorAt;
    const stage = quiet >= 90 * MIN && quiet < 3 * HOUR ? '90m' : quiet >= 15 * MIN && quiet < 90 * MIN ? '15m' : '';
    // Never "are you still there?" someone who is working to a deadline (trial brief not due yet) or waiting for a booked interview.
    const onDeadline = (u.status === 'trial' && !!u.trial_sent_at && !u.trial_submitted_at && (!u.trial_due_at || +new Date(u.trial_due_at) > now))
      || (u.status === 'interview' && !!u.interview_at && +new Date(u.interview_at) > now);
    if (last && last.role === 'assistant' && stage && !onDeadline && anchorAt >= NEW_NUDGES_FROM) {
      const k = `${stage}@${anchorId}`;
      let seen: boolean | null = null;
      if (u.role === 'editor' && ['new', 'applying'].includes(u.status)) {
        // Look at the form responses once per run: any new, unconfirmed response since this person started?
        if (!sheet) {
          const f = await formRows(db);
          const { data: claimed } = await db.from('line_users').select('email').neq('email', '');
          sheet = { ok: f.ok, rows: f.rows, taken: new Set((claimed || []).map(c => c.email)) };
        }
        if (sheet.ok) {
          const since = +new Date(u.status_changed_at || u.created_at) - 5 * MIN;
          seen = sheet.rows.some(r => r.ts >= since && !!r.email && !sheet!.taken.has(r.email));
        }
      }
      let b = reAsk(u, name, String((last as { content?: string }).content || ''), seen);
      if (b && stage === '90m') b = `${name ? 'คุณ' + name + ' ' : ''}ยังอยู่ไหมคะ 😊 ` + b.replace(/^(สวัสดีค่ะ)?คุณ\S*\s*😊\s*/, '');
      if (b && !done.has(`${u.line_user_id}|${k}`)) { keyName = k; body = b; }
    }
    // 1 / 3 / 5 days after their last message (or after adding us as a friend).
    const age = now - anchorAt;
    if (!keyName && ['new', 'applying'].includes(u.status)) for (const [d, label] of [[5, '5d'], [3, '3d'], [1, '1d']] as const) {
      if (age >= d * DAY && age < (d + 2) * DAY) {
        keyName = `${label}@${anchorId}`;
        body = u.role === 'editor' ? editorNudge(u, name, '', null, true)
          : u.role === 'crew' && !u.profile_id ? crewNudge(u, name, true)
          : `ใบสมัคร HOOSE ของคุณ${name} ยังไม่ครบค่ะ\n${progress(u)}\n${nextStep(u)}`;
        break;
      }
    }
    if (!keyName || done.has(`${u.line_user_id}|${keyName}`)) continue;
    try {
      await push(u.line_user_id, [text(body)]);
      const { data: row } = await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: body }).select('id').single();
      // Mark both the question and the nudge itself as handled, so a nudge never triggers another nudge.
      await db.from('line_reminders').insert([
        { line_user_id: u.line_user_id, clickup_task_id: keyName, kind: 'nudge' },
        ...(row ? [{ line_user_id: u.line_user_id, clickup_task_id: `nudge@${row.id}`, kind: 'nudge' }] : [])
      ]);
      count++;
    } catch (e) { console.error('followup', u.line_user_id, (e as Error).message); }
  }
  // Every 5 minutes: questionnaires with no LINE chat yet get an e-mail at 15 min, 1 h 30 min, 1 day and 3 days.
  let mailed = 0;
  if (new Date(now).getUTCMinutes() % 5 === 0) {
    try { mailed = await formOnlyEmails(db, now); } catch (e) { console.error('form emails', (e as Error).message); }
  }
  return NextResponse.json({ ok: true, sent: count, mailed, journey });
}

const dig = (x: string) => { const d = (x || '').replace(/\D/g, '').replace(/^66/, '0'); return /^0\d{8,9}$/.test(d) ? d : ''; };

/**
 * Google Form answered but no LINE chat matches it (email, phone or unique full name): the recruiting can't start.
 * E-mail the applicant at most 2 times (15 min and 1 h 30 min after they sent the form; later steps only if an earlier one was missed) — asking them to add HOOSE on LINE and
 * type "สมัครนักตัดต่อ". Each step is sent once per response (app_settings 'form_followups').
 */
async function formOnlyEmails(db: ReturnType<typeof sbAdmin>, now: number): Promise<number> {
  if (!mailConfigured()) return 0;
  const f = await formRows(db);
  if (!f.ok) return 0;
  const due = f.rows.map(r => {
    const age = now - r.ts;
    // 15 min · 1 h 30 min · 1 day · 3 days after the form (forms up to 7 days old; older ones get the current step once).
    const stage = age >= 3 * DAY && age < 7 * DAY ? '3d' : age >= DAY && age < 3 * DAY ? '1d' : age >= 90 * MIN && age < DAY ? '90m' : age >= 15 * MIN && age < 90 * MIN ? '15m' : '';
    return { r, stage };
  }).filter(x => x.stage && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(x.r.email));
  if (!due.length) return 0;
  const { data: people } = await db.from('line_users').select('email, phone, full_name').eq('role', 'editor');
  const emails = new Set((people || []).map(p => (p.email || '').toLowerCase()).filter(Boolean));
  const phones = new Set((people || []).map(p => dig(p.phone)).filter(Boolean));
  const names = new Map<string, number>();
  for (const p of people || []) { const k = nameKey(p.full_name); if (k.length >= 4) names.set(k, (names.get(k) || 0) + 1); }
  const sent: Record<string, string[]> = JSON.parse((await getSetting(db, 'form_followups')) || '{}');
  // Leads the team moved to "Lead เสีย" are followed up by hand only.
  const lost = new Set<number>(JSON.parse((await getSetting(db, 'gform_lost')) || '[]'));
  let n = 0;
  for (const { r, stage } of due) {
    if (lost.has(r.ts)) continue;
    const k = nameKey(r.name);
    const matched = emails.has(r.email) || (dig(r.phone) && phones.has(dig(r.phone))) || (k.length >= 4 && names.get(k) === 1);
    if (matched) continue;
    const id = String(r.ts);
    if ((sent[id] || []).includes(stage) || (sent[id] || []).length >= MAX_NUDGES) continue;
    const { subject, html, text: plain } = formFollowupMail(r, stage === '15m' && !(sent[id] || []).length);
    try {
      await sendMail(r.email, subject, html, plain);
      sent[id] = [...(sent[id] || []), stage]; n++;
    } catch (e) { console.error('form email', r.email, (e as Error).message); }
  }
  if (n) await setSetting(db, 'form_followups', JSON.stringify(sent));
  return n;
}

const RU_COLS = 'line_user_id, display_name, full_name, role, status, following, bot_paused, attention_note, needs_attention, interview_nudges, interview_nudged_at, no_show_count, applied_at, status_changed_at, interview_booked_at, interview_at, interview_done_at, interview_reminded_at, interview_url, interview_join_url, trial_sent_at, trial_due_at, trial_submitted_at, trial_reminded_at, offer_sent_at, offer_answer, docs_sent_at, docs_submitted_at, docs_verified_at, profile_id, clickup_joined_at';

/**
 * Journey timers (every minute): Calendly sync (every 5 min), LINE reminder 1 h before the interview,
 * trial deadline reminder (24 h before), and at 09:00 (Bangkok) an e-mail to the admins listing every "กันหลวม" alert.
 */
async function journeyTick(db: ReturnType<typeof sbAdmin>, now: number) {
  const res = { calendly: 0, interviewReminders: 0, interviewFollowups: 0, trialReminders: 0, digest: 0, delayed: 0, error: '' };
  const minute = new Date(now).getUTCMinutes();
  if (calendlyConfigured() && minute % 5 === 0) {
    const r = await syncCalendly(db); res.calendly = r.updated; if (r.error) res.error = r.error;
  }
  const { data: rows } = await db.from('line_users').select(RU_COLS).in('status', ['applied', 'interview', 'trial', 'offer', 'onboarding', 'approved']);
  for (const u of rows || []) {
    const name = u.full_name || u.display_name || '';
    try {
      // 1 hour before the interview (sent once; a rescheduled time clears interview_reminded_at).
      if (u.status === 'interview' && u.interview_at && !u.interview_reminded_at && u.following) {
        const left = +new Date(u.interview_at) - now;
        if (left > 0 && left <= 60 * MIN) {
          const body = interviewReminderText(name, u.interview_at, u.interview_join_url || '');
          await push(u.line_user_id, [text(body)]);
          await db.from('line_users').update({ interview_reminded_at: new Date(now).toISOString() }).eq('line_user_id', u.line_user_id);
          await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: body });
          await logEvent(db, u.line_user_id, 'แจ้งเตือนใน LINE 1 ชม.ก่อนสัมภาษณ์');
          res.interviewReminders++;
        }
      }
      // Stage 2, passed but no interview booked: follow up at most 2 times (1 day after the stage / their last message, then 2 days later),
      // only 10:00–19:00 Bangkok, never while an admin handles the chat or a question waits for the team.
      if (u.status === 'interview' && !u.interview_at && !u.interview_done_at && u.following && !u.bot_paused && (u.interview_nudges || 0) < 2
        && !(u.needs_attention && (u.attention_note || '').startsWith('รอแอดมินตอบ'))) {
        const bkkHour = (new Date(now).getUTCHours() + 7) % 24;
        const { data: lastMsg } = await db.from('line_messages').select('created_at').eq('line_user_id', u.line_user_id).eq('role', 'user').order('id', { ascending: false }).limit(1).maybeSingle();
        const since = Math.max(+new Date(u.status_changed_at || 0), +new Date(lastMsg?.created_at || 0), +new Date(u.interview_nudged_at || 0));
        const wait = (u.interview_nudges || 0) === 0 ? DAY : 2 * DAY;
        if (bkkHour >= 10 && bkkHour < 19 && now - since >= wait) {
          const n = (u.interview_nudges || 0) + 1;
          const you = name ? `คุณ${name}` : 'คุณ';
          const body = u.interview_booked_at
            ? `สวัสดีค่ะ${you} 😊 ทีม HOOSE ยังไม่พบนัดสัมภาษณ์ของ${you}ในระบบค่ะ (อาจจองด้วยอีเมลอื่น) รบกวนพิมพ์วันและเวลาที่นัดไว้ในแชทนี้ หรือกดเลือกเวลาใหม่จากปุ่มด้านล่างได้เลยค่ะ`
            : n === 1
              ? `สวัสดีค่ะ${you} 😊 ทีม HOOSE ยังรอนัดคุยกับ${you}อยู่นะคะ กดปุ่มด้านล่างเพื่อเลือกเวลาสัมภาษณ์ (ประมาณ 30 นาที ทาง Google Meet) นัดแล้วพิมพ์ "เสร็จสิ้น" ในแชทนี้ ถ้าไม่มีเวลาที่สะดวก พิมพ์ช่วงเวลาที่ว่างมาได้เลย ทีมจะจัดเวลาให้ค่ะ`
              : `${you} ยังสนใจร่วมงานกับ HOOSE อยู่ไหมคะ 😊 ถ้ายังสนใจ กดเลือกเวลาสัมภาษณ์จากปุ่มด้านล่างได้เลย หรือพิมพ์ช่วงเวลาที่สะดวกมาในแชทนี้ ทีมจะจัดเวลาให้ค่ะ`;
          const cardMsg = resultCard('interview', u.role, body, (u as { interview_url?: string }).interview_url || '');
          await push(u.line_user_id, [cardMsg || text(body)]);
          await db.from('line_users').update({ interview_nudges: n, interview_nudged_at: new Date(now).toISOString() }).eq('line_user_id', u.line_user_id);
          await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: body });
          await logEvent(db, u.line_user_id, `ติดตามนัดสัมภาษณ์ ครั้งที่ ${n}/2`, '', 'ระบบ');
          res.interviewFollowups++;
        }
      }
      // Trial work: one reminder before the deadline if nothing was sent yet — 24 h before, or later when the brief gave less time
      // (never in the first two-thirds of the time they were given), and only 09:00–20:00 Bangkok.
      if (u.status === 'trial' && u.trial_sent_at && u.trial_due_at && !u.trial_submitted_at && !u.trial_reminded_at && u.following) {
        const due = +new Date(u.trial_due_at), given = due - +new Date(u.trial_sent_at), left = due - now;
        const h = (new Date(now).getUTCHours() + 7) % 24;
        if (left > 0 && left <= Math.min(DAY, given / 3) && h >= 9 && h < 20) {
          const body = `คุณ${name} อย่าลืมส่งผลงานทดลองนะคะ กำหนดส่ง ${new Date(u.trial_due_at).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' })} ส่งลิงก์ในแชทนี้แล้วพิมพ์ "เสร็จสิ้น" ค่ะ`;
          await push(u.line_user_id, [text(body)]);
          await db.from('line_users').update({ trial_reminded_at: new Date(now).toISOString() }).eq('line_user_id', u.line_user_id);
          await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: body });
          await logEvent(db, u.line_user_id, 'เตือนกำหนดส่งงานทดลอง');
          res.trialReminders++;
        }
      }
    } catch (e) { console.error('journey', u.line_user_id, (e as Error).message); }
  }
  // Messages the team scheduled for later (interview "ไม่ผ่าน" → 6 h). A stage move in between cancels it.
  const { data: later } = await db.from('line_users').select('line_user_id, status, role, following, delayed_msg').not('delayed_msg', 'is', null).lte('delayed_at', new Date(now).toISOString());
  for (const u of later || []) {
    try {
      await db.from('line_users').update({ delayed_msg: null, delayed_at: null }).eq('line_user_id', u.line_user_id);
      if (u.status !== 'rejected' || !u.following) continue;
      const m = String(u.delayed_msg || '');
      const card = resultCard('rejected', u.role, m);
      await push(u.line_user_id, [card || text(m)]);
      await db.from('line_messages').insert({ line_user_id: u.line_user_id, role: 'assistant', content: `[แอดมิน] ${u.delayed_msg}` });
      await logEvent(db, u.line_user_id, 'ส่งข้อความ "ไม่ผ่าน" (ตั้งเวลาไว้)', '', 'ระบบ');
      res.delayed++;
    } catch (e) { console.error('delayed', u.line_user_id, (e as Error).message); }
  }
  // Daily 09:00 Bangkok (02:00 UTC): e-mail the admins what is stuck.
  const d = new Date(now);
  if (d.getUTCHours() === 2 && minute === 0) {
    try { const g = await sendGroupSummaries(db); (res as Record<string, unknown>).groups = g.sent; if (g.errors.length) console.error('groups', g.errors.join(' | ')); }
    catch (e) { console.error('groups', (e as Error).message); }
  }
  if (d.getUTCHours() === 2 && minute === 0 && mailConfigured()) {
    try { res.digest = await digest(db, (rows || []) as unknown as (RU & { line_user_id: string })[]); } catch (e) { console.error('digest', (e as Error).message); }
  }
  return res;
}

async function digest(db: ReturnType<typeof sbAdmin>, rows: (RU & { line_user_id: string })[]) {
  const items = rows.map(u => ({ u, a: alerts(u) })).filter(x => x.a.length);
  if (!items.length) return 0;
  const { data: admins } = await db.from('hoose_admins').select('user_id');
  const emails: string[] = [];
  for (const a of admins || []) {
    const { data } = await db.auth.admin.getUserById(a.user_id);
    if (data.user?.email) emails.push(data.user.email);
  }
  if (!emails.length) return 0;
  const site = SITE;
  const lines = JOURNEY.flatMap(st => {
    const xs = items.filter(x => x.u.status === st.key);
    return xs.length ? [`${st.no}. ${st.title}`, ...xs.map(x => `  • ${x.u.full_name || x.u.display_name} — ${x.a.map(a => a.text).join(' / ')} (${subStep(x.u)})`)] : [];
  });
  const subject = `HOOSE · Pipeline มี ${items.length} คนที่ต้องดำเนินการ`;
  const textBody = ['สรุปงานรับสมัครที่ค้าง (กันหลวม) ประจำวัน', ...lines, '', `เปิด Pipeline: ${site}/admin/line`].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#0E0E1A"><p><b>สรุปงานรับสมัครที่ค้าง ประจำวัน</b></p>${lines.map(l => `<p style="margin:2px 0">${l.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!))}</p>`).join('')}<p><a href="${site}/admin/line" style="color:#0D00FF;font-weight:bold">เปิด Pipeline</a></p></div>`;
  for (const e of emails) await sendMail(e, subject, html, textBody);
  return emails.length;
}
