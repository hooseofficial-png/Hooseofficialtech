import type { SupabaseClient } from '@supabase/supabase-js';

// Read-only project data for the LINE assistant (production crew / PM with a linked HOOSE account).
// Access = projects the person is a member of (project_members via their app account) or was confirmed for
// through an Open Call. Crew names and phone numbers of the same project (like a call sheet); never budgets or rates.

export type FileLink = { name: string; url: string; category: string };

/** Project ids this person may read in full. */
export async function myProjectIds(db: SupabaseClient, lineUserId: string, profileId: string | null): Promise<string[]> {
  const ids = new Set<string>();
  if (profileId) {
    const { data } = await db.from('project_members').select('project_id').eq('user_id', profileId);
    for (const m of data || []) ids.add(m.project_id);
  }
  const { data: acc } = await db.from('open_call_responses').select('position_id').eq('line_user_id', lineUserId).eq('answer', 'accept').not('selected_at', 'is', null);
  if (acc?.length) {
    const { data: pos } = await db.from('crew_positions').select('project_id').in('id', acc.map(a => a.position_id));
    for (const p of pos || []) ids.add(p.project_id);
  }
  return Array.from(ids);
}

const norm = (x: string) => (x || '').toLowerCase().replace(/[\s\-_.]/g, '');

/** The project the person means ("Declaire", part of a name or brand). One project → that one. */
async function pick(db: SupabaseClient, ids: string[], name: string) {
  if (!ids.length) return { error: 'ยังไม่ได้อยู่ในโปรเจกต์ไหน' } as const;
  const { data } = await db.from('projects').select('id, name, brand').in('id', ids);
  const list = data || [];
  if (!name.trim()) return list.length === 1 ? { id: list[0].id } : { choose: list.map(p => p.name) };
  const n = norm(name);
  const hits = list.filter(p => norm(p.name).includes(n) || n.includes(norm(p.name)) || (p.brand && norm(p.brand).includes(n)));
  if (hits.length === 1) return { id: hits[0].id };
  return hits.length ? { choose: hits.map(p => p.name) } : { error: 'ไม่พบโปรเจกต์ชื่อนี้ในโปรเจกต์ของเขา', projects: list.map(p => p.name) };
}

/** Everything about one project for the chat: details, schedule, crew (position + name), document list. */
export async function projectDetails(db: SupabaseClient, lineUserId: string, profileId: string | null, name: string) {
  const ids = await myProjectIds(db, lineUserId, profileId);
  const p = await pick(db, ids, name);
  if (!('id' in p)) return p;
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const [{ data: proj }, { data: ev }, { data: crew }, { data: cats }, { data: files }, { data: mem }] = await Promise.all([
    db.from('projects').select('name, brand, type, start_date, end_date, locations, call_time, synopsis, pm_name, pm_phone, party_code').eq('id', p.id).single(),
    db.from('events').select('type, date, time, title').eq('project_id', p.id).gte('date', today).order('date').limit(15),
    db.from('crew_positions').select('dept, position, status, name, phone').eq('project_id', p.id).order('sort'),
    db.from('doc_categories').select('id, title').eq('project_id', p.id).order('sort'),
    db.from('doc_files').select('name, category_id').eq('project_id', p.id).order('created_at'),
    db.from('project_members').select('position, role, profiles(full_name)').eq('project_id', p.id)
  ]);
  const cat = new Map((cats || []).map(c => [c.id, c.title]));
  const myPos = profileId ? (await db.from('project_members').select('position, role').eq('project_id', p.id).eq('user_id', profileId).maybeSingle()).data : null;
  return {
    project: proj,
    my_position: myPos?.position || null,
    schedule: (ev || []).map(e => ({ ...e, type: e.type === 'shoot' ? 'ถ่ายทำ' : e.type === 'brief' ? 'บรีฟ' : 'ประชุม' })),
    crew_positions: (crew || []).map(c => ({ dept: c.dept, position: c.position, status: c.status === 'open' ? 'ยังว่าง' : 'มีคนแล้ว', name: c.name || null, phone: c.phone || null })),
    members: (mem || []).map(m => ({ name: (m.profiles as unknown as { full_name: string } | null)?.full_name || '', position: m.position || '' })).filter(m => m.name),
    documents: (files || []).map(f => ({ name: f.name, folder: cat.get(f.category_id) || '' }))
  };
}

/** Files of a project matching the request (name or folder), as links valid for 7 days. Max 5. */
export async function projectFiles(db: SupabaseClient, lineUserId: string, profileId: string | null, name: string, query: string) {
  const ids = await myProjectIds(db, lineUserId, profileId);
  const p = await pick(db, ids, name);
  if (!('id' in p)) return { result: p, files: [] as FileLink[] };
  const [{ data: cats }, { data: files }] = await Promise.all([
    db.from('doc_categories').select('id, title').eq('project_id', p.id),
    db.from('doc_files').select('name, category_id, storage_path, url').eq('project_id', p.id).order('created_at', { ascending: false })
  ]);
  const cat = new Map((cats || []).map(c => [c.id, c.title]));
  const words = (query || '').toLowerCase().split(/[\s,]+/).filter(w => w.length >= 2);
  const score = (f: { name: string; category_id: string }) => {
    const hay = (f.name + ' ' + (cat.get(f.category_id) || '')).toLowerCase();
    return words.length ? words.filter(w => hay.includes(w)).length : 1;
  };
  const ranked = (files || []).map(f => ({ f, s: score(f) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 5);
  const out: FileLink[] = [];
  for (const { f } of ranked) {
    let url = f.url || '';
    if (f.storage_path) {
      const { data } = await db.storage.from('project-files').createSignedUrl(f.storage_path, 7 * 86400);
      url = data?.signedUrl || '';
    }
    if (/^https:\/\//.test(url) && url.length < 1000) out.push({ name: f.name, url, category: cat.get(f.category_id) || '' });
  }
  return {
    result: out.length ? { found: out.map(x => ({ name: x.name, folder: x.category })), note: 'ไฟล์จะแนบเป็นปุ่มเปิดไฟล์ใต้ข้อความ ลิงก์ใช้ได้ 7 วัน' }
      : { found: [], all_documents: (files || []).map(f => f.name).slice(0, 20) },
    files: out
  };
}
