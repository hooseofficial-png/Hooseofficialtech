import type { LineMessage } from './line';

// Flex cards and quick replies for HOOSE Official.
// Brand: HOOSE blue #0D00FF, black and greys only (no green / yellow / orange / red).

const BLUE = '#0D00FF';
const INK = '#0E0E1A';
const GREY = '#6B6E7E';
export const SITE = process.env.NEXT_PUBLIC_SITE_URL || 'https://app.hooseofficial.site';
/** Editor application (Google Form), opened from the "กรอกใบสมัคร" button. */
export const EDITOR_APPLY_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLScDwPK3KVaD4aiR8Kig3Cu3h7sb2yeuxWp4SQNznXCkgfVkUQ/viewform?usp=dialog';
/** Step 5 for editors who passed: onboarding form. */
export const EDITOR_ONBOARD_FORM = 'https://forms.gle/9zCBtDNKpoCAe2au8';

type Btn = { label: string; data?: string; display?: string; uri?: string; primary?: boolean };

function button(b: Btn) {
  const action = b.uri
    ? { type: 'uri', label: b.label, uri: b.uri }
    : { type: 'postback', label: b.label, data: b.data, displayText: b.display || b.label };
  return b.primary ? { type: 'button', style: 'primary', color: BLUE, height: 'sm', action }
    : { type: 'button', style: 'secondary', height: 'sm', action };
}

function card(alt: string, title: string, lines: string[], buttons: Btn[], tag = 'HOOSE'): LineMessage {
  return {
    type: 'flex',
    altText: alt,
    contents: {
      type: 'bubble',
      header: { type: 'box', layout: 'vertical', paddingAll: '16px', backgroundColor: BLUE,
        contents: [{ type: 'text', text: tag, color: '#FFFFFF', weight: 'bold', size: 'sm' }] },
      body: { type: 'box', layout: 'vertical', spacing: 'md', contents: [
        { type: 'text', text: title, weight: 'bold', size: 'lg', color: INK, wrap: true },
        ...lines.map(t => ({ type: 'text', text: t, size: 'sm', color: GREY, wrap: true }))
      ] },
      ...(buttons.length ? { footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: buttons.map(button) } } : {})
    }
  };
}

// ---------- LIFF links ----------

/** LIFF app id from Vercel env (either name works). Server only. */
export function liffId() { return process.env.NEXT_PUBLIC_LIFF_ID || process.env.NEXT_LIFF_ID || ''; }

/** Opens a page of the HOOSE LIFF app: apply (form), status (my application), projects. Empty when LIFF is not set up. */
export function liffUrl(view: 'apply' | 'status' | 'projects' | 'work', params: Record<string, string> = {}) {
  const id = liffId();
  if (!id) return '';
  return `https://liff.line.me/${id}?` + new URLSearchParams({ view, ...params }).toString();
}
export const applyUrl = (role: string) => liffUrl('apply', { role });

// ---------- quick replies (the round buttons above the keyboard) ----------

type QR = { label: string; uri?: string; text?: string };

/** True only for people who passed AND signed up / signed in so their HOOSE account is linked to this LINE chat.
 *  Without a linked account nobody gets the "งานตัดของฉัน" / "โปรเจกต์ของฉัน" buttons or the work page. */
export const hasAccount = (u: { status: string; profile_id?: string | null }) =>
  ['approved', 'active'].includes(u.status) && !!u.profile_id;

/** Adds quick-reply buttons for people with a linked HOOSE account (status / projects). Others get the message unchanged. */
export function withQuickMenu(m: LineMessage, u: { role: string | null; status: string; profile_id?: string | null; survey_done_at?: string | null }): LineMessage {
  if (!hasAccount(u)) return m;
  const items: QR[] = [];
  // Editors: no button in chat (their work page is on the website after sign-in). Production crew: their projects.
  const url = u.role === 'editor' ? '' : liffUrl('projects');
  if (url) items.push({ label: '🎬 โปรเจกต์ของฉัน', uri: url });
  if (!items.length) return m;
  return { ...m, quickReply: { items: items.map(i => ({ type: 'action', action: { type: 'uri', label: i.label, uri: i.uri } })) } };
}

/** Sent (as 2 bubbles) when an applicant finishes: a compliment, then what happens next. */
export const DONE_TEXTS = [
  'ได้รับใบสมัครและผลงานของคุณเรียบร้อยแล้วค่ะ 🙏 กรุณารอการยืนยันจากทีม HOOSE ภายใน 1-3 วัน ในแชทนี้นะคะ ขอบคุณค่า'
];
export const DONE_TEXT = DONE_TEXTS.join('\n');

/** Every step that asks the person to do something ends with this, so the chat knows when to move on. */
export const FINISH_HINT = 'เมื่อดำเนินการเสร็จแล้ว กรุณาพิมพ์ "เสร็จสิ้น" ในแชทนี้ค่ะ';
/** Words that mean "I've done the step" (เสร็จสิ้น is the one we ask for). */
export const DONE_RE = /^(เสร็จสิ้น|เสร็จสิ้นแล้ว|เรียบร้อย|เรียบร้อยแล้ว|เสร็จแล้ว|ส่งครบแล้ว|ครบแล้ว|กรอกเสร็จแล้ว|กรอกแล้ว|ส่งฟอร์มแล้ว|นัดแล้ว|นัดเรียบร้อย|นัดเสร็จแล้ว|done)\s*(ค่ะ|ครับ|คะ|นะคะ|จ้า|จ้ะ)?[!！.]*$/i;

// ---------- funnel cards ----------

export function welcomeCard(name?: string): LineMessage {
  return card('ยินดีต้อนรับสู่ HOOSE · คุณคือใคร?',
    `ยินดีต้อนรับ${name ? 'คุณ' + name : ''} สู่ HOOSE 👋`,
    ['คุณคือใครคะ? เลือกด้านล่างได้เลยค่ะ 😊'],
    [
      { label: 'สมัครนักตัดต่อ', data: 'action=who&v=apply', display: 'สมัครนักตัดต่อ', primary: true },
      { label: 'ทีมงานโปรดักชัน', data: 'action=who&v=staff', display: 'ทีมงานโปรดักชัน' }
    ]);
}

/** "สมัครงาน" → which position. */
export function applyRoleCard(): LineMessage {
  return card('สมัครงาน · เลือกตำแหน่ง', 'สมัครตำแหน่งไหนคะ? ✨',
    ['เลือกตำแหน่งที่ต้องการสมัครด้านล่างค่ะ'],
    [
      { label: '✂️ นักตัดต่อ (Editor)', data: 'action=role&v=editor', display: 'นักตัดต่อ', primary: true },
      { label: '🎬 ทีมงานโปรดักชัน', data: 'action=role&v=crew', display: 'ทีมงานโปรดักชัน' }
    ]);
}

/** "ทีมงาน HOOSE" → sign in / sign up; the app checks which team the account belongs to. */
export function staffLoginCard(linkToken: string): LineMessage {
  return card('ทีมงาน HOOSE · เข้าสู่ระบบ', 'เข้าสู่ระบบ / สร้างบัญชี HOOSE 🔑',
    ['กดปุ่มด้านล่างเพื่อเข้าสู่ระบบ หรือสร้างบัญชีถ้ายังไม่มีค่ะ',
     'จากนั้นสร้างโปรเจกต์ใหม่ หรือเข้าร่วมโปรเจกต์ด้วย Party Code แล้วน้องฮูสจะเป็นผู้ช่วยประสานงานของคุณเลยค่ะ 💙'],
    [{ label: 'เข้าสู่ระบบ / สร้างบัญชี', uri: accountUrl(linkToken) + '&staff=1', primary: true }]);
}

export function nextStepCard(role: string): LineMessage {
  if (role === 'editor') return card('สมัครนักตัดต่อ · ตอบแบบสอบถาม', 'แบบสอบถามนักตัดต่อ',
    ['ใช้เวลาไม่เกิน 5 นาที เพื่อเก็บข้อมูลไว้ประเมินผลงานและการว่าจ้างในอนาคต',
     '1. กดปุ่ม "ตอบแบบสอบถาม" ด้านล่าง ตอบให้ครบ (ใส่ลิงก์ผลงาน และใช้อีเมลเดียวกับที่ให้ไว้ในแชท) แล้วกดส่ง',
     '2. พิมพ์ "เสร็จสิ้น" ในแชทนี้ แล้วรอการยืนยันจากทีมภายใน 1-3 วันค่ะ'],
    [{ label: 'ตอบแบบสอบถาม', uri: EDITOR_APPLY_FORM, primary: true }]);
  if (role === 'crew') return { type: 'text', text: 'กรุณาพิมพ์ชื่อ-นามสกุลของคุณค่ะ' };
  return card('PM / Producer · เปิดแอป HOOSE', 'PM / Producer',
    ['จัดการโปรเจกต์ ทีมงาน และปฏิทินได้ที่แอป HOOSE', 'กรุณากดปุ่มด้านล่างเพื่อสมัครหรือเข้าสู่ระบบค่ะ'],
    [{ label: 'สมัคร / เข้าสู่ระบบ HOOSE', uri: SITE + '/login?mode=signup', primary: true }]);
}

export function appliedCard(name: string, role: string): LineMessage {
  return card('ได้รับใบสมัครแล้ว', `ได้รับใบสมัครของคุณ${name ? name : ''}แล้วค่ะ 🎉`,
    role === 'editor'
      ? ['ขอบคุณที่ส่งผลงานมานะคะ 🙏', 'อีกนิดเดียว! ตอบแบบสอบถาม 4 ข้อด้านล่าง แค่กดเลือก ไม่ต้องพิมพ์ค่ะ']
      : ['ขอบคุณที่ส่งผลงานมานะคะ 🙏', 'ทีม HOOSE จะดูผลงานและแจ้งผลในแชทนี้ภายใน 1-3 วันทำการค่ะ'], []);
}

/** "My status" card with a button to the LIFF status page (works like a mini dashboard). */
export function statusCard(u: { full_name?: string; display_name?: string; status: string; role: string | null; profile_id?: string | null }): LineMessage {
  const editor = u.role === 'editor';
  const linked = hasAccount(u);
  // Editors: never a button in chat; their work page is on the website after sign-in.
  const url = editor ? '' : liffUrl('status');
  const line: Record<string, string> = {
    new: 'ยังไม่ได้เริ่มสมัคร', applying: 'เลือกบทบาทแล้ว รอกรอกใบสมัคร', applied: 'ส่งใบสมัครแล้ว ทีมกำลังดูผลงาน 👀',
    interview: 'ผ่านรอบผลงานแล้ว รอสัมภาษณ์ 🗓️', approved: 'ผ่านการคัดเลือกแล้ว 🎉', rejected: 'รอบนี้ยังไม่ผ่าน',
    active: 'เป็นทีมงาน HOOSE แล้ว 💙', blocked: 'บัญชีถูกระงับ'
  };
  return card('สถานะของฉัน', 'สถานะของฉัน 📋', [line[u.status] || u.status, editor ? (linked ? 'ดูงานตัดทั้งหมดได้ที่ Hooseofficial.site หลังเข้าสู่ระบบค่ะ' : 'สร้างบัญชีหรือเข้าสู่ระบบ HOOSE ให้เรียบร้อยก่อน แล้วจะดูงานตัดของคุณได้ค่ะ') : 'กดดูรายละเอียดและอัปเดตโปรเจกต์ได้ที่นี่ค่ะ'],
    url ? [{ label: editor ? 'งานตัดของฉัน' : 'เปิดดูสถานะ', uri: url, primary: true }] : []);
}

// ---------- editor questionnaire (tap to answer; no AI cost) ----------

export const SURVEY = [
  { key: 'style', title: 'สไตล์งานตัดที่ถนัดที่สุดคือแบบไหนคะ? 🎞️', multi: false,
    options: [['lifestyle', 'ไลฟ์สไตล์'], ['clinic', 'คลินิก / ความงาม'], ['brand', 'Personal Brand'], ['vlog', 'Vlog']] },
  { key: 'per_week', title: 'หนึ่งสัปดาห์ตัดได้ประมาณกี่คลิปคะ? ⏱️', multi: false,
    options: [['1-2', '1-2 คลิป'], ['3-5', '3-5 คลิป'], ['6-10', '6-10 คลิป'], ['10+', 'มากกว่า 10 คลิป']] },
  { key: 'work', title: 'สะดวกทำงานรูปแบบไหนคะ? 💼', multi: false,
    options: [['fulltime', 'Full-time'], ['parttime', 'Part-time']] },
  { key: 'apps', title: 'ใช้โปรแกรมตัดต่ออะไรบ้างคะ? 💻', multi: true,
    options: [['premiere', 'Adobe Premiere Pro'], ['capcut', 'CapCut'], ['aftereffects', 'After Effects']] }
] as const;

export const SURVEY_LABEL: Record<string, Record<string, string>> = Object.fromEntries(
  SURVEY.map(q => [q.key, Object.fromEntries(q.options.map(([v, l]) => [v, l]))]));

/** One question card. For the multi-choice question, tapped options show a check and a "done" button appears. */
export function surveyCard(index: number, picked: string[] = []): LineMessage {
  const q = SURVEY[index];
  const btns: Btn[] = q.options.map(([v, l]) => ({
    label: (picked.includes(v) ? '✅ ' : '') + l,
    data: `action=survey&q=${q.key}&v=${v}`,
    display: l,
    primary: false
  }));
  if (q.multi) btns.push({ label: picked.length ? 'เสร็จแล้ว ➜' : 'เลือกอย่างน้อย 1 ข้อ', data: `action=survey&q=${q.key}&v=__done`, display: 'เลือกเสร็จแล้ว', primary: true });
  return card(`แบบสอบถาม ข้อ ${index + 1}/${SURVEY.length}`, q.title,
    [q.multi ? 'เลือกได้หลายข้อ แล้วกด "เสร็จแล้ว" ค่ะ' : 'กดเลือก 1 ข้อได้เลยค่ะ'], btns, `แบบสอบถาม ${index + 1}/${SURVEY.length}`);
}

export function surveyDoneCard(): LineMessage {
  return card('ตอบแบบสอบถามครบแล้ว', 'ครบแล้ว ขอบคุณมาก ๆ เลยค่ะ 🙌',
    ['ทีม HOOSE จะดูผลงานและแจ้งผลในแชทนี้ภายใน 1-3 วันทำการนะคะ', 'ระหว่างรอ ถามน้องฮูสได้ตลอดเลยค่ะ 💙'], []);
}

// ---------- results sent from the admin dashboard ----------

/** Opens the app sign-up and links the new account to this LINE user (signed token from lib/line). */
/** After linking a production account: next step is a project (create one, or join with a Party Code). */
export function projectStartCard(): LineMessage {
  return card('เริ่มโปรเจกต์ใน HOOSE', 'ขั้นต่อไป: เริ่มโปรเจกต์ 🎬',
    ['สร้างโปรเจกต์ใหม่ หรือเข้าร่วมโปรเจกต์ของทีมด้วย Party Code ได้เลยค่ะ',
     'เข้าโปรเจกต์แล้ว ถามน้องฮูสได้เลย เช่น "สรุปโปรเจกต์" "ตำแหน่งในกอง" "ขอ call sheet"'],
    [{ label: 'สร้างโปรเจกต์ / ใส่ Party Code', uri: `${SITE}/welcome`, primary: true }]);
}

/** Project documents as buttons (signed links, 7 days). */
export function filesCard(files: { name: string; url: string; category: string }[]): LineMessage {
  const one = (f: { name: string; url: string; category: string }) => {
    const pdf = /\.pdf($|\?)/i.test(f.name) || /\.pdf(\?|$)/i.test(f.url);
    return { type: 'bubble', size: 'kilo',
      header: { type: 'box', layout: 'vertical', paddingAll: '14px', backgroundColor: BLUE,
        contents: [{ type: 'text', text: pdf ? 'PDF · เอกสารโปรเจกต์' : 'เอกสารโปรเจกต์', color: '#FFFFFF', weight: 'bold', size: 'xs' }] },
      body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
        { type: 'text', text: '📎 ' + f.name, weight: 'bold', size: 'md', color: INK, wrap: true, maxLines: 3 },
        ...(f.category ? [{ type: 'text', text: 'โฟลเดอร์: ' + f.category, size: 'xs', color: GREY, wrap: true }] : []),
        { type: 'text', text: 'ลิงก์เปิดได้ 7 วัน', size: 'xxs', color: GREY }
      ] },
      footer: { type: 'box', layout: 'vertical', contents: [button({ label: 'เปิดไฟล์', uri: f.url, primary: true })] } };
  };
  const list = files.slice(0, 5);
  return { type: 'flex', altText: 'เอกสารโปรเจกต์: ' + list.map(f => f.name).join(', ').slice(0, 300),
    contents: list.length === 1 ? one(list[0]) : { type: 'carousel', contents: list.map(one) } } as LineMessage;
}

export const accountUrl = (token: string) => `${SITE}/line/link?t=${encodeURIComponent(token)}`;

/** Meeting link sent when the portfolio is approved. */
export const MEETING_URL = 'https://calendly.com/hooseofficial/30min';

/**
 * Card for each pipeline step the team moves someone to:
 * interview (book a call) · onboarding (documents + data form) · approved (create a HOOSE account) · rejected · active.
 */
/** Editor type shown when we announce a pass (never the price). */
export const EDITOR_TYPE_TH: Record<string, string> = {
  general: 'นักตัดต่อทั่วไป · นักตัดต่อคลิปสั้นฟรีแลนซ์ในระบบทั่วไป',
  motion: 'AE Motion · นักตัดต่อคลิปสั้น After Effects'
};

/** Extra details some steps carry (trial brief, offer price, welcome links). */
export type StepExtra = {
  trialBrief?: string; trialDue?: string | null; rate?: number | null; scope?: string; scopeUrl?: string;
  links?: { tutorial?: string; policy?: string; clickup?: string; call?: string };
};
const dueTh = (s?: string | null) => s ? new Date(s).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' }) : '';

export function resultCard(status: string, role: string | null, message: string, interviewUrl = '', linkToken = '', docs: { name: string; url: string }[] = [], editorType: string | null = null, x: StepExtra = {}): LineMessage | null {
  const typeLine = role === 'editor' && editorType && EDITOR_TYPE_TH[editorType] ? ['ประเภท: ' + EDITOR_TYPE_TH[editorType]] : [];
  if (status === 'trial') {
    const link = (x.trialBrief || '').match(/https?:\/\/\S+/)?.[0];
    return card('ผ่านการสัมภาษณ์ · งานทดลอง', 'ผ่านเข้ารอบ · ผลงานทดลอง', [
      message,
      x.trialBrief ? 'โจทย์: ' + x.trialBrief.replace(/https?:\/\/\S+/g, '').trim().slice(0, 300) : '',
      x.trialDue ? 'กำหนดส่ง: ' + dueTh(x.trialDue) : '',
      'ส่งลิงก์ผลงานทดลอง (Google Drive / YouTube) ในแชทนี้ แล้วพิมพ์ "เสร็จสิ้น" ค่ะ'
    ].filter(Boolean), link ? [{ label: 'เปิดโจทย์/ฟุตเทจ', uri: link, primary: true }] : [], 'HOOSE · ผลงานทดลอง');
  }
  if (status === 'offer') return card('รายละเอียดงานและเรทราคา', 'รายละเอียดงานและเรทราคา', [
    message,
    ...typeLine,
    x.scope ? 'ขอบเขตงาน: ' + x.scope.slice(0, 500) : x.scopeUrl ? 'ขอบเขตงาน (Workscope): เปิดไฟล์จากปุ่มด้านล่าง' : '',
    x.rate ? `เรทราคา: ${x.rate.toLocaleString('th-TH')} บาท / ชิ้นงาน` : '',
    'กรุณากด "ตกลง" เพื่อไปขั้นถัดไป หรือ "ขอคุยเพิ่ม" หากต้องการคุยกับทีมค่ะ'
  ].filter(Boolean), [
    { label: '✓ ตกลง', data: 'action=offer&a=yes', display: 'ตกลงรายละเอียดงานค่ะ/ครับ', primary: true },
    { label: 'ขอคุยเพิ่ม', data: 'action=offer&a=talk', display: 'ขอคุยรายละเอียดเพิ่มค่ะ/ครับ' }
  ], 'HOOSE · รายละเอียดงาน');
  if (status === 'interview') return card('ผ่านการพิจารณาผลงาน · นัดสัมภาษณ์ พูดคุยกับทีม', 'ผ่านการพิจารณาผลงาน', [message, ...typeLine, 'กรุณากดปุ่มด้านล่างเพื่อเลือกเวลานัดสัมภาษณ์ พูดคุย แล้วพิมพ์ "เสร็จสิ้น" ในแชทนี้ค่ะ'],
    [{ label: 'เลือกเวลานัดสัมภาษณ์', uri: interviewUrl || MEETING_URL, primary: true }]);
  if (status === 'onboarding') return card('ข้อมูลส่วนตัว เอกสาร และยืนยันตัวตน', 'ข้อมูลส่วนตัว + เอกสาร', [
    message,
    docs.length ? '1. อ่านและเซ็นเอกสารด้านล่าง' : '',
    (docs.length ? '2' : '1') + '. กรอกแบบฟอร์มข้อมูลส่วนตัว (ใช้ยืนยันตัวตน)',
    (docs.length ? '3' : '2') + '. พิมพ์ "เสร็จสิ้น" ในแชทนี้',
    'ทีมจะตรวจเอกสารและยืนยันตัวตนภายใน 3 วันค่ะ'
  ].filter(Boolean), [
    ...docs.slice(0, 3).map(d => ({ label: d.name.slice(0, 32), uri: d.url })),
    { label: 'กรอกแบบฟอร์มข้อมูล', uri: EDITOR_ONBOARD_FORM, primary: true }
  ]);
  if (status === 'approved') {
    const L = x.links || {};
    return card('ผ่านการอนุมัติ · ยินดีต้อนรับสู่ทีม HOOSE', 'ยินดีต้อนรับสู่ทีมตัดต่อ HOOSE 🎉', [message, ...typeLine,
      '1. ดูวิดีโอวิธีรับงานใน ClickUp และอ่านนโยบายการทำงาน',
      '2. สร้างบัญชี HOOSE แล้วพิมพ์ "เสร็จสิ้น" ในแชทนี้',
      '3. ทีมจะเพิ่มคุณเข้า ClickUp Workspace' + (L.call ? ' (อยากให้ทีมอธิบายการใช้ ClickUp กดนัดคุยได้ค่ะ)' : '')],
      [
        ...(L.tutorial ? [{ label: '▶ วิดีโอวิธีรับงาน', uri: L.tutorial }] : []),
        ...(L.policy ? [{ label: 'นโยบายการทำงาน', uri: L.policy }] : []),
        ...(L.call ? [{ label: 'นัดคุยเรื่อง ClickUp', uri: L.call }] : []),
        ...(linkToken ? [{ label: 'สร้างบัญชี HOOSE', uri: accountUrl(linkToken), primary: true }] : [])
      ], 'HOOSE · ยินดีต้อนรับ');
  }
  if (status === 'rejected') return card('ผลการสมัคร', 'ผลการสมัคร', [message], []);
  if (status === 'active') return card('ลงทะเบียนทีมงานแล้ว', 'เป็นทีมงาน HOOSE แล้ว 💙', [message],
    role !== 'editor' && liffUrl('projects') ? [{ label: '🎬 ดูโปรเจกต์', uri: liffUrl('projects'), primary: true }] : []);
  return null;
}

/** 1 hour before the interview: a plain text message with the Google Meet link. */
export function interviewReminderText(name: string, at: string, joinUrl = '') {
  return [
    `อีก 1 ชั่วโมงถึงเวลานัดสัมภาษณ์ค่ะ`,
    `คุณ${name} · ${dueTh(at)}`,
    joinUrl ? `ลิงก์ Google Meet: ${joinUrl}` : 'ลิงก์ประชุมอยู่ในอีเมลยืนยันนัดจาก Calendly ค่ะ',
    'หากไม่สะดวก กรุณาพิมพ์แจ้งในแชทนี้ค่ะ'
  ].join('\n');
}

/** After the app account is linked. */
export const ACCOUNT_DONE_TEXTS = [
  'บัญชี HOOSE ของคุณพร้อมแล้วค่ะ 🎉',
  'ต่อจากนี้ น้องฮูสจะเป็นผู้ช่วยของคุณ คอยแจ้งงานใหม่ อัปเดตงาน และตอบคำถามให้นะคะ มีอะไรพิมพ์ถามได้เลยค่ะ 💙'
];

// ---------- Open Call ----------

export type OcProject = { name: string; brand: string; type: string; start_date: string | null; end_date: string | null; locations: string[] | null; call_time: string | null };
const thDate = (d: string | null) => d ? new Date(d + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) : '';
export const dateRangeTh = (p: { start_date: string | null; end_date: string | null }) =>
  !p.start_date ? 'ยังไม่กำหนดวัน' : thDate(p.start_date) + (p.end_date && p.end_date !== p.start_date ? ' – ' + thDate(p.end_date) : '');

/** One Open Call position, with accept / decline postbacks. */
export function openCallCard(p: OcProject, pos: { id: string; position: string; scope: string; days: number | null }, announcementId: string): LineMessage {
  const lines = [
    [p.type, p.brand].filter(Boolean).join(' · '),
    '📅 ' + dateRangeTh(p) + (pos.days ? ` (${pos.days} วัน)` : ''),
    p.locations?.length ? '📍 ' + p.locations.join(', ') : '',
    pos.scope ? '📝 ' + pos.scope : ''
  ].filter(Boolean);
  return card(`Open Call · ${pos.position} · ${p.name}`, `${pos.position} · ${p.name}`, lines, [
    { label: '✋ สนใจรับงาน', data: `action=oc&a=accept&pos=${pos.id}&ann=${announcementId}`, display: 'สนใจรับงานนี้ค่ะ/ครับ', primary: true },
    { label: 'ไม่สะดวกรอบนี้', data: `action=oc&a=decline&pos=${pos.id}&ann=${announcementId}`, display: 'รอบนี้ไม่สะดวก' }
  ], 'HOOSE · OPEN CALL');
}

/** Sent when the team picks this person for a position: party code + project brief. */
export function partyCodeCard(p: OcProject & { party_code: string | null }, position: string): LineMessage {
  const code = p.party_code || '';
  return card(`ยืนยันงาน · ${p.name} · Party Code ${code}`, `ยืนยันแล้ว! ${position} · ${p.name} 🎬`, [
    code ? `Party Code: ${code}` : 'ทีมงานจะส่ง Party Code ให้เร็ว ๆ นี้ค่ะ',
    'กดปุ่มด้านล่าง ใส่ Party Code เพื่อเข้ากองถ่ายในแอป HOOSE แล้วจะเห็นคิว สถานที่ และเอกสารทั้งหมดค่ะ'
  ], code ? [{ label: 'เข้าร่วมกองถ่าย', uri: `${SITE}/join?code=${encodeURIComponent(code)}`, primary: true }] : [], 'HOOSE · ยืนยันงาน');
}

/** Short brief that follows the party code card (plain text, split into 2 bubbles if long). */
export function projectBrief(p: OcProject & { synopsis?: string | null; deliverables?: string | null; pm_name?: string | null; pm_phone?: string | null; special?: string | null }) {
  return [
    `📋 สรุปโปรเจกต์ ${p.name}`,
    [p.type, p.brand].filter(Boolean).join(' · '),
    '📅 ' + dateRangeTh(p) + (p.call_time ? ' · คอล ' + p.call_time.slice(0, 5) : ''),
    p.locations?.length ? '📍 ' + p.locations.join(', ') : '',
    p.synopsis ? '🎬 ' + p.synopsis.slice(0, 200) : '',
    p.deliverables ? '📦 ' + p.deliverables.slice(0, 120) : '',
    p.special ? '⚠️ ' + p.special.slice(0, 120) : '',
    p.pm_name ? `☎️ PM: ${p.pm_name}${p.pm_phone ? ' ' + p.pm_phone : ''}` : ''
  ].filter(Boolean).join('\n');
}

// ---------- Editing projects (ClickUp) ----------

const thDay = (ms: number | null) => ms ? new Date(ms).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' }) : 'ยังไม่กำหนด';
const daysLeft = (ms: number | null) => ms ? Math.ceil((ms - Date.now()) / 864e5) : null;

export type ProjectCall = { id: string; task_name: string; due_date: string | null; clips: number; reason: string; url: string; overdue: boolean; links: { label: string; url: string }[] };

/**
 * Open Call for an editing project (short): project, clips still to do, urgency or deadline, sample links,
 * and how to accept. Accepting is recorded; the team assigns in ClickUp.
 */
export function projectCallCard(c: ProjectCall): LineMessage {
  const due = c.due_date ? +new Date(c.due_date) : null;
  const status = c.overdue || c.reason === 'reassign' ? '🔥 งานด่วน' : `⏰ Deadline ${thDay(due)}`;
  const btns: Btn[] = [
    ...c.links.map(l => ({ label: l.label, uri: l.url })),
    { label: 'เปิดใน ClickUp', uri: c.url },
    { label: '✋ รับงานนี้', data: `action=ed&c=${c.id}`, display: 'รับงานนี้', primary: true }
  ];
  return card(`หานักตัดต่อ · ${c.task_name} · ${c.clips} คลิป`, `หานักตัดต่อ · ${c.task_name}`, [
    `🎬 ${c.clips} คลิปที่ยังไม่ได้ดำเนินการ`,
    status,
    'เช็กรายละเอียดใน ClickUp workspace · ถ้าต้องการรับ กดหรือพิมพ์ "รับงานนี้" ทีมงานจะมอบหมายงานให้ค่ะ'
  ], btns, c.overdue ? 'HOOSE · งานด่วน' : 'HOOSE · งานตัดต่อ');
}

export function projectAssignedCard(c: { task_name: string; due_date: string | null; clips: number }, url: string, inClickUp: boolean): LineMessage {
  return card(`รับงาน ${c.task_name} แล้ว`, 'รับงานแล้วค่ะ 🎉', [
    `${c.task_name} · ${c.clips} คลิป`,
    inClickUp ? 'เปิด ClickUp เพื่อดูรายละเอียดทุกคลิปและอัปเดตสถานะได้เลยค่ะ' : 'ได้รับแล้วค่ะ ทีมงานจะมอบหมายงานนี้ให้คุณใน ClickUp แล้วแจ้งกลับนะคะ'
  ], inClickUp ? [{ label: 'เปิดโปรเจกต์ใน ClickUp', uri: url, primary: true }] : [], 'HOOSE · งานตัดต่อ');
}

/** Individual heads-up: one project close to its deadline, with the clips not delivered yet. */
export function dueSoonCard(p: { name: string; url: string; due: number | null; open: { name: string }[]; total: number }, person: string): LineMessage {
  const d = daysLeft(p.due);
  const left = p.open.map(c => c.name).slice(0, 6).join(', ') + (p.open.length > 6 ? ` และอีก ${p.open.length - 6}` : '');
  return card(`ใกล้ครบกำหนด · ${p.name}`, `${p.name} ใกล้ครบกำหนดแล้วนะคะ ⏰`, [
    `คุณ${person} · Deadline ${thDay(p.due)}${d !== null ? (d <= 0 ? ' (วันนี้)' : ` (อีก ${d} วัน)`) : ''}`,
    p.total > 1 ? `ยังไม่ได้ส่ง ${p.open.length} จาก ${p.total} คลิป: ${left}` : 'ยังไม่ได้ส่งงานนี้',
    'อัปเดตสถานะใน ClickUp ได้เลย ติดอะไรบอกน้องฮูสได้ค่ะ 💙'
  ], [{ label: 'เปิดใน ClickUp', uri: p.url, primary: true }], 'HOOSE · งานตัดต่อ');
}

/** To the editor whose overdue project was handed to someone else. */
export function reassignedCard(p: { name: string; due: number | null }, person: string): LineMessage {
  return card(`ส่งต่อโปรเจกต์ ${p.name}`, 'โปรเจกต์นี้ขอส่งต่อให้คนอื่นนะคะ 🙏', [
    `คุณ${person} · ${p.name} เลยกำหนด ${thDay(p.due)} แล้ว`,
    'ทีมงานจึงขอส่งต่อให้คนอื่นช่วยตัดต่อ ถ้าทำเสร็จไปบางคลิปแล้ว หรือมีเหตุจำเป็น พิมพ์บอกน้องฮูสได้เลยค่ะ'
  ], [], 'HOOSE · งานตัดต่อ');
}

export function projectDoneCard(p: { name: string }, person: string): LineMessage {
  return card(`โปรเจกต์ ${p.name} เสร็จสิ้น`, 'โปรเจกต์เสร็จสิ้นแล้ว ขอบคุณมาก ๆ เลยค่ะ 🙌', [
    `คุณ${person} · ${p.name}`, 'ขอบคุณในความร่วมมือนะคะ มีโปรเจกต์ใหม่เมื่อไหร่ น้องฮูสจะส่งมาให้ก่อนเลย 💙'
  ], [], 'HOOSE · งานตัดต่อ');
}

/** Sick / leave: the jobs that will be released, with confirm / cancel buttons. */
export function leaveCard(name: string, lines: string[], leaveId: number): LineMessage {
  return card('ยืนยันปล่อยงานช่วงลา', 'ขอให้หายไว ๆ นะคะ 💙', [
    `คุณ${name} มีงานที่ครบกำหนดภายใน 2 สัปดาห์ ${lines.length} งาน:`,
    ...lines.slice(0, 12),
    'กด "ยืนยันปล่อยงาน" ระบบจะเอาคุณออกจากงานเหล่านี้ และประกาศหาคนรับงานแทนทันทีค่ะ'
  ], [
    { label: 'ยืนยันปล่อยงาน', data: `action=leave&id=${leaveId}&a=yes`, display: 'ยืนยันปล่อยงานช่วงลา', primary: true },
    { label: 'ไม่ต้อง', data: `action=leave&id=${leaveId}&a=no`, display: 'ยังไม่ต้องปล่อยงาน' }
  ], 'HOOSE · แจ้งลา');
}
