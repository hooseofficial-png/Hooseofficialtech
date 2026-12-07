import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { DOCS_BUCKET } from '@/lib/line-docs';
import { logEvent } from '@/lib/recruit-server';

// Admin · upload the Workscope PDF for stage 4 "ตกลงรายละเอียดงาน" (private bucket; LINE gets a 60-day signed link).
export const runtime = 'nodejs';

export async function POST(req: Request, { params }: { params: { id: string } }) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'เลือกไฟล์ PDF ก่อน' }, { status: 400 });
  if (file.type !== 'application/pdf') return NextResponse.json({ error: 'รองรับเฉพาะไฟล์ PDF' }, { status: 400 });
  if (file.size > 4 * 1024 * 1024) return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 4 MB' }, { status: 400 });
  const db = sbAdmin();
  const { data: u } = await db.from('line_users').select('offer_scope_path').eq('line_user_id', params.id).maybeSingle();
  if (!u) return NextResponse.json({ error: 'not found' }, { status: 404 });
  const path = `scope/${params.id}-${Date.now()}.pdf`;
  const { error: up } = await db.storage.from(DOCS_BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: 'application/pdf' });
  if (up) return NextResponse.json({ error: up.message }, { status: 500 });
  if (u.offer_scope_path) await db.storage.from(DOCS_BUCKET).remove([u.offer_scope_path]);
  await db.from('line_users').update({ offer_scope_path: path }).eq('line_user_id', params.id);
  await logEvent(db, params.id, 'อัปโหลด Workscope (PDF)', file.name.slice(0, 120), 'แอดมิน');
  return NextResponse.json({ ok: true, name: file.name });
}
