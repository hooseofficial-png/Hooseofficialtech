import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { getSetting, setSetting } from '@/lib/settings';
import { mailConfigured, sendMail } from '@/lib/mail';
import { push, text } from '@/lib/line';
import { formRows, nameKey, type FormRow } from '@/lib/gform';

// Called every minute by Supabase pg_cron (x-cron-key = app_settings.cron_key).
// People who started applying but have not finished get a short nudge:
//  • 15 minutes and again 1 h 30 min after they went quiet in the middle of a step: ask once more each time
//    (portfolio link, book the interview, read documents + data form, create the HOOSE account),
//    always ending with: เสร็จแล้วพิมพ์ "เสร็จสิ้น"
//  • 1, 3 and 5 days after their last message, with their progress (applicants only)
// Each nudge is sent once (line_reminders kind 'nudge'); a nudge never triggers another nudge.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60; // Google Sheets reads can be slow; 30 s timed out a few times

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** 15 min / 1 h 30 min nudges only for silences that start after this change went live (no burst to older chats). */
const NEW_NUDGES_FROM = Date.parse('2026-11-30T14:30:00Z');
type U = { line_user_id: string; display_name: string; full_name: string; email: string; phone: string; role: string | null; status: string; position: string; portfolio_url: string; created_at: string; profile_id: string | null; interview_booked_at: string | null; status_changed_at: string | null };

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
  if (u.status === 'onboarding') return `กรุณาอ่านเอกสารและกรอกแบบฟอร์มข้อมูล เมื่อเสร็จแล้วกรุณาพิมพ์ "เสร็จสิ้น" ในแชทนี้ค่ะ`;
  if (u.status === 'approved' && !u.profile_id) return `กรุณากดปุ่ม "สร้างบัญชี / เข้าสู่ระบบ HOOSE" ในการ์ดด้านบน เมื่อเสร็จแล้วกรุณาพิมพ์ "เสร็จสิ้น" ในแชทนี้ค่ะ`;
  return '';
}

export async function POST(req: Request) {
  const db = sbAdmin();
  const key = await getSetting(db, 'cron_key');
  if (!key || req.headers.get('x-cron-key') !== key) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const now = Date.now();
  const { data: people } = await db.from('line_users').select('line_user_id, display_name, full_name, email, phone, role, status, position, portfolio_url, created_at, profile_id, interview_booked_at, status_changed_at')
    .in('status', ['new', 'applying', 'interview', 'onboarding', 'approved']).eq('following', true).gte('created_at', new Date(now - 60 * DAY).toISOString());
  if (!people?.length) return NextResponse.json({ ok: true, sent: 0 });
  const ids = people.map(p => p.line_user_id);
  const [{ data: msgs }, { data: sent }] = await Promise.all([
    db.from('line_messages').select('id, line_user_id, role, content, created_at').in('line_user_id', ids).gte('created_at', new Date(now - 8 * DAY).toISOString()).order('id', { ascending: false }),
    db.from('line_reminders').select('line_user_id, clickup_task_id').eq('kind', 'nudge').in('line_user_id', ids)
  ]);
  const done = new Set((sent || []).map(r => `${r.line_user_id}|${r.clickup_task_id}`));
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

    // 15 min, then 1 h 30 min, after they went quiet mid-step (the bot spoke last): ask again so the application starts for real.
    const quiet = now - anchorAt;
    const stage = quiet >= 90 * MIN && quiet < DAY ? '90m' : quiet >= 15 * MIN && quiet < 90 * MIN ? '15m' : '';
    if (last && last.role === 'assistant' && stage && anchorAt >= NEW_NUDGES_FROM) {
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
  return NextResponse.json({ ok: true, sent: count, mailed });
}

const OA_ADD = 'https://line.me/R/ti/p/%40328flcle';
const escHtml = (x: string) => x.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const dig = (x: string) => { const d = (x || '').replace(/\D/g, '').replace(/^66/, '0'); return /^0\d{8,9}$/.test(d) ? d : ''; };

/**
 * Google Form answered but no LINE chat matches it (email, phone or unique full name): the recruiting can't start.
 * E-mail the applicant up to 4 times — 15 min, 1 h 30 min, 1 day and 3 days after they sent the form — asking them to add HOOSE on LINE and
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
  let n = 0;
  for (const { r, stage } of due) {
    const k = nameKey(r.name);
    const matched = emails.has(r.email) || (dig(r.phone) && phones.has(dig(r.phone))) || (k.length >= 4 && names.get(k) === 1);
    if (matched) continue;
    const id = String(r.ts);
    if ((sent[id] || []).includes(stage)) continue;
    const name = r.name ? 'คุณ' + r.name : 'คุณ';
    const first = stage === '15m' && !(sent[id] || []).length;
    const missing = [!r.name && 'ชื่อ-นามสกุล', !dig(r.phone) && 'เบอร์โทร', !/^https?:/.test(r.portfolio || '') && 'ลิงก์ผลงาน'].filter(Boolean) as string[];
    const subject = first ? `HOOSE · อีกขั้นเดียว ใบสมัครนักตัดต่อของ${name}` : `HOOSE · ยังรอ${name}อยู่นะคะ (ใบสมัครนักตัดต่อ)`;
    const lines = [
      `สวัสดีค่ะ${name}`,
      first ? 'ทีม HOOSE ได้รับแบบสอบถามนักตัดต่อของคุณแล้วค่ะ 🙏 เหลืออีกขั้นเดียว ใช้เวลาไม่ถึง 1 นาที เพื่อเริ่มการพิจารณา:'
            : 'ใบสมัครของคุณยังไม่ได้เริ่มพิจารณา เพราะทีมยังไม่พบแชท LINE ของคุณค่ะ ทำขั้นตอนสั้น ๆ นี้ได้เลยนะคะ:',
      `1. แอดไลน์ HOOSE: ${OA_ADD}`,
      `2. กด "สมัครนักตัดต่อ" แล้วพิมพ์ ชื่อ-นามสกุล, อีเมล (${r.email}) และเบอร์โทร`,
      ...(missing.length ? [`ข้อมูลที่ยังขาดในใบสมัคร: ${missing.join(', ')} (พิมพ์ในแชท LINE ได้เลยค่ะ)`] : []),
      '3. พิมพ์ "เสร็จสิ้น" น้องฮูสจะจับคู่ใบสมัครและยืนยันให้ในแชททันที',
      'ทีมจะแจ้งผลและติดต่องานผ่าน LINE ค่ะ ขอบคุณค่ะ',
      'ทีม HOOSE'
    ];
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#0E0E1A">${lines.map((l, i) =>
      i === 2 ? `<p>1. แอดไลน์ HOOSE: <a href="${OA_ADD}" style="color:#0D00FF;font-weight:bold">กดเพื่อเพิ่มเพื่อน @328flcle</a></p>` : `<p>${escHtml(l)}</p>`).join('')}</div>`;
    try {
      await sendMail(r.email, subject, html, lines.join('\n\n'));
      sent[id] = [...(sent[id] || []), stage]; n++;
    } catch (e) { console.error('form email', r.email, (e as Error).message); }
  }
  if (n) await setSetting(db, 'form_followups', JSON.stringify(sent));
  return n;
}
