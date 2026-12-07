// Recruiting journey (client safe): the stages, what each needs from the team (human action), and the
// "กันหลวม" alerts for anything waiting too long. Used by the Pipeline, the person page and the reminders cron.

export type RU = {
  status: string; role: string | null; full_name?: string; display_name?: string;
  applied_at?: string | null; status_changed_at?: string | null;
  interview_booked_at?: string | null; interview_at?: string | null; interview_done_at?: string | null; no_show_count?: number;
  trial_sent_at?: string | null; trial_due_at?: string | null; trial_submitted_at?: string | null; trial_url?: string | null;
  offer_sent_at?: string | null; offer_answer?: string | null; offer_answered_at?: string | null; rate?: number | null; editor_type?: string | null;
  docs_sent_at?: string | null; docs_submitted_at?: string | null; docs_verified_at?: string | null;
  welcome_sent_at?: string | null; profile_id?: string | null; clickup_user_id?: number | null; clickup_joined_at?: string | null;
};

export const JOURNEY = [
  { key: 'applied',    no: 1, title: 'ตรวจผลงาน',          hint: 'ดูผลงาน → อนุมัติ / ปฏิเสธ' },
  { key: 'interview',  no: 2, title: 'สัมภาษณ์',           hint: 'นัดผ่าน Calendly · เตือนใน LINE 1 ชม.ก่อน' },
  { key: 'trial',      no: 3, title: 'ผลงานทดลอง',        hint: 'ส่งโจทย์ → รับงาน → ผ่าน / ไม่ผ่าน' },
  { key: 'offer',      no: 4, title: 'ตกลงราคา',           hint: 'ทีมประเมินราคา → ผู้สมัครกดยอมรับใน LINE' },
  { key: 'onboarding', no: 5, title: 'เอกสาร + ยืนยันตัวตน', hint: 'ผู้สมัครส่งข้อมูล/เซ็น → ทีมตรวจภายใน 3 วัน' },
  { key: 'approved',   no: 6, title: 'ยินดีต้อนรับ + ClickUp', hint: 'คู่มือ ClickUp + นโยบาย → เข้า Workspace' },
  { key: 'active',     no: 7, title: 'พร้อมรับงาน',         hint: 'ทีมงานตัดต่อ HOOSE' }
] as const;

const H = 3600e3, D = 24 * H;
const t = (s?: string | null) => (s ? +new Date(s) : 0);
const ago = (s?: string | null) => (s ? Date.now() - t(s) : 0);

/** Where the person is inside their stage: the sub-step, shown on the card and the person page. */
export function subStep(u: RU): string {
  switch (u.status) {
    case 'applied': return 'รอทีมตรวจผลงาน';
    case 'interview':
      if (u.interview_done_at) return 'สัมภาษณ์แล้ว · รอส่งโจทย์ทดลอง';
      if (u.interview_at) return t(u.interview_at) > Date.now() ? 'นัดแล้ว · รอวันสัมภาษณ์' : 'ถึงเวลานัดแล้ว · รอทีมยืนยันผล';
      return u.interview_booked_at ? 'ผู้สมัครแจ้งว่านัดแล้ว · ยังไม่พบเวลาใน Calendly' : 'รอผู้สมัครเลือกเวลานัด';
    case 'trial':
      if (!u.trial_sent_at) return 'รอทีมส่งโจทย์ทดลอง';
      return u.trial_submitted_at ? 'ส่งงานทดลองแล้ว · รอทีมตรวจ' : 'รอผู้สมัครส่งงานทดลอง';
    case 'offer':
      if (!u.offer_sent_at) return 'รอทีมประเมินราคาและส่งข้อเสนอ';
      return u.offer_answer === 'talk' ? 'ผู้สมัครขอคุยเรื่องราคา' : 'รอผู้สมัครตอบรับราคา';
    case 'onboarding':
      if (u.docs_verified_at) return 'ยืนยันตัวตนแล้ว';
      return u.docs_submitted_at ? 'ส่งเอกสารแล้ว · รอทีมตรวจ/ยืนยันตัวตน' : 'รอผู้สมัครส่งข้อมูลและเอกสาร';
    case 'approved':
      if (!u.profile_id) return 'รอผู้สมัครสร้างบัญชี HOOSE';
      return u.clickup_joined_at ? 'เข้า ClickUp แล้ว' : 'มีบัญชีแล้ว · รอทีมเพิ่มเข้า ClickUp Workspace';
    case 'active': return 'พร้อมรับงานจริง';
    default: return '';
  }
}

/** Is the next move the team's? (Human action) */
export function teamTurn(u: RU): boolean {
  switch (u.status) {
    case 'applied': return true;
    case 'interview': return !!u.interview_done_at || (!!u.interview_at && t(u.interview_at) < Date.now());
    case 'trial': return !u.trial_sent_at || !!u.trial_submitted_at;
    case 'offer': return !u.offer_sent_at || u.offer_answer === 'talk';
    case 'onboarding': return !!u.docs_submitted_at && !u.docs_verified_at;
    case 'approved': return !!u.profile_id && !u.clickup_joined_at;
    default: return false;
  }
}

/** "กันหลวม": things waiting too long. level 'red' = overdue for the team or a broken step, 'amber' = watch. */
export function alerts(u: RU): { level: 'red' | 'amber'; text: string }[] {
  const out: { level: 'red' | 'amber'; text: string }[] = [];
  const since = u.status === 'applied' ? u.applied_at || u.status_changed_at : u.status_changed_at;
  switch (u.status) {
    case 'applied':
      if (ago(since) > 2 * D) out.push({ level: 'red', text: 'รอตรวจผลงานเกิน 2 วัน' });
      break;
    case 'interview':
      if (!u.interview_at && !u.interview_booked_at && ago(since) > 2 * D) out.push({ level: 'amber', text: 'ยังไม่นัดเวลาเกิน 2 วัน' });
      if (u.interview_booked_at && !u.interview_at && ago(u.interview_booked_at) > 3 * H) out.push({ level: 'amber', text: 'แจ้งว่านัดแล้ว แต่ไม่พบใน Calendly · ใส่เวลาเอง' });
      if (u.interview_at && !u.interview_done_at && Date.now() - t(u.interview_at) > 2 * H) out.push({ level: 'red', text: 'สัมภาษณ์ผ่านไปแล้ว · ยังไม่บันทึกผล' });
      break;
    case 'trial':
      if (!u.trial_sent_at && ago(since) > D) out.push({ level: 'red', text: 'ยังไม่ส่งโจทย์ทดลองเกิน 1 วัน' });
      if (u.trial_sent_at && !u.trial_submitted_at && u.trial_due_at && Date.now() > t(u.trial_due_at)) out.push({ level: 'red', text: 'เลยกำหนดส่งงานทดลอง' });
      if (u.trial_submitted_at && ago(u.trial_submitted_at) > 2 * D) out.push({ level: 'red', text: 'รอตรวจงานทดลองเกิน 2 วัน' });
      break;
    case 'offer':
      if (!u.offer_sent_at && ago(since) > D) out.push({ level: 'red', text: 'ยังไม่ส่งข้อเสนอราคาเกิน 1 วัน' });
      if (u.offer_sent_at && !u.offer_answer && ago(u.offer_sent_at) > 2 * D) out.push({ level: 'amber', text: 'ผู้สมัครยังไม่ตอบรับราคาเกิน 2 วัน' });
      if (u.offer_answer === 'talk') out.push({ level: 'red', text: 'ผู้สมัครขอคุยเรื่องราคา' });
      break;
    case 'onboarding':
      if (!u.docs_submitted_at && ago(u.docs_sent_at || since) > 3 * D) out.push({ level: 'amber', text: 'ยังไม่ส่งเอกสารเกิน 3 วัน' });
      if (u.docs_submitted_at && !u.docs_verified_at && ago(u.docs_submitted_at) > 3 * D) out.push({ level: 'red', text: 'ตรวจเอกสาร/ยืนยันตัวตนเกิน 3 วัน' });
      else if (u.docs_submitted_at && !u.docs_verified_at && ago(u.docs_submitted_at) > 2 * D) out.push({ level: 'amber', text: 'ครบ 3 วันพรุ่งนี้ · ตรวจเอกสาร' });
      break;
    case 'approved':
      if (!u.profile_id && ago(since) > 3 * D) out.push({ level: 'amber', text: 'ยังไม่สร้างบัญชี HOOSE เกิน 3 วัน' });
      if (u.profile_id && !u.clickup_joined_at && ago(since) > D) out.push({ level: 'red', text: 'ยังไม่เพิ่มเข้า ClickUp Workspace' });
      break;
  }
  return out;
}

/** Interview list order: booked times first (soonest first), then not booked yet (oldest first). */
export function interviewOrder(a: RU, b: RU) {
  const ta = t(a.interview_at), tb = t(b.interview_at);
  if (ta && tb) return ta - tb;
  if (ta) return -1;
  if (tb) return 1;
  return t(a.status_changed_at) - t(b.status_changed_at);
}

export const thTime = (s?: string | null) => s ? new Date(s).toLocaleString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }) : '';
