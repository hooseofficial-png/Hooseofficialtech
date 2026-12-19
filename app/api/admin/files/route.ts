import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { DOCS_BUCKET } from '@/lib/line-docs';
import { LETTER_DAYS } from '@/lib/letter-pdf';
import { listAll } from '@/lib/storage-files';

// Admin · Files: every Official Letter (with who / when / opened / answer) and every other file in the documents bucket.
export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const db = sbAdmin();
  const [{ data: letters }, files, { data: docs }] = await Promise.all([
    db.from('offer_letters').select('code, line_user_id, name, editor_type, rate, pdf_path, test, sent_at, opened_at, answer, answered_at').order('sent_at', { ascending: false }).limit(1000),
    listAll(db, DOCS_BUCKET),
    db.from('line_documents').select('name, path, active')
  ]);
  // Root-level files are the documents to sign; show their names from line_documents.
  const docNames = Object.fromEntries((docs || []).map(d => [d.path, d.name + (d.active ? '' : ' (ปิดใช้งาน)')]));
  return NextResponse.json({ letters: letters || [], files, docNames, letterDays: LETTER_DAYS });
}
