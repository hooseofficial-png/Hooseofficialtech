import { logEvent } from '@/lib/recruit-server';
import { NextResponse } from 'next/server';
import { sbAdmin, sbServer } from '@/lib/supabase/server';
import { push, text, verifyLink } from '@/lib/line';
import { ACCOUNT_DONE_TEXTS, projectStartCard, withQuickMenu } from '@/lib/line-cards';
import { members as clickupMembers } from '@/lib/clickup';

type Team = { label: string; role: 'editor' | 'crew' | 'manager'; clickup?: number };

/** Which HOOSE team this app account belongs to (read only). Null = not found in any team. */
async function teamOf(db: ReturnType<typeof sbAdmin>, uid: string, email: string): Promise<Team | null> {
  const { data: admin } = await db.from('hoose_admins').select('user_id').eq('user_id', uid).maybeSingle();
  if (admin) return { label: 'แอดมิน HOOSE', role: 'manager' };
  const { data: prof } = await db.from('profiles').select('position').eq('id', uid).maybeSingle();
  if (prof?.position) return { label: `โปรดักชัน · ${prof.position}`, role: 'manager' };
  if (email) {
    try {
      const m = (await clickupMembers()).find(x => x.email === email.toLowerCase());
      if (m) return { label: 'ทีมตัดต่อ (ClickUp)', role: 'editor', clickup: m.id };
    } catch (e) { console.error('clickup members', (e as Error).message); }
  }
  const { count } = await db.from('project_members').select('user_id', { count: 'exact', head: true }).eq('user_id', uid);
  if (count) return { label: 'ทีมโปรดักชัน', role: 'crew' };
  return null;
}

// Links the signed-in app account to the LINE person in the signed token (from the "สร้างบัญชีกองถ่าย" button),
// marks them active and sends the welcome-to-the-crew messages on LINE.
export const runtime = 'nodejs';

export async function POST(req: Request) {
  const { t, staff } = await req.json().catch(() => ({})) as { t?: string; staff?: boolean };
  const lineUserId = verifyLink(t || '');
  if (!lineUserId) return NextResponse.json({ error: 'ลิงก์ไม่ถูกต้อง กดปุ่มจากแชท LINE อีกครั้งนะคะ' }, { status: 400 });
  const { data: { user } } = await sbServer().auth.getUser();
  if (!user) return NextResponse.json({ error: 'login' }, { status: 401 });

  const db = sbAdmin();
  const { data: lu } = await db.from('line_users').select('status, role, profile_id, full_name, phone').eq('line_user_id', lineUserId).maybeSingle();
  if (!lu) return NextResponse.json({ error: 'ไม่พบข้อมูลจาก LINE' }, { status: 404 });
  if (staff) return linkStaff(db, lineUserId, lu, user.id, user.email || '');
  if (!['approved', 'active'].includes(lu.status)) return NextResponse.json({ error: 'ยังไม่ถึงขั้นสร้างบัญชี ทำขั้นตอนในแชทให้ครบก่อนนะคะ' }, { status: 403 });
  // The signed link came from this person's own LINE chat, so the account they are signed in with now wins
  // (lets them switch to the right account if they first linked another one).
  const first = lu.profile_id !== user.id;
  const now = new Date().toISOString();
  // Editors in the welcome step keep 'approved' until the team adds them to the ClickUp workspace (then → active).
  const waitClickUp = lu.role === 'editor' && lu.status === 'approved';
  await db.from('line_users').update({ profile_id: user.id,
    ...(waitClickUp ? { needs_attention: true, attention_note: 'สร้างบัญชี HOOSE แล้ว · รอทีมเพิ่มเข้า ClickUp Workspace', attention_at: now }
      : { status: 'active', ...(lu.status !== 'active' ? { status_changed_at: now } : {}) }) }).eq('line_user_id', lineUserId);
  if (first) await logEvent(db, lineUserId, 'สร้างบัญชี HOOSE แล้ว', user.email || '', 'ผู้สมัคร', 'candidate');
  // Fill empty profile fields from the application (never overwrite what the person typed in the app).
  const { data: prof } = await db.from('profiles').select('full_name, phone').eq('id', user.id).maybeSingle();
  const fill: Record<string, string> = {};
  if (prof && !prof.full_name && lu.full_name) fill.full_name = lu.full_name;
  if (prof && !prof.phone && lu.phone) fill.phone = lu.phone;
  // Editors never see the production onboarding (create / join a project), so mark it done for them.
  if (lu.role === 'editor') fill.onboarded_at = now;
  if (Object.keys(fill).length) await db.from('profiles').update(fill).eq('id', user.id);

  if (first) {
    const texts = waitClickUp ? [ACCOUNT_DONE_TEXTS[0], 'ขั้นสุดท้าย: ทีมจะเพิ่มคุณเข้า ClickUp Workspace และแจ้งในแชทนี้เมื่อพร้อมเริ่มรับงานค่ะ 💙'] : ACCOUNT_DONE_TEXTS;
    const msgs = texts.map(x => text(x));
    msgs[msgs.length - 1] = withQuickMenu(msgs[msgs.length - 1], { role: lu.role, status: waitClickUp ? 'approved' : 'active', profile_id: user.id });
    try { await push(lineUserId, msgs); } catch (e) { console.error('link push', (e as Error).message); }
    await db.from('line_messages').insert({ line_user_id: lineUserId, role: 'assistant', content: texts.join('\n') });
  }
  return NextResponse.json({ ok: true, first, email: user.email, role: lu.role, home: lu.role === 'editor' ? '/editor' : '/' });
}

/** "ทีมงาน HOOSE · เข้าสู่ระบบ": existing team members skip recruiting, once their team is confirmed. */
async function linkStaff(db: ReturnType<typeof sbAdmin>, lineUserId: string,
  lu: { status: string; role: string | null; profile_id: string | null; full_name: string; phone?: string | null },
  uid: string, email: string) {
  if (lu.status === 'blocked') return NextResponse.json({ error: 'บัญชี LINE นี้ถูกระงับ กรุณาติดต่อทีม HOOSE ค่ะ' }, { status: 403 });
  // No team yet = a new production user: link them anyway; their next step is a project (create or Party Code).
  const team: Team = (await teamOf(db, uid, email)) || { label: 'ผู้ใช้ HOOSE', role: 'crew' };
  const fresh = team.label === 'ผู้ใช้ HOOSE';
  const now = new Date().toISOString();
  // Fill empty account fields from what they typed in LINE (never overwrite).
  const { data: pf } = await db.from('profiles').select('full_name, phone').eq('id', uid).maybeSingle();
  const fill: Record<string, string> = {};
  if (pf && !pf.full_name && lu.full_name) fill.full_name = lu.full_name;
  if (pf && !pf.phone && lu.phone) fill.phone = lu.phone;
  if (Object.keys(fill).length) await db.from('profiles').update(fill).eq('id', uid);
  const first = lu.profile_id !== uid || lu.status !== 'active';
  await db.from('line_users').update({
    profile_id: uid, status: 'active', role: team.role, position: team.label, email,
    ...(team.clickup ? { clickup_user_id: team.clickup } : {}),
    ...(lu.status !== 'active' ? { status_changed_at: now } : {})
  }).eq('line_user_id', lineUserId);
  if (first) {
    const { data: prof } = await db.from('profiles').select('full_name').eq('id', uid).maybeSingle();
    const name = prof?.full_name || lu.full_name || '';
    const texts = fresh ? [`ยินดีต้อนรับ${name ? 'คุณ' + name : ''} สู่ HOOSE ค่ะ 🎉 บัญชีพร้อมแล้ว`]
      : [`ยินดีต้อนรับ${name ? 'คุณ' + name : ''} จาก${team.label} ค่ะ 🎉`, ACCOUNT_DONE_TEXTS[1]];
    const msgs = texts.map(x => text(x));
    msgs[msgs.length - 1] = withQuickMenu(msgs[msgs.length - 1], { role: team.role, status: 'active', profile_id: uid });
    if (fresh) msgs.push(projectStartCard());
    try { await push(lineUserId, msgs); } catch (e) { console.error('link push', (e as Error).message); }
    await db.from('line_messages').insert({ line_user_id: lineUserId, role: 'assistant', content: texts.join('\n') });
  }
  if (team.role === 'editor') await db.from('profiles').update({ onboarded_at: now }).eq('id', uid).is('onboarded_at', null);
  return NextResponse.json({ ok: true, first, email, team: team.label, role: team.role, home: team.role === 'editor' ? '/editor' : '/' });
}
