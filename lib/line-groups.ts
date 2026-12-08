import type { SupabaseClient } from '@supabase/supabase-js';
import { editingTasks } from './clickup';
import { projectsOf } from './editing';
import { push, text } from './line';

// LINE groups: the bot only POSTS a daily work summary (09:00 Bangkok) — it never answers chat in groups.
//  kind 'editing'    → ClickUp editing projects (new, due in 3 days, overdue, finished yesterday)
//  kind 'production' → production projects (shoots in the next 7 days, open crew positions)
//  kind 'both'       → both summaries

const DAY = 864e5;
export const GROUP_HELLO = 'สวัสดีพี่ๆ ทุกท่านค่ะ 🙏 น้องฮูสจาก HOOSE เข้ากลุ่มเรียบร้อยแล้ว มีอะไรให้น้องฮูสช่วยไหมคะ 💙';
const d = (ms: number) => new Date(ms).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });

export async function editingSummary(now = Date.now()): Promise<string> {
  const all = projectsOf(await editingTasks(), now, true);
  const live = all.filter(p => !p.done);
  const who = (p: { assignees: { username: string }[] }) => p.assignees.length ? p.assignees.map(a => a.username.split(' ')[0]).join(', ') : 'ยังไม่มีคนรับ';
  const fresh = live.filter(p => now - p.date_created < DAY);
  const soon = live.filter(p => p.due && p.due >= now && p.due - now <= 3 * DAY).sort((a, b) => a.due! - b.due!);
  const late = live.filter(p => p.due && p.due < now).sort((a, b) => a.due! - b.due!);
  const done = all.filter(p => p.done && p.date_done && now - p.date_done < DAY);
  const block = (title: string, xs: typeof live, line: (p: typeof live[number]) => string) => xs.length ? [title, ...xs.slice(0, 10).map(line), xs.length > 10 ? `  …และอีก ${xs.length - 10} งาน` : ''].filter(Boolean) : [];
  const lines = [
    `📋 สรุปงานตัดต่อ HOOSE · ${d(now)}`,
    `กำลังทำ ${live.length} งาน`,
    ...block(`\n🆕 งานใหม่ (${fresh.length})`, fresh, p => `• ${p.name} · ${who(p)}`),
    ...block(`\n⏰ ใกล้ส่งใน 3 วัน (${soon.length})`, soon, p => `• ${p.name} · ส่ง ${d(p.due!)} · ${who(p)}`),
    ...block(`\n🔴 เลยกำหนด (${late.length})`, late, p => `• ${p.name} · ครบ ${d(p.due!)} · ${who(p)}`),
    ...block(`\n✅ ส่งแล้วเมื่อวาน (${done.length})`, done, p => `• ${p.name}`)
  ];
  if (!fresh.length && !soon.length && !late.length && !done.length) lines.push('ไม่มีงานใกล้ส่งหรือเลยกำหนดวันนี้ 👍');
  return lines.join('\n');
}

export async function productionSummary(db: SupabaseClient, now = Date.now()): Promise<string> {
  const bkk = (ms: number) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);
  const today = bkk(now), week = bkk(now + 7 * DAY);
  const { data: projects } = await db.from('projects').select('id, name, brand, start_date, end_date, call_time, locations')
    .lte('start_date', week).gte('end_date', today).order('start_date');
  const ids = (projects || []).map(p => p.id);
  const { data: open } = ids.length ? await db.from('crew_positions').select('project_id, position').in('project_id', ids).eq('status', 'open')
    : { data: [] as { project_id: string; position: string }[] };
  const lines = [`🎬 สรุปงานโปรดักชัน HOOSE · ${d(now)}`];
  if (!projects?.length) lines.push('ไม่มีกองถ่ายใน 7 วันข้างหน้า');
  for (const p of projects || []) {
    const pos = (open || []).filter(o => o.project_id === p.id).map(o => o.position);
    lines.push(`\n• ${p.name}${p.brand ? ' (' + p.brand + ')' : ''}`,
      `  ถ่าย ${p.start_date === p.end_date || !p.end_date ? p.start_date : p.start_date + ' – ' + p.end_date}${p.call_time ? ' · คอล ' + String(p.call_time).slice(0, 5) : ''}${p.locations?.[0] ? ' · ' + p.locations[0] : ''}`,
      pos.length ? `  ตำแหน่งที่ยังว่าง: ${pos.join(', ')}` : '  ทีมครบแล้ว');
  }
  return lines.join('\n');
}

/** Send the summaries to every configured group (once a day). Returns how many groups got one. */
export async function sendGroupSummaries(db: SupabaseClient, onlyGroup?: string) {
  let q = db.from('line_groups').select('group_id, kind').eq('active', true).neq('kind', '');
  if (onlyGroup) q = q.eq('group_id', onlyGroup);
  const { data: groups } = await q;
  if (!groups?.length) return { sent: 0, errors: [] as string[] };
  const needEdit = groups.some(g => g.kind === 'editing' || g.kind === 'both');
  const needProd = groups.some(g => g.kind === 'production' || g.kind === 'both');
  const errors: string[] = [];
  const [ed, pr] = await Promise.all([
    needEdit ? editingSummary().catch(e => { errors.push('ClickUp: ' + (e as Error).message); return ''; }) : Promise.resolve(''),
    needProd ? productionSummary(db).catch(e => { errors.push('projects: ' + (e as Error).message); return ''; }) : Promise.resolve('')
  ]);
  let sent = 0;
  for (const g of groups) {
    const msgs = [g.kind !== 'production' ? ed : '', g.kind !== 'editing' ? pr : ''].filter(Boolean).map(t => text(t));
    if (!msgs.length) continue;
    try { await push(g.group_id, msgs); sent++; await db.from('line_groups').update({ last_summary_at: new Date().toISOString() }).eq('group_id', g.group_id); }
    catch (e) { errors.push(g.group_id.slice(0, 8) + ': ' + (e as Error).message.slice(0, 120)); }
  }
  return { sent, errors };
}
