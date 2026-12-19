import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { DOCS_BUCKET } from '@/lib/line-docs';
import { LETTER_DAYS } from '@/lib/letter-pdf';

// Short link to an Official Letter PDF: /l/<code> serves the PDF itself (inline, opens in the browser / LINE viewer).
// The link opens for LETTER_DAYS days after sending; after that the applicant sees an "expired" page (admins: Super Dashboard › ไฟล์).
// No redirect to a signed Storage link, so there is nothing that can expire or be cached stale.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const plain = (msg: string, status: number) => new NextResponse(msg, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function GET(_: Request, { params }: { params: { code: string } }) {
  const code = (params.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const db = sbAdmin();
  const { data: l } = await db.from('offer_letters').select('pdf_path, opened_at, sent_at').eq('code', code).maybeSingle();
  if (!l?.pdf_path) return plain('ไม่พบเอกสาร', 404);
  if (l.sent_at && Date.now() - +new Date(l.sent_at) > LETTER_DAYS * 864e5) return expired();
  const { data: file, error } = await db.storage.from(DOCS_BUCKET).download(l.pdf_path);
  if (error || !file) { console.error('letter download', code, error?.message); return plain('เปิดเอกสารไม่ได้ ลองใหม่อีกครั้ง', 500); }
  if (!l.opened_at) await db.from('offer_letters').update({ opened_at: new Date().toISOString() }).eq('code', code);
  const name = `HOOSE-Offer-Letter-${code}.pdf`;
  return new NextResponse(await file.arrayBuffer(), { status: 200, headers: {
    'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}"`, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex'
  } });
}

function expired() {
  const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ลิงก์หมดอายุ</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F4F4F8;font-family:system-ui,-apple-system,"Noto Sans Thai",sans-serif;color:#14142B}
.c{background:#fff;border-radius:18px;padding:28px 24px;max-width:360px;margin:16px;text-align:center;box-shadow:0 6px 24px rgba(20,20,43,.08)}h1{font-size:19px;margin:0 0 8px}p{font-size:14px;line-height:1.6;color:#55556B;margin:0}</style></head>
<body><div class="c"><h1>ลิงก์เอกสารนี้หมดอายุแล้ว</h1><p>หนังสือแจ้งผลการคัดเลือกเปิดได้ ${LETTER_DAYS} วันหลังส่ง<br>หากต้องการเอกสารอีกครั้ง ทักทีม HOOSE ในแชท LINE ได้เลยค่ะ</p></div></body></html>`;
  return new NextResponse(html, { status: 410, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
