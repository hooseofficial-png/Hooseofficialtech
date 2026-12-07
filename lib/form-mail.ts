// The e-mail sent to someone who answered the Google Form but has no LINE chat yet (auto follow-ups + the "Follow up" button).
import type { FormRow } from '@/lib/gform';

export const OA_ADD = 'https://line.me/R/ti/p/%40328flcle';
const escHtml = (x: string) => x.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const dig = (x: string) => { const d = (x || '').replace(/\D/g, '').replace(/^66/, '0'); return /^0\d{8,9}$/.test(d) ? d : ''; };

export function formFollowupMail(r: FormRow, first: boolean) {
  const name = r.name ? 'คุณ' + r.name : 'คุณ';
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
  return { subject, html, text: lines.join('\n\n') };
}
