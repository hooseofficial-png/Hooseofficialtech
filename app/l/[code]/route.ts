import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { DOCS_BUCKET } from '@/lib/line-docs';

// Short link to an Official Letter PDF: /l/<code> → the PDF (signed link, opens in the browser / LINE viewer).
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_: Request, { params }: { params: { code: string } }) {
  const code = (params.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const db = sbAdmin();
  const { data: l } = await db.from('offer_letters').select('pdf_path, opened_at').eq('code', code).maybeSingle();
  if (!l?.pdf_path) return new NextResponse('ไม่พบเอกสาร', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const { data: s } = await db.storage.from(DOCS_BUCKET).createSignedUrl(l.pdf_path, 3600);
  if (!s?.signedUrl) return new NextResponse('เปิดเอกสารไม่ได้ ลองใหม่อีกครั้ง', { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  if (!l.opened_at) await db.from('offer_letters').update({ opened_at: new Date().toISOString() }).eq('code', code);
  return NextResponse.redirect(s.signedUrl, 302);
}
