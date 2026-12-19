import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { DOCS_BUCKET } from '@/lib/line-docs';

// Admin · open or download one stored file: ?path=<path in the documents bucket>[&dl=1]. Never expires for admins.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TYPES: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', zip: 'application/zip', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };

export async function GET(req: Request) {
  if (!(await requireAdmin())) return new NextResponse('forbidden', { status: 403 });
  const u = new URL(req.url);
  const path = (u.searchParams.get('path') || '').replace(/^\/+/, '');
  if (!path || path.includes('..')) return new NextResponse('bad path', { status: 400 });
  const { data, error } = await sbAdmin().storage.from(DOCS_BUCKET).download(path);
  if (error || !data) return new NextResponse('ไม่พบไฟล์', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const name = path.split('/').pop() || 'file';
  const ext = name.split('.').pop()?.toLowerCase() || '';
  return new NextResponse(await data.arrayBuffer(), { headers: {
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Content-Disposition': `${u.searchParams.get('dl') ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}`,
    'Cache-Control': 'private, no-store'
  } });
}
