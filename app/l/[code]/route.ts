import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { DOCS_BUCKET } from '@/lib/line-docs';

// Short link to an Official Letter PDF: /l/<code> serves the PDF itself (inline, opens in the browser / LINE viewer).
// No redirect to a signed Storage link, so there is nothing that can expire or be cached stale.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const plain = (msg: string, status: number) => new NextResponse(msg, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function GET(_: Request, { params }: { params: { code: string } }) {
  const code = (params.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const db = sbAdmin();
  const { data: l } = await db.from('offer_letters').select('pdf_path, opened_at').eq('code', code).maybeSingle();
  if (!l?.pdf_path) return plain('ไม่พบเอกสาร', 404);
  const { data: file, error } = await db.storage.from(DOCS_BUCKET).download(l.pdf_path);
  if (error || !file) { console.error('letter download', code, error?.message); return plain('เปิดเอกสารไม่ได้ ลองใหม่อีกครั้ง', 500); }
  if (!l.opened_at) await db.from('offer_letters').update({ opened_at: new Date().toISOString() }).eq('code', code);
  const name = `HOOSE-Offer-Letter-${code}.pdf`;
  return new NextResponse(await file.arrayBuffer(), { status: 200, headers: {
    'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}"`, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex'
  } });
}
