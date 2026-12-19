import { NextResponse } from 'next/server';
import { zipSync } from 'fflate';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { DOCS_BUCKET } from '@/lib/line-docs';
import { listAll } from '@/lib/storage-files';

// Admin · Backup: zip every file in the documents bucket (+ a CSV index of the letters), keep the zip in the bucket
// under backups/, and return a fresh download link. Earlier backups are not included in a new one.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const db = sbAdmin();
  const files = (await listAll(db, DOCS_BUCKET)).filter(f => !f.path.startsWith('backups/'));
  const entries: Record<string, Uint8Array> = {};
  for (const f of files) {
    const { data } = await db.storage.from(DOCS_BUCKET).download(f.path);
    if (data) entries[f.path] = new Uint8Array(await data.arrayBuffer());
  }
  const { data: letters } = await db.from('offer_letters').select('code, name, editor_type, rate, test, sent_at, opened_at, answer, answered_at, pdf_path').order('sent_at');
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = ['code,name,editor_type,rate,test,sent_at,opened_at,answer,answered_at,pdf_path', ...(letters || []).map(l => [l.code, l.name, l.editor_type, l.rate, l.test, l.sent_at, l.opened_at, l.answer, l.answered_at, l.pdf_path].map(esc).join(','))].join('\n');
  entries['letters-index.csv'] = new TextEncoder().encode('\ufeff' + csv);
  const zip = zipSync(entries, { level: 6 });
  const stamp = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const path = `backups/hoose-files-${stamp}.zip`;
  const up = await db.storage.from(DOCS_BUCKET).upload(path, zip, { contentType: 'application/zip', upsert: true });
  if (up.error) return NextResponse.json({ error: up.error.message }, { status: 500 });
  const { data: s } = await db.storage.from(DOCS_BUCKET).createSignedUrl(path, 3600, { download: true });
  return NextResponse.json({ path, files: files.length, bytes: zip.length, url: s?.signedUrl || '' });
}
