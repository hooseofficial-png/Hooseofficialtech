// Recruiting journey (server): event log, the team's links for the welcome step, and the Calendly sync.
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSetting } from '@/lib/settings';

/** One line in the person's timeline (Pipeline → person page). Never throws. */
export async function logEvent(db: SupabaseClient, lineUserId: string, label: string, detail = '', actor = 'ระบบ', kind = 'action') {
  try { await db.from('line_events').insert({ line_user_id: lineUserId, kind, label: label.slice(0, 200), detail: detail.slice(0, 1000), actor: actor.slice(0, 120) }); }
  catch { /* the log must never break a step */ }
}

export const LINK_KEYS = {
  tutorial: 'recruit_tutorial_url',   // ClickUp tutorial video
  policy: 'recruit_policy_url',       // working policy
  clickup: 'recruit_clickup_invite',  // ClickUp workspace invite
  call: 'recruit_clickup_call_url'    // book a short ClickUp walkthrough call
} as const;
export type RecruitLinks = Record<keyof typeof LINK_KEYS, string>;

export async function recruitLinks(db: SupabaseClient): Promise<RecruitLinks> {
  const entries = await Promise.all(Object.entries(LINK_KEYS).map(async ([k, key]) => [k, (await getSetting(db, key)) || ''] as const));
  return Object.fromEntries(entries) as RecruitLinks;
}

// ---------- Calendly ----------

/** The token as saved in Vercel (either spelling). */
const calToken = () => process.env.CALENDLY_TOKEN || process.env.Calendly_Token || process.env.CALENDLY_API_TOKEN || '';
export const calendlyConfigured = () => !!calToken();
type CalEvent = { uri: string; start_time: string; status: string; location?: { join_url?: string; location?: string } | null };
type Invitee = { email: string; name: string; status: string };

async function cal<T>(path: string): Promise<T> {
  const r = await fetch(path.startsWith('http') ? path : 'https://api.calendly.com' + path, {
    headers: { Authorization: 'Bearer ' + calToken(), 'Content-Type': 'application/json' }, cache: 'no-store'
  });
  if (!r.ok) throw new Error(`Calendly ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json() as Promise<T>;
}
const nameKey = (x: string) => (x || '').toLowerCase().replace(/^\s*(นางสาว|นาง|นาย|น\.ส\.|คุณ|mr\.?|mrs\.?|ms\.?|miss)\s*/i, '').replace(/[\s.]/g, '');

/**
 * Read booked meetings from Calendly (14 days back → 30 days ahead; past ones only fill an empty time) and attach each to the applicant in the interview
 * stage with the same e-mail (or the same full name). Canceled meetings clear the time. Returns people updated.
 */
export async function syncCalendly(db: SupabaseClient): Promise<{ updated: number; error?: string }> {
  if (!calendlyConfigured()) return { updated: 0, error: 'not configured' };
  try {
    const { data: people } = await db.from('line_users').select('line_user_id, email, full_name, interview_at, interview_event, interview_join_url, interview_booked_at')
      .eq('status', 'interview');
    if (!people?.length) return { updated: 0 };
    const me = await cal<{ resource: { current_organization: string } }>('/users/me');
    const org = encodeURIComponent(me.resource.current_organization);
    const min = new Date(Date.now() - 14 * 864e5).toISOString(), max = new Date(Date.now() + 30 * 864e5).toISOString();
    const list = async (status: string) => (await cal<{ collection: CalEvent[] }>(
      `/scheduled_events?organization=${org}&status=${status}&min_start_time=${min}&max_start_time=${max}&count=100&sort=start_time:asc`)).collection;
    const [active, canceled] = await Promise.all([list('active'), list('canceled')]);
    const canceledUris = new Set(canceled.map(e => e.uri));
    const byEmail = new Map(people.filter(p => p.email).map(p => [p.email.toLowerCase(), p]));
    const byName = new Map<string, typeof people[number] | null>();
    for (const p of people) { const k = nameKey(p.full_name); if (k.length >= 4) byName.set(k, byName.has(k) ? null : p); }
    let updated = 0;
    const seen = new Set<string>();
    for (const ev of active) {
      const inv = (await cal<{ collection: Invitee[] }>(`${ev.uri}/invitees?count=10`)).collection.filter(i => i.status === 'active');
      for (const i of inv) {
        const p = byEmail.get((i.email || '').toLowerCase()) || byName.get(nameKey(i.name)) || null;
        if (!p || seen.has(p.line_user_id)) continue;
        // Upcoming meeting wins; a past one only fills an empty time.
        if (+new Date(ev.start_time) < Date.now() - 3 * 3600e3 && p.interview_at) continue;
        seen.add(p.line_user_id);
        const join = ev.location?.join_url || (/^https?:/.test(ev.location?.location || '') ? ev.location!.location! : '');
        if (p.interview_event === ev.uri && p.interview_at && +new Date(p.interview_at) === +new Date(ev.start_time) && (!join || p.interview_join_url === join)) continue;
        await db.from('line_users').update({ interview_at: ev.start_time, interview_event: ev.uri, interview_join_url: join || null, interview_booked_at: p.interview_booked_at || new Date().toISOString(),
          ...(p.interview_event === ev.uri && +new Date(p.interview_at || 0) === +new Date(ev.start_time) ? {} : { interview_reminded_at: null }) })
          .eq('line_user_id', p.line_user_id);
        await logEvent(db, p.line_user_id, 'นัดสัมภาษณ์ใน Calendly', new Date(ev.start_time).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }), 'Calendly', 'candidate');
        updated++;
      }
    }
    for (const p of people) {
      if (p.interview_event && canceledUris.has(p.interview_event) && !seen.has(p.line_user_id)) {
        await db.from('line_users').update({ interview_at: null, interview_event: null, interview_reminded_at: null, needs_attention: true, attention_note: 'มีปัญหา · ผู้สมัครยกเลิกนัดใน Calendly', attention_at: new Date().toISOString() }).eq('line_user_id', p.line_user_id);
        await logEvent(db, p.line_user_id, 'ยกเลิกนัดใน Calendly', '', 'Calendly', 'candidate');
        updated++;
      }
    }
    return { updated };
  } catch (e) { return { updated: 0, error: (e as Error).message }; }
}
