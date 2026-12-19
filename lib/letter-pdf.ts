import type { SupabaseClient } from '@supabase/supabase-js';
import { getSetting } from './settings';
import { DOCS_BUCKET } from './line-docs';
import { SITE } from './line-cards';
import { DEFAULT_LETTER, LETTER_KEY, fillLetter } from './offer-letter';

// Official offer letter as a real PDF: filled from the template, rendered by headless Chromium (Thai shaping is exact),
// stored in the private bucket, one row per letter in offer_letters, opened through a short link /l/<code>.

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('');

function html(body: string, no: string, dateTh: string) {
  return `<!doctype html><html lang="th"><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=block" rel="stylesheet">
<style>
@page { size: A4; margin: 22mm 22mm 20mm }
body { font-family: 'Sarabun', sans-serif; color: #0E0E1A; font-size: 15.5px; line-height: 1.85; margin: 0 }
header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #0D00FF; padding-bottom: 14px; margin-bottom: 26px }
header img { height: 44px }
.meta { text-align: right; font-size: 13px; line-height: 1.6 }
.body { white-space: pre-wrap }
footer { position: fixed; bottom: 0; left: 0; right: 0; font-size: 11px; color: #8A8AA3; text-align: center }
</style></head><body>
<header><img src="${SITE}/hoose-logo.png" alt="HOOSE"><div class="meta"><b>HOOSE Official</b><br>เลขที่ ${esc(no)}<br>วันที่ ${esc(dateTh)}</div></header>
<div class="body">${esc(body)}</div>
<footer>HOOSE Official · ตอบข้อเสนอ โดยพิมพ์ “ตกลง” หรือ “ปฏิเสธ” ในแชท LINE Hoose.team</footer>
</body></html>`;
}

export async function renderPdf(page: string): Promise<Buffer> {
  const chromium = (await import('@sparticuz/chromium')).default;
  const puppeteer = (await import('puppeteer-core')).default;
  const browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });
  try {
    const tab = await browser.newPage();
    await tab.setContent(page, { waitUntil: 'load', timeout: 20000 });
    await tab.evaluate('document.fonts.ready');
    return Buffer.from(await tab.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true }));
  } finally { await browser.close(); }
}

/** Fill, render, store and record one letter. Returns the short link. */
export async function createLetter(db: SupabaseClient, lineUserId: string, o: { test?: boolean; preview?: boolean } = {}) {
  const { data: u } = await db.from('line_users').select('line_user_id, full_name, display_name, editor_type, rate, offer_scope').eq('line_user_id', lineUserId).single();
  if (!u) throw new Error('ไม่พบผู้สมัคร');
  const now = new Date();
  let code = newCode();
  for (let i = 0; i < 3; i++) { const { data } = await db.from('offer_letters').select('code').eq('code', code).maybeSingle(); if (!data) break; code = newCode(); }
  const ymd = new Date(+now + 7 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
  const no = `HOOSE-OL-${ymd}-${code}`;
  const data = {
    name: u.full_name || u.display_name || '', editor_type: u.editor_type || 'general',
    rate: u.rate || (o.test && !o.preview ? 500 : null),
    scope: u.offer_scope || (o.test && !o.preview ? 'ตัดคลิปสั้น 15–60 วินาที สัปดาห์ละ 4 คลิป ส่งงานภายใน 48 ชั่วโมงหลังได้รับฟุตเทจ แก้ไขได้ 2 ครั้ง' : ''),
    sent_at: now.toISOString(), id: code
  };
  const body = fillLetter((await getSetting(db, LETTER_KEY)) || DEFAULT_LETTER, data).replace(/HOOSE-OL-\d{8}-\w{4}/g, no);
  const dateTh = now.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' });
  const pdf = await renderPdf(html(body, no, dateTh));
  const path = `letters/HOOSE-Offer-Letter-${code}.pdf`;
  const { error: up } = await db.storage.from(DOCS_BUCKET).upload(path, pdf, { contentType: 'application/pdf', upsert: true });
  if (up) throw new Error('เก็บไฟล์ไม่สำเร็จ: ' + up.message);
  const { error } = await db.from('offer_letters').insert({ code, line_user_id: lineUserId, name: data.name, editor_type: data.editor_type, rate: data.rate, scope: data.scope, body, pdf_path: path, test: !!o.test });
  if (error) throw new Error(error.message);
  return { code, no, url: `${SITE}/l/${code}` };
}

/** The LINE message that carries the letter (no rate here — the rate is only in the PDF). */
/** Days an Official Letter link stays open for the applicant after it is sent (admins can always open it in Super Dashboard › ไฟล์). */
export const LETTER_DAYS = 7;

export function offerMessage(name: string, letterUrl: string, extraPdf = '') {
  return [
    `เรียน คุณ${name}`,
    'HOOSE ขอแสดงความยินดีที่ท่านผ่านการคัดเลือก และขอส่งหนังสือแจ้งผลการคัดเลือกพร้อมข้อเสนอการร่วมงาน ตำแหน่งนักตัดต่อฟรีแลนซ์ มาให้ท่านพิจารณาค่ะ 🎉',
    `📄 หนังสือแจ้งผลการคัดเลือกและข้อเสนอการร่วมงาน (PDF · เปิดได้ ${LETTER_DAYS} วัน)\n${letterUrl}`,
    extraPdf ? `📎 รายละเอียดงานเพิ่มเติม (PDF)\n${extraPdf}` : '',
    'เมื่ออ่านรายละเอียดเรียบร้อยแล้ว กรุณาตอบกลับในแชทนี้ว่า "ตกลง" หรือ "ปฏิเสธ" ค่ะ\nขอบคุณค่ะ · ทีมงาน HOOSE'
  ].filter(Boolean).join('\n\n');
}
export const OFFER_QUICK = { items: [
  { type: 'action', action: { type: 'message', label: 'ตกลง', text: 'ตกลง' } },
  { type: 'action', action: { type: 'message', label: 'ปฏิเสธ', text: 'ปฏิเสธ' } }] };
