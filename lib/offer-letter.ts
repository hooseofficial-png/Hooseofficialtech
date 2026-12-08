// Official offer letter (stage 4 "ตกลงรายละเอียดงาน"): one editable template, filled per applicant.
// Placeholders: {{ชื่อ}} {{ประเภท}} {{เรท}} {{รูปแบบงาน}} {{วันที่}} {{เลขที่}} {{กำหนดตอบ}}

export const LETTER_KEY = 'offer_letter_template';

export const DEFAULT_LETTER = `เรื่อง  ขอแสดงความยินดีและข้อเสนอการร่วมงาน ตำแหน่งนักตัดต่อฟรีแลนซ์

เรียน  คุณ{{ชื่อ}}

ตามที่ท่านได้เข้าร่วมกระบวนการคัดเลือกนักตัดต่อฟรีแลนซ์ของ HOOSE Official ทั้งการพิจารณาผลงาน การสัมภาษณ์ และผลงานทดลอง ทีมงานขอแสดงความยินดีที่ท่านผ่านการคัดเลือก และยินดีเสนอการร่วมงานกับท่านตามรายละเอียดดังนี้

ตำแหน่ง: นักตัดต่อฟรีแลนซ์ ({{ประเภท}})
อัตราค่าตอบแทน: {{เรท}} บาท ต่อชิ้นงาน
รูปแบบการทำงาน: {{รูปแบบงาน}}
การรับงานและส่งงาน: ผ่านระบบ ClickUp และ LINE Official Account ของ HOOSE
การชำระค่าตอบแทน: ตามรอบที่ทีมงานกำหนด หลังงานผ่านการตรวจรับ

ขอให้ท่านพิจารณาข้อเสนอนี้ และแจ้งตอบรับหรือปฏิเสธภายในวันที่ {{กำหนดตอบ}} โดยพิมพ์ “ตอบรับ” หรือ “ปฏิเสธ” ในแชท LINE Hoose.team เมื่อท่านตอบรับแล้ว ทีมงานจะติดต่อท่านโดยตรงเพื่อดำเนินการเอกสาร ข้อตกลงการทำงาน และแนะนำการใช้งานระบบ

ขอแสดงความนับถือ
ทีมงาน HOOSE Official`;

const TYPE_TH: Record<string, string> = { general: 'ทั่วไป', motion: 'Motion Graphic' };
const th = (d: Date) => d.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' });

export type LetterData = { name: string; editor_type?: string | null; rate?: number | null; scope?: string | null; sent_at?: string | null; id?: string };

export function letterNo(d: LetterData) {
  const sent = d.sent_at ? new Date(d.sent_at) : new Date();
  const ymd = new Date(+sent + 7 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
  return `HOOSE-OL-${ymd}-${(d.id || 'xxxx').slice(-4).toUpperCase()}`;
}

export function fillLetter(tpl: string, d: LetterData) {
  const sent = d.sent_at ? new Date(d.sent_at) : new Date();
  const vals: Record<string, string> = {
    'ชื่อ': d.name || '…',
    'ประเภท': TYPE_TH[d.editor_type || ''] || 'ทั่วไป',
    'เรท': d.rate ? d.rate.toLocaleString('th-TH') : '…',
    'รูปแบบงาน': (d.scope || '').trim() || 'ตามรายละเอียดที่ทีมงานแจ้ง',
    'วันที่': th(sent),
    'เลขที่': letterNo(d),
    'กำหนดตอบ': th(new Date(+sent + 3 * 864e5))
  };
  return (tpl || DEFAULT_LETTER).replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, k) => vals[k] ?? m);
}
