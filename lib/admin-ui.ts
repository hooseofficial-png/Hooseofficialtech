// Labels shared by the admin pages (client safe).
export const ROLE_TH: Record<string, string> = { editor: 'นักตัดต่อ', crew: 'ทีมโปรดักชัน', manager: 'PM / Producer' };
export const STATUS_TH: Record<string, string> = {
  new: 'ใหม่', applying: 'กำลังสมัคร', applied: 'ส่งใบสมัคร', interview: 'สัมภาษณ์', trial: 'ผลงานทดลอง', offer: 'ตกลงรายละเอียดงาน',
  onboarding: 'เอกสาร + ยืนยันตัวตน', approved: 'เสร็จสิ้น · ยินดีต้อนรับ', rejected: 'ไม่ผ่าน', active: 'ทีมงาน', blocked: 'บล็อก'
};
/** chip class per status: blue = needs action / positive, ink = done, outline = closed. */
export const STATUS_CHIP: Record<string, string> = {
  new: 'chip o', applying: 'chip', applied: 'chip b', interview: 'chip lb', trial: 'chip lb', offer: 'chip lb', onboarding: 'chip lb', approved: 'chip k', rejected: 'chip o', active: 'chip k', blocked: 'chip o'
};
/** Default LINE message per status (editable before sending). It goes out inside a Flex card with the right button. */
export const NOTIFY: Record<string, (name: string, role?: string | null) => string> = {
  interview: n => `คุณ${n} ผ่านการพิจารณาผลงานแล้วค่ะ ทีม HOOSE ขอนัดสัมภาษณ์ พูดคุย 30 นาที`,
  trial: n => `ขอบคุณคุณ${n} ที่สละเวลาสัมภาษณ์กับทีม HOOSE ค่ะ ขั้นต่อไปคือผลงานทดลอง`,
  offer: () => `ทีมงานได้รีวิวผลงานของท่านแล้ว จะติดต่อท่านภายใน 3 วัน เพื่อพูดคุยรายละเอียด โปรดรอรับรายละเอียดค่ะ`,
  offer_send: n => `ขอแสดงความยินดีด้วยค่ะคุณ${n} 🎉 ทีม HOOSE ขอส่งหนังสือแจ้งผลการคัดเลือกและข้อเสนอการร่วมงานให้ท่านพิจารณาค่ะ`,
  onboarding: n => `ขอบคุณคุณ${n} ที่ตกลงรายละเอียดงานค่ะ ขั้นต่อไปคือส่งข้อมูลส่วนตัวและเอกสาร`,
  approved: n => `เอกสารของคุณ${n} ผ่านการอนุมัติเรียบร้อยแล้วค่ะ ขอแสดงความยินดีที่ได้เข้าร่วมทีมตัดต่อของ HOOSE`,
  no_show: n => `ขออภัยค่ะ ทีมงานไม่ได้คุยกับคุณ${n} ตามเวลานัด กรุณาเลือกวันและเวลาใหม่เพื่อสัมภาษณ์งาน หากขาดการติดต่อครั้งนี้ การสมัครงานนักตัดต่อฟรีแลนซ์ในระบบถือเป็นโมฆะ`,
  docs_more: n => `คุณ${n} ทีมตรวจเอกสารแล้ว ยังขาดข้อมูลบางส่วนค่ะ กรุณาตรวจสอบเอกสารและแบบฟอร์มอีกครั้ง เสร็จแล้วพิมพ์ "เสร็จสิ้น"`,
  rejected: n => `ขอบคุณคุณ${n} ที่สนใจร่วมงานกับ HOOSE ค่ะ รอบนี้ยังไม่ตรงกับงานที่เปิดรับ ทีมจะเก็บผลงานไว้และติดต่อกลับเมื่อมีงานที่เหมาะสมค่ะ`,
  active: n => `คุณ${n} เข้า ClickUp Workspace เรียบร้อยแล้ว พร้อมเริ่มรับงานจริงค่ะ 💙 มีงานใหม่เมื่อไหร่ น้องฮูสจะส่งมาในแชทนี้ทันทีค่ะ ✨`
};
export const SURVEY_Q: Record<string, string> = { style: 'สไตล์', per_week: 'ต่อสัปดาห์', work: 'รูปแบบงาน', apps: 'โปรแกรม' };
export const fmt = (s?: string | null) => s ? new Date(s).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '–';
