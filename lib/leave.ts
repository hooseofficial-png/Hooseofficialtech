import type { SupabaseClient } from '@supabase/supabase-js';
import { editingTasks, removeAssignees, stage } from './clickup';
import { clickupIdFor, projectsOf } from './editing';
import { announceProject } from './editing-engine';
import { multicast, type LineMessage } from './line';
import { openCallCard } from './line-cards';
import { positionMatch } from './opencall';
import { logEvent } from './recruit-server';

// Sick / leave: a team member says they're sick or on leave → the bot lists every job of theirs due within 14 days
// (ClickUp editing clips, editing projects they claimed on LINE, confirmed crew positions), they confirm, and each job
// is released at once and re-announced on LINE to everyone else (never to them).

const DAY = 864e5;
export const LEAVE_RE = /ป่วย|ไม่สบาย|ลาป่วย|ลากิจ|ขอลา|ลางาน|ขอหยุด|แอดมิท|เข้าโรงพยาบาล|ติดธุระด่วน/;

export type LeaveItem =
  | { kind: 'clickup'; id: string; root: string; name: string; due: number | null }
  | { kind: 'call'; id: string; task: string; name: string; due: string | null }
  | { kind: 'crew'; id: string; project_id: string; name: string; due: string | null };

export async function leaveItems(db: SupabaseClient, lineUserId: string, now = Date.now()): Promise<LeaveItem[]> {
  const until = now + 14 * DAY;
  const out: LeaveItem[] = [];
  const cu = await clickupIdFor(db, lineUserId).catch(() => null);
  if (cu) {
    const tasks = await editingTasks();
    const names = new Map(tasks.map(t => [t.id, t.name]));
    for (const t of tasks) {
      if (stage(t) === 'done' || !t.assignees.some(a => a.id === cu)) continue;
      if (!t.due_date || t.due_date > until) continue;
      const root = t.parent || t.id;
      out.push({ kind: 'clickup', id: t.id, root, name: t.parent ? `${names.get(t.parent) || ''} · ${t.name}` : t.name, due: t.due_date });
    }
  }
  const { data: calls } = await db.from('editing_calls').select('id, clickup_task_id, task_name, due_date').eq('assigned_line_user_id', lineUserId).eq('status', 'assigned');
  for (const c of calls || []) {
    if (c.due_date && +new Date(c.due_date) > until) continue;
    if (out.some(x => x.kind === 'clickup' && x.root === c.clickup_task_id)) continue;
    out.push({ kind: 'call', id: c.id, task: c.clickup_task_id, name: c.task_name, due: c.due_date });
  }
  const { data: picked } = await db.from('open_call_responses').select('position_id, crew_positions(id, position, project_id, projects(name, start_date, end_date))')
    .eq('line_user_id', lineUserId).eq('answer', 'accept').not('selected_at', 'is', null);
  const day = (ms: number) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);
  for (const r of (picked || []) as unknown as { crew_positions: { id: string; position: string; project_id: string; projects: { name: string; start_date: string | null; end_date: string | null } | null } | null }[]) {
    const p = r.crew_positions; const pr = p?.projects;
    if (!p || !pr?.start_date) continue;
    if (pr.start_date > day(until) || (pr.end_date || pr.start_date) < day(now)) continue;
    out.push({ kind: 'crew', id: p.id, project_id: p.project_id, name: `${pr.name} · ${p.position}`, due: pr.start_date });
  }
  return out;
}

export function leaveLine(x: LeaveItem) {
  const due = x.kind === 'clickup' ? (x.due ? new Date(x.due) : null) : x.due ? new Date(x.due) : null;
  const when = due ? due.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' }) : 'ไม่มีกำหนด';
  return `• ${x.name} (${x.kind === 'crew' ? 'ถ่าย' : 'ส่ง'} ${when})`;
}

/** Release every job and re-announce them. Returns what happened (for the reply and the admin note). */
export async function releaseLeave(db: SupabaseClient, lineUserId: string, items: LeaveItem[]) {
  const done: string[] = []; const errors: string[] = [];
  const cu = await clickupIdFor(db, lineUserId).catch(() => null);
  const roots = new Set<string>();
  for (const x of items) {
    try {
      if (x.kind === 'clickup' && cu) { await removeAssignees(x.id, [cu]); roots.add(x.root); done.push(x.name); }
      if (x.kind === 'call') { await db.from('editing_calls').update({ status: 'cancelled' }).eq('id', x.id); roots.add(x.task); done.push(x.name); }
      if (x.kind === 'crew') {
        await db.from('crew_positions').update({ status: 'open', name: '', phone: '' }).eq('id', x.id);
        await db.from('open_call_responses').update({ answer: 'decline', selected_at: null }).eq('position_id', x.id).eq('line_user_id', lineUserId);
        done.push(x.name);
      }
    } catch (e) { errors.push(`${x.name}: ${(e as Error).message.slice(0, 120)}`); }
  }
  // Re-announce editing projects to the other editors.
  if (roots.size) {
    try {
      const projects = projectsOf(await editingTasks(), Date.now(), true).filter(p => roots.has(p.id));
      for (const p of projects) {
        const r = await announceProject(db, p, { reason: 'reassign', exclude: [lineUserId] });
        if ('error' in r && r.error) errors.push(`ประกาศ ${p.name}: ${r.error}`);
      }
    } catch (e) { errors.push('ประกาศงานตัด: ' + (e as Error).message.slice(0, 120)); }
  }
  // Re-announce crew positions as an Open Call to matching team members (not the person on leave).
  const crew = items.filter((x): x is Extract<LeaveItem, { kind: 'crew' }> => x.kind === 'crew');
  if (crew.length) {
    const { data: people } = await db.from('line_users').select('line_user_id, position').in('status', ['approved', 'active']).eq('following', true).neq('line_user_id', lineUserId);
    for (const pid of new Set(crew.map(c => c.project_id))) {
      try {
        const ids = crew.filter(c => c.project_id === pid).map(c => c.id);
        const { data: proj } = await db.from('projects').select('name, brand, type, start_date, end_date, locations, call_time').eq('id', pid).single();
        const { data: ann } = await db.from('announcements').insert({ project_id: pid, position_ids: ids, message: 'ประกาศใหม่ (ทีมงานเดิมแจ้งลา)', created_by: null }).select('id').single();
        const { data: positions } = await db.from('crew_positions').select('id, position, scope, days, status').in('id', ids);
        let sent = 0;
        for (const p of positions || []) {
          const to = (people || []).filter(c => positionMatch(p.position, c.position)).map(c => c.line_user_id);
          if (!to.length || !ann) continue;
          await multicast(to, [openCallCard(proj as Parameters<typeof openCallCard>[0], p, ann.id) as LineMessage]); sent += to.length;
        }
        if (ann) await db.from('announcements').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', ann.id);
        if (!sent) errors.push('ไม่มีทีมงานตำแหน่งตรงให้ประกาศ: ' + (proj?.name || ''));
      } catch (e) { errors.push('Open Call: ' + (e as Error).message.slice(0, 120)); }
    }
  }
  await logEvent(db, lineUserId, 'แจ้งป่วย/ลา · ปล่อยงาน', done.join(' / ').slice(0, 900), 'ผู้ใช้', 'candidate');
  return { done, errors };
}
