import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';

// Admin · Crew directory: everyone who works on productions, merged in the DB view `crew_directory`
// (web accounts + their positions in projects, names typed into crew lists, LINE OA sign-ups).
export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const { data, error } = await sbAdmin().from('crew_directory').select('*').order('projects', { ascending: false }).order('created_at', { ascending: false }).limit(2000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ people: data || [] });
}
