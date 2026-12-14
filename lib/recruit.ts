// Recruiting journey (client safe): the stages, what each needs from the team (human action), and the
// "กันหลวม" alerts for anything waiting too long. Used by the Pipeline, the person page and the reminders cron.

export type RU = {
  status: string; role: string | null; full_name?: string; display_name?: string;
  applied_at?: string | null; status_changed_at?: string | null;
  interview_booked_at?: string | null; interview_at?: string | null; interview_done_at?: string | null; no_show_count?: number;
  trial_sent_at?: string | null; trial_due_at?: string | null; trial_submitted_at?: string | null; trial_url?: string | null;
  offer_sent_at?: string | null; offer_answer?: string | null; offer_scope?: string | null; interview_join_url?: string | null; offer_answered_at?: string | null; rate?: number | null; editor_type?: string | null;
  docs_sent_at?: string | null; docs_submitted_at?: string | null; docs_verified_at?: string | null;
  interview_nudges?: number | null; interview_nudged_at?: string | null;
  welcome_sent_at?: string | null; needs_attention?: boolean; attention_note?: string | null; profile_id?: string | null; clickup_user_id?: number | null; clickup_joined_at?: string | null;
};

export const JOURNEY = [
  { key: 'applied',    no: 1, title: 'ตรวจผลงาน',          hint: 'ดูผลงาน → อนุมัติ / ปฏิเสธ' },
  { key: 'interview',  no: 2, title: 'สัมภาษณ์',           hint: 'นัดผ่าน Calendly · เตือนใน LINE 1 ชม.ก่อน' },
  { key: 'trial',      no: 3, title: 'ผลงานทดลอง',        hint: 'ส่งโจทย์ → รับงาน → ผ่าน / ไม่ผ่าน' },
  { key: 'offer',      no: 4, title: 'ตกลงรายละเอียดงาน',   hint: 'Workscope + เรทราคา → ผู้สมัครกดตกลงใน LINE' },
  { key: 'onboarding', no: 5, title: 'เอกสาร + ยืนยันตัวตน', hint: 'ผู้สมัครส่งข้อมูล/เซ็น → ทีมตรวจภายใน 3 วัน' },
  { key: 'approved',   no: 6, title: 'เสร็จสิ้น',            hint: 'การ์ดยินดีต้อนรับ + ClickUp → เข้า Workspace' },
  { key: 'active',     no: 7, title: 'พร้อมรับงาน',         hint: 'ทีมงานตัดต่อ HOOSE' }
] as const;

const H = 3600e3, D = 24 * H;
const t = (s?: string | null) => (s ? +new Date(s) : 0);
const ago = (s?: string | null) => (s ? Date.now() - t(s) : 0);

/** Where the person is inside their stage: the sub-step, shown on the card and the person page. */
export function subStep(u: RU): string {
  switch (u.status) {
    case 'applied': return 'รอตรวจผลงาน';
    case 'interview':
      if (u.interview_done_at) return 'สัมภาษณ์แล้ว';
      if (u.interview_at) return t(u.interview_at) > Date.now() ? 'นัดแล้ว · รอสัมภาษณ์' : 'ถึงเวลานัด · รอผล';
      { const f = u.interview_nudges ? ` · ติดตามแล้ว ${u.interview_nudges}/2` : '';
        if ((u.no_show_count || 0) > 0) return 'ยังไม่ได้นัดใหม่' + f;
        return (u.interview_booked_at ? 'แจ้งว่านัดแล้ว · ไม่พบใน Calendly' : 'รอนัดสัมภาษณ์') + f; }
    case 'trial':
      if (!u.trial_sent_at) return 'ส่งผลงานทดลอง';
      return u.trial_submitted_at ? 'ได้รับงานแล้ว · ผ่าน / ไม่ผ่าน' : 'รอการตอบกลับ';
    case 'offer':
      if (!u.offer_sent_at) return 'รอส่งรายละเอียดงาน';
      return u.offer_answer === 'accepted' ? 'ตอบรับแล้ว · ทีมติดต่อโดยตรง' : u.offer_answer === 'declined' ? 'ปฏิเสธข้อเสนอ' : u.offer_answer === 'talk' ? 'ขอคุยรายละเอียดเพิ่ม' : 'รอผู้สมัครตอบรับ';
    case 'onboarding':
      if (u.docs_verified_at) return 'ยืนยันแล้ว';
      return u.docs_submitted_at ? 'ส่งเอกสารแล้ว · รอตรวจ' : 'รอผู้สมัครส่งเอกสาร';
    case 'approved':
      if (!u.profile_id) return 'รอสร้างบัญชี';
      return u.clickup_joined_at ? 'เข้า ClickUp แล้ว' : 'มีบัญชีแล้ว · รอเพิ่มเข้า ClickUp';
    case 'active': return 'พร้อมรับงาน';
    default: return '';
  }
}

/** Is the next move the team's? (Human action) */
export function teamTurn(u: RU): boolean {
  switch (u.status) {
    case 'applied': return true;
    case 'interview': return !!u.interview_done_at || (!!u.interview_at && t(u.interview_at) < Date.now());
    case 'trial': return !u.trial_sent_at || !!u.trial_submitted_at;
    case 'offer': return !u.offer_sent_at || !!u.offer_answer;
    case 'onboarding': return !!u.docs_submitted_at && !u.docs_verified_at;
    case 'approved': return !!u.profile_id && !u.clickup_joined_at;
    default: return false;
  }
}

/** "กันหลวม": only what is waiting on the TEAM too long (the bot already nudges the applicant for their own steps). */
export function alerts(u: RU): { level: 'red' | 'amber'; text: string }[] {
  const out: { level: 'red' | 'amber'; text: string }[] = [];
  const since = u.status === 'applied' ? u.applied_at || u.status_changed_at : u.status_changed_at;
  const late = (text: string) => out.push({ level: 'red', text });
  if (u.needs_attention && (u.attention_note || '').startsWith('รอแอดมินตอบ')) late('รอแอดมินตอบ');
  switch (u.status) {
    case 'applied': if (ago(since) > 2 * D) late('รอตรวจผลงานเกิน 2 วัน'); break;
    case 'interview':
      if (u.interview_at && !u.interview_done_at && Date.now() - t(u.interview_at) > 2 * H) late('สัมภาษณ์แล้ว ยังไม่บันทึกผล');
      // Both follow-ups sent and still no booking 2 days later: the team decides (call them, or move to Lead เสีย).
      if (!u.interview_at && (u.interview_nudges || 0) >= 2 && ago(u.interview_nudged_at) > 2 * D) late('ติดตาม 2 ครั้งแล้ว ยังไม่นัด');
      break;
    case 'trial':
      if (!u.trial_sent_at && ago(since) > D) late('ยังไม่ส่งโจทย์ทดลอง');
      if (u.trial_submitted_at && ago(u.trial_submitted_at) > 2 * D) late('รอตรวจงานทดลองเกิน 2 วัน');
      break;
    case 'offer':
      if (!u.offer_sent_at && ago(since) > D) late('ยังไม่ส่งรายละเอียดงาน');
      if (u.offer_answer === 'talk') late('ผู้สมัครขอคุยรายละเอียดเพิ่ม');
      if (u.offer_answer === 'declined') late('ผู้สมัครปฏิเสธข้อเสนอ');
      break;
    case 'onboarding': if (u.docs_submitted_at && !u.docs_verified_at && ago(u.docs_submitted_at) > 3 * D) late('ตรวจเอกสารเกิน 3 วัน'); break;
    case 'approved': if (u.profile_id && !u.clickup_joined_at && ago(since) > D) late('ยังไม่เพิ่มเข้า ClickUp'); break;
  }
  return out;
}

/** Interview list order: booked times first (soonest first), then not booked yet (oldest first). */
export function interviewOrder(a: RU, b: RU) {
  const ta = t(a.interview_at), tb = t(b.interview_at);
  if (ta && tb) return ta - tb;
  if (ta) return -1;
  if (tb) return 1;
  const na = (a.no_show_count || 0) > 0 ? 0 : 1, nb = (b.no_show_count || 0) > 0 ? 0 : 1;
  if (na !== nb) return na - nb;
  return t(a.status_changed_at) - t(b.status_changed_at);
}

export const thTime = (s?: string | null) => s ? new Date(s).toLocaleString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }) : '';
