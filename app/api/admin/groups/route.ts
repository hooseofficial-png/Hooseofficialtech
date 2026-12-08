import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { getSetting } from '@/lib/settings';
import { GROUP_HELLO, sendGroupSummaries } from '@/lib/line-groups';
import { push, text } from '@/lib/line';

// Admin · LINE groups the bot joined: choose what each one gets (editing / production / both / off) and send a test summary.
export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const { data } = await sbAdmin().from('line_groups').select('group_id, name, kind, active, joined_at, last_summary_at').order('joined_at', { ascending: false });
  return NextResponse.json({ groups: data || [] });
}

export async function PATCH(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const b = await req.json().catch(() => ({})) as { group_id?: string; kind?: string };
  if (!b.group_id || !['', 'editing', 'production', 'both'].includes(b.kind ?? 'x')) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  await sbAdmin().from('line_groups').update({ kind: b.kind }).eq('group_id', b.group_id);
  return NextResponse.json({ ok: true });
}

export async function POST(req: Request) {
  const cron = req.headers.get('x-cron-key'); const key = cron ? await getSetting(sbAdmin(), 'cron_key') : '';
  if (!(cron && key && cron === key) && !(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const b = await req.json().catch(() => ({})) as { group_id?: string; hello?: boolean };
  if (b.hello && b.group_id) { await push(b.group_id, [text(GROUP_HELLO)]); return NextResponse.json({ ok: true, sent: 1 }); }
  return NextResponse.json(await sendGroupSummaries(sbAdmin(), b.group_id));
}
